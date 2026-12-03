import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { SaeaThemeToggleComponent } from '@sistemas-saea/saea-design-system';
import { UsuarioService } from '../../core/services/usuario.service';
import { SaeaNewsBellComponent } from '../novidades/news-bell.component';
import { SaeaNewsItem } from '../novidades/news.service';
import { saudacao } from '../saudacao';
import { SidePanelItem } from '../side-panel/side-panel.component';
import { UserAvatarComponent } from '../user-avatar/user-avatar.component';

@Component({
  selector: 'app-mobile-nav',
  standalone: true,
  imports: [MatIconModule, SaeaThemeToggleComponent, SaeaNewsBellComponent, UserAvatarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mobile-nav.component.html',
  styleUrl: './mobile-nav.component.css',
})
export class MobileNavComponent {
  readonly usuario = inject(UsuarioService);
  private readonly router = inject(Router);

  /** "Mostrar onde fica" do sino: o `target` da novidade é a rota da tela. */
  irPara(novidade: SaeaNewsItem): void {
    if (novidade.target) void this.router.navigateByUrl(novidade.target);
  }

  readonly title = input('Gestão de Salas');
  readonly currentLabel = input('Painel');
  readonly items = input<SidePanelItem[]>([]);
  readonly activeRoute = input<string>('');

  readonly itemClick = output<SidePanelItem>();

  readonly open = signal(false);

  private readonly saudacao = saudacao();

  readonly greeting = computed(() => {
    const nome = this.usuario.primeiroNome();
    return nome ? `${this.saudacao}, ${nome}` : this.saudacao;
  });

  onItemClick(item: SidePanelItem): void {
    this.open.set(false);
    this.itemClick.emit(item);
  }
}
