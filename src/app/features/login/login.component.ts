import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { SaeaThemeService } from '@sistemas-saea/saea-design-system';
import {
  SaeaBiometricActivationPrep,
  SaeaBiometricLoginButtonComponent,
  SaeaBiometricOfferComponent,
  SaeaBiometricsService,
} from '@sistemas-saea/saea-design-system/biometrics';
import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { PasswordRecoveryComponent } from './password-recovery/password-recovery.component';

/**
 * Tela de login. "Esqueceu sua senha?" troca o formulário pelo PasswordRecoveryComponent
 * na mesma tela (fundo, logo e rodapé continuam) e volta com o usuário preenchido.
 *
 * "Entrar com biometria" (lib SAEA, só no celular): o botão fica embaixo do formulário no navegador que ativou, e
 * depois do login com senha a lib pode perguntar se a pessoa quer ativar.
 */
@Component({
  selector: 'app-login',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    MatIconModule,
    PasswordRecoveryComponent,
    SaeaBiometricLoginButtonComponent,
    SaeaBiometricOfferComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
})
export class LoginComponent {
  private readonly formBuilder = inject(FormBuilder);
  private readonly authService = inject(AuthService);
  private readonly biometria = inject(SaeaBiometricsService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  readonly theme = inject(SaeaThemeService);

  readonly obscurePassword = signal(true);
  readonly isLoading = signal(false);
  /** O formulário de login deu lugar ao "Esqueceu sua senha?". */
  readonly recuperandoSenha = signal(false);
  readonly currentYear = new Date().getFullYear();
  readonly backgroundImageUrl = `url('${document.baseURI}assets/login-bg.png')`;

  /** A pergunta "Entrar com Face ID?" aberta: quem acabou de entrar com a senha e o desafio já buscado. */
  readonly ofertaBiometria = signal<{ login: string; preparo: SaeaBiometricActivationPrep } | null>(null);

  readonly loginForm = this.formBuilder.group({
    usuario: ['', Validators.required],
    senha: ['', Validators.required],
  });

  togglePassword(): void {
    this.obscurePassword.update((v) => !v);
  }

  abrirRecuperacaoSenha(): void {
    this.recuperandoSenha.set(true);
  }

  /** Volta do "Esqueceu sua senha?" com o usuário que a pessoa usou lá. */
  voltarDaRecuperacao(usuario: string): void {
    if (usuario) this.loginForm.controls.usuario.setValue(usuario);
    this.loginForm.controls.senha.reset('');
    this.recuperandoSenha.set(false);
  }

  onSubmit(): void {
    if (this.loginForm.invalid || this.isLoading()) return;

    const { usuario, senha } = this.loginForm.getRawValue();
    this.isLoading.set(true);

    this.authService.login(usuario ?? '', senha ?? '').subscribe({
      next: (response) => {
        if (response.success) {
          this.oferecerBiometria(response.user?.id ?? '');
        } else {
          this.isLoading.set(false);
          this.toast.danger('Não foi possível entrar', 'Usuário ou senha inválidos.');
        }
      },
      // Nunca mostra a mensagem crua da API/RM: pode ter dado sensível ou jargão de sistema.
      error: (err) => {
        this.isLoading.set(false);
        if (err.status === 401 || err.status === 400) {
          this.toast.danger('Não foi possível entrar', 'Usuário ou senha inválidos.');
        } else {
          this.toast.danger('Não foi possível entrar', 'Falha de comunicação com o servidor.');
        }
      },
    });
  }

  /** O botão da lib conferiu a digital ou o rosto: grava a sessão e segue como o login com senha. */
  aoEntrarComBiometria(raw: unknown): void {
    try {
      this.authService.iniciarSessaoComBiometria(raw);
      this.irParaOPainel();
    } catch (err) {
      this.aoFalharBiometria(err instanceof Error && err.message ? err.message : 'Não foi possível entrar com a biometria.');
    }
  }

  /** A mensagem já vem pronta da lib (sem termo técnico). O login com senha continua disponível. */
  aoFalharBiometria(mensagem: string): void {
    this.toast.warning('Não foi possível entrar com a biometria', mensagem);
  }

  /**
   * A lib decide se pergunta: o aparelho tem biometria, este navegador ainda não entra com a biometria dessa pessoa e
   * ela não respondeu "Agora não" nos últimos 30 dias. Se não perguntar, ou se o servidor recusar (biometria desligada,
   * limite de aparelhos), segue direto para o painel. O login é o CODUSUARIO, o mesmo que o back usa na biometria.
   */
  private oferecerBiometria(login: string): void {
    if (!login) return this.irParaOPainel();
    this.biometria.prepareOffer(login).subscribe({
      next: (preparo) => {
        this.isLoading.set(false);
        if (preparo) this.ofertaBiometria.set({ login, preparo });
        else this.irParaOPainel();
      },
      error: () => this.irParaOPainel(),
    });
  }

  /** A pergunta terminou (ativou, "Agora não" ou seguiu): vai para o painel. */
  aoTerminarOferta(): void {
    this.ofertaBiometria.set(null);
    this.irParaOPainel();
  }

  private irParaOPainel(): void {
    this.isLoading.set(false);
    void this.router.navigate(['/painel']);
  }
}
