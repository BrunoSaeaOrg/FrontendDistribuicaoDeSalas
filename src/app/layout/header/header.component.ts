import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { SaeaThemeService, SaeaThemeToggleComponent } from '@sistemas-saea/saea-design-system';
import { LayoutService } from '../../core/services/layout.service';
import { UsuarioService } from '../../core/services/usuario.service';
import { SaeaNewsBellComponent } from '../novidades/news-bell.component';
import { SaeaNewsItem } from '../novidades/news.service';
import { saudacao } from '../saudacao';
import { UserAvatarComponent } from '../user-avatar/user-avatar.component';

/**
 * Cabeçalho do desktop, igual ao da Reserva de Salas: cor da moldura (--saea-chrome) sólida,
 * logo e ações presas nas pontas, saudação + nome do sistema no centro exato da barra. No
 * layout "Barra lateral" ele fica na superfície da página, com texto escuro, como o saea-header
 * da lib: selo menor e, numa linha depois dele, "Sistema / Bem-vindo de volta, Nome"; à direita
 * só o tema e o avatar.
 */
@Component({
  selector: 'app-header',
  standalone: true,
  imports: [SaeaThemeToggleComponent, SaeaNewsBellComponent, UserAvatarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="saea-header">
      <div class="saea-header-left">
        <img class="saea-header-logo" [src]="logo()" alt="SAEA" />
        @if (lateral()) {
          <!-- Como o saea-header da lib: "Sistema / Bem-vindo de volta, Nome" numa linha depois do selo. -->
          <div class="saea-header-line">
            <span class="saea-header-app">{{ subtitle() }}</span>
            <span class="saea-header-sep" aria-hidden="true">/</span>
            <span class="saea-header-welcome" [attr.title]="usuario.nome() || null">
              @if (usuario.primeiroNome(); as nome) {
                Bem-vindo de volta, <strong>{{ nome }}</strong>
              } @else {
                Bem-vindo de volta
              }
            </span>
          </div>
        }
      </div>
      @if (!lateral()) {
        <div class="saea-header-titles">
          <span class="saea-header-title" [attr.title]="usuario.nome()">{{ greeting() }}</span>
          <span class="saea-header-subtitle">{{ subtitle() }}</span>
        </div>
      }
      <div class="saea-header-actions">
        <!-- Mesmo critério do saea-auth-header da lib: anel de foco branco sobre o teal. -->
        <saea-theme-toggle [appearance]="lateral() ? 'ghost' : 'on-primary'" />
        <saea-news-bell [appearance]="lateral() ? 'ghost' : 'on-primary'" (showWhere)="irPara($event)" />
        <app-user-avatar />
      </div>
    </header>
  `,
  styleUrl: './header.component.css',
})
export class HeaderComponent {
  readonly usuario = inject(UsuarioService);
  readonly subtitle = input<string>('Gestão de Salas');
  readonly saudacao = saudacao();

  private readonly layout = inject(LayoutService);
  private readonly theme = inject(SaeaThemeService);
  private readonly router = inject(Router);

  /** "Mostrar onde fica" do sino: o `target` da novidade é a rota da tela. */
  irPara(novidade: SaeaNewsItem): void {
    if (novidade.target) void this.router.navigateByUrl(novidade.target);
  }

  readonly lateral = computed(() => this.layout.layout() === 'lateral');

  /**
   * Layout "Barra lateral": o cabeçalho fica na superfície da página, então vai o selo sem o
   * nome SAEA, colorido no claro e branco no escuro (logo-white.png é o colorido com o azul em
   * branco e o fundo transparente), os dois do mesmo tamanho.
   */
  readonly logo = computed(() => {
    if (!this.lateral()) return 'assets/logo-header-white.png';
    return this.theme.isDark() ? 'assets/logo-white.png' : 'assets/logo-color.png';
  });

  readonly greeting = computed(() => {
    const nome = this.usuario.primeiroNome();
    return nome ? `${this.saudacao}, ${nome}` : this.saudacao;
  });
}
