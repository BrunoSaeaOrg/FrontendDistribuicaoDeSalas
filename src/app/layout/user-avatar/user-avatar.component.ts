import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { BreakpointService } from '../../core/services/breakpoint.service';
import { LAYOUTS, LayoutApp, LayoutService } from '../../core/services/layout.service';
import { MinhasPermissoesService, ROTA_PERMISSOES } from '../../core/services/minhas-permissoes.service';
import { UsuarioService, iniciaisDoNome, nomeDoLogin } from '../../core/services/usuario.service';
import { ROTA_PERFIL } from '../../features/perfil/perfil.routes';

/**
 * Avatar de quem está logado, com o "Sair" dentro (o mesmo jeito do portal SAEA): clicar na
 * foto abre o menu. A tela de Permissões fica aqui, e não no menu lateral, para quem tem Ver nela
 * (como o saea-auth-header da lib, desde a 0.11). A foto vem da FV.APP.DESKUSER; sem ela, ficam as iniciais. Vai logo
 * depois do switch de tema, no cabeçalho do desktop e no do celular.
 *
 * "Meu perfil" abre a tela com os dados do cadastro e a biometria (os aparelhos que entram com a digital ou o Face ID).
 *
 * As novidades (inclusive a de Permissões) ficam no sino do cabeçalho (layout/novidades).
 */
@Component({
  selector: 'app-user-avatar',
  standalone: true,
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      class="saea-header-avatar"
      type="button"
      aria-haspopup="menu"
      [attr.aria-expanded]="menuAberto()"
      [attr.aria-label]="'Menu de ' + nomeCompleto()"
      [title]="nomeCompleto()"
      (click)="menuAberto.set(!menuAberto())"
    >
      @if (foto(); as src) {
        <img [src]="src" alt="" (error)="fotoComErro.set(src)" />
      } @else {
        {{ iniciais() }}
      }
    </button>
    @if (menuAberto()) {
      <div class="saea-header-menu" role="menu">
        <!-- Os layouts só mudam o desktop (o mobile não tem menu lateral). -->
        @if (!breakpoint.isMobile()) {
          <div class="saea-header-menu-grupo">Layout</div>
          @for (opcao of layouts; track opcao.valor) {
            <button
              type="button"
              role="menuitemradio"
              [attr.aria-checked]="layout.layout() === opcao.valor"
              (click)="escolherLayout(opcao.valor)"
            >
              <mat-icon>{{ layout.layout() === opcao.valor ? 'radio_button_checked' : 'radio_button_unchecked' }}</mat-icon>
              {{ opcao.nome }}
            </button>
          }
          <div class="saea-header-menu-divisor" role="separator"></div>
        }
        <button type="button" role="menuitem" (click)="abrirPerfil()">
          <mat-icon>account_circle</mat-icon> Meu perfil
        </button>
        @if (minhasPermissoes.podeVerPermissoes()) {
          <!-- As unidades e séries de cada usuário ficam numa aba de Permissões. -->
          <button type="button" role="menuitem" (click)="abrirPermissoes()">
            <mat-icon>admin_panel_settings</mat-icon> Permissões
          </button>
        }
        <button type="button" role="menuitem" (click)="sair()">
          <mat-icon>logout</mat-icon> Sair
        </button>
      </div>
    }
  `,
  styleUrl: './user-avatar.component.css',
})
export class UserAvatarComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly authService = inject(AuthService);
  private readonly usuario = inject(UsuarioService);
  private readonly router = inject(Router);
  readonly minhasPermissoes = inject(MinhasPermissoesService);
  readonly breakpoint = inject(BreakpointService);
  readonly layout = inject(LayoutService);
  readonly layouts = LAYOUTS;

  readonly menuAberto = signal(false);

  /** Foto que o navegador não conseguiu abrir: o avatar volta para as iniciais. */
  readonly fotoComErro = signal<string | null>(null);

  readonly foto = computed(() => {
    const foto = this.usuario.foto();
    return foto && foto !== this.fotoComErro() ? foto : null;
  });

  /** Nome completo do RM no title e no aria-label; sem ele, o login formatado. */
  readonly nomeCompleto = computed(() => this.usuario.nome() ?? this.identidade());

  /**
   * "BRUNO OLIVEIRA SANTOS" vira "BS". Ficam vazias enquanto a consulta não respondeu,
   * senão o avatar piscaria das letras do login para as do nome do RM.
   */
  readonly iniciais = computed(() => {
    if (this.usuario.status() === 'carregando') return '';
    return iniciaisDoNome(this.nomeCompleto());
  });

  /** Reserva para quando a FV.APP.DESKUSER falha (ver nomeDoLogin). */
  private readonly identidade = computed(() => nomeDoLogin(this.authService.currentUser()));

  @HostListener('document:click', ['$event'])
  fecharMenuAoClicarFora(event: MouseEvent): void {
    if (!this.menuAberto()) return;
    if (this.host.nativeElement.contains(event.target as Node)) return;
    this.menuAberto.set(false);
  }

  @HostListener('document:keydown.escape')
  fecharMenuComEsc(): void {
    this.menuAberto.set(false);
  }

  escolherLayout(layout: LayoutApp): void {
    this.menuAberto.set(false);
    this.layout.escolher(layout);
  }

  abrirPermissoes(): void {
    this.menuAberto.set(false);
    void this.router.navigateByUrl(`/${ROTA_PERMISSOES}`);
  }

  abrirPerfil(): void {
    this.menuAberto.set(false);
    void this.router.navigateByUrl(`/${ROTA_PERFIL}`);
  }

  /** O logout do AuthService já leva para /login. */
  sair(): void {
    this.menuAberto.set(false);
    this.authService.logout();
  }
}
