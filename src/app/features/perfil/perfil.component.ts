import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { SaeaBiometricDevicesComponent } from '@sistemas-saea/saea-design-system/biometrics';
import { AuthService } from '../../core/auth/auth.service';
import { primeiraTelaLiberada } from '../../core/auth/tela-liberada.guard';
import { MinhasPermissoesService } from '../../core/services/minhas-permissoes.service';
import { ToastService } from '../../core/services/toast.service';
import { UsuarioService, iniciaisDoNome, nomeDoLogin } from '../../core/services/usuario.service';
import { CardComponent } from '../../shared/ui/card/card.component';

/** Chapa numérica com 8 dígitos ("12345" vira "00012345"), como no portal; outra coisa passa intacta. */
export function formatarChapa(chapa: string | null): string | null {
  if (!chapa) return null;
  return /^\d+$/.test(chapa) ? chapa.padStart(8, '0') : chapa;
}

/**
 * Meu perfil: os dados do cadastro (a mesma FV.APP.DESKUSER da foto e do nome) e a biometria da lib, que no
 * celular ativa e no computador lista e remove os aparelhos. Abre pelo menu da foto, sem o menu lateral.
 */
@Component({
  selector: 'app-perfil',
  standalone: true,
  imports: [MatIconModule, CardComponent, SaeaBiometricDevicesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './perfil.component.html',
  styleUrl: './perfil.component.css',
})
export class PerfilComponent {
  private readonly usuario = inject(UsuarioService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly permissoes = inject(MinhasPermissoesService);
  private readonly toast = inject(ToastService);

  readonly status = this.usuario.status;
  readonly perfil = this.usuario.perfil;
  readonly chapa = computed(() => formatarChapa(this.perfil().chapa));

  /** O CODUSUARIO: é quem a biometria identifica (o mesmo do back), e não o que foi digitado no login. */
  readonly login = computed(() => this.auth.currentUser()?.id ?? '');

  readonly nome = computed(() => this.usuario.nome() ?? nomeDoLogin(this.auth.currentUser()));
  readonly iniciais = computed(() => iniciaisDoNome(this.nome()));

  /** Foto que o navegador não conseguiu abrir: volta para as iniciais. */
  readonly fotoComErro = signal<string | null>(null);
  readonly foto = computed(() => {
    const foto = this.usuario.foto();
    return foto && foto !== this.fotoComErro() ? foto : null;
  });

  copiarChapa(): void {
    const chapa = this.chapa();
    if (!chapa) return;
    const copiar = navigator.clipboard?.writeText(chapa) ?? Promise.reject(new Error('sem área de transferência'));
    copiar.then(
      () => this.toast.success('Chapa copiada.'),
      () => this.toast.warning('Não foi possível copiar a chapa.'),
    );
  }

  /** Veio de outra tela do app: volta para ela. Aberto direto (link, recarga): a primeira tela liberada. */
  voltar(): void {
    if (this.router.lastSuccessfulNavigation()?.previousNavigation) {
      this.location.back();
      return;
    }
    void this.router.navigateByUrl(primeiraTelaLiberada(this.router, this.permissoes));
  }

  aoAtivarBiometria(): void {
    this.toast.success('Biometria ativada', 'Da próxima vez, entre com a digital ou o rosto.');
  }

  aoRemoverAparelho(nome: string): void {
    this.toast.success('Aparelho removido', `${nome} não entra mais com biometria.`);
  }

  aoFalharBiometria(mensagem: string): void {
    this.toast.warning('Biometria', mensagem);
  }
}
