import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import { toSignal } from '@angular/core/rxjs-interop';
import { SaeaScreenMeta } from '@sistemas-saea/saea-design-system/permissions';
import { routes } from './app.routes';
import { ROTA_SEM_ACESSO, primeiraTelaLiberada } from './core/auth/tela-liberada.guard';
import { BreakpointService } from './core/services/breakpoint.service';
import { MinhasPermissoesService, ROTA_PERMISSOES } from './core/services/minhas-permissoes.service';
import { LayoutService } from './core/services/layout.service';
import { UsuarioService } from './core/services/usuario.service';
import { HeaderComponent } from './layout/header/header.component';
import { FooterComponent } from './layout/footer/footer.component';
import { MobileNavComponent } from './layout/mobile-nav/mobile-nav.component';
import { SidePanelComponent, SidePanelItem } from './layout/side-panel/side-panel.component';
import { AlertComponent } from './shared/ui/alert/alert.component';
import { BreadcrumbComponent, BreadcrumbItem } from './shared/ui/breadcrumb/breadcrumb.component';
import { ToastStackComponent } from './shared/ui/toast/toast-stack.component';

/**
 * O menu sai das rotas com `data.saeaMenu` (app.routes.ts), as mesmas que a tela de Permissões lista,
 * na mesma ordem. A de Permissões (da biblioteca) não entra: ela fica no menu do avatar (UserAvatarComponent). As telas em construção somem junto
 * com a rota, pelo environment.
 */
const NAV_ITEMS: SidePanelItem[] = routes.flatMap((r) => {
  const menu = r.data?.['saeaMenu'] as SaeaScreenMeta | false | undefined;
  if (!r.path || !menu || r.path === ROTA_PERMISSOES) return [];
  return [
    {
      icon: menu.icon ?? 'web_asset',
      label: menu.label ?? (r.data?.['breadcrumb'] as string | undefined) ?? r.path,
      description: menu.description,
      route: r.path,
    },
  ];
});

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    RouterOutlet,
    HeaderComponent,
    FooterComponent,
    MobileNavComponent,
    SidePanelComponent,
    // BreadcrumbComponent,
    ToastStackComponent,
    AlertComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  private readonly router = inject(Router);
  private readonly activatedRoute = inject(ActivatedRoute);
  // Injetado aqui para a carga da FV.APP.DESKUSER começar já no login, não só quando o
  // cabeçalho pedir; o "Sair" fica no avatar (UserAvatarComponent).
  private readonly usuarioService = inject(UsuarioService);
  readonly breakpoint = inject(BreakpointService);
  readonly layout = inject(LayoutService);

  /** O que quem entrou pode ver: o menu esconde as telas com Ver negado (e Permissões sem Ver permitido). */
  private readonly minhasPermissoes = inject(MinhasPermissoesService);
  readonly navItems = computed(() => NAV_ITEMS.filter((item) => this.minhasPermissoes.podeVerTela(item.route)));
  readonly navCollapsed = signal(false);

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects.split('/')[1] ?? 'painel'),
      startWith('painel'),
    ),
    { initialValue: 'painel' },
  );

  readonly currentBreadcrumbLabel = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map(() => this.readBreadcrumb()),
      startWith(this.readBreadcrumb()),
    ),
    { initialValue: 'Painel' },
  );

  readonly activeRoute = computed(() => this.currentUrl());
  readonly isAuthRoute = computed(() => this.activeRoute() === 'login');

  /**
   * A tela aberta está no nível "Ver" da tela de Permissões (Alterar negado): o topo mostra o aviso, e a
   * própria tela esconde as ações que gravam. Só nas telas do menu (não no login, na "Sem acesso" nem em
   * Permissões).
   */
  readonly somenteLeitura = computed(() => {
    const rota = this.activeRoute().split(/[?#;]/)[0];
    return (
      this.minhasPermissoes.carregadas() &&
      NAV_ITEMS.some((item) => item.route === rota) &&
      !this.minhasPermissoes.podeEditar(rota)
    );
  });

  readonly breadcrumbItems = computed<BreadcrumbItem[]>(() => [
    { label: 'Infraestrutura' },
    { label: this.currentBreadcrumbLabel() },
  ]);

  constructor() {
    // As permissões foram relidas (gravação na tela de Permissões, volta para a aba): se a tela aberta
    // ficou escondida, vai para a primeira liberada; na "Sem acesso", sai assim que alguma for liberada.
    effect(() => {
      if (!this.minhasPermissoes.carregadas()) return;
      const rota = this.activeRoute().split(/[?#;]/)[0];
      // Antes da primeira navegação terminar, a rota é o 'painel' de partida, não a tela de verdade: ali
      // quem decide é o telaLiberadaGuard.
      if (!untracked(() => this.router.navigated)) return;
      const telasLiberadas = this.navItems();
      // Permissões fica no menu do avatar, fora do NAV_ITEMS: confere à parte.
      const sair =
        rota === ROTA_SEM_ACESSO
          ? telasLiberadas.length > 0
          : rota === ROTA_PERMISSOES
            ? !this.minhasPermissoes.podeVerPermissoes()
            : NAV_ITEMS.some((item) => item.route === rota) && !telasLiberadas.some((item) => item.route === rota);
      if (sair) untracked(() => this.router.navigateByUrl(primeiraTelaLiberada(this.router, this.minhasPermissoes)));
    });
  }

  onItemClick(item: SidePanelItem): void {
    this.router.navigate([item.route]);
  }

  private readBreadcrumb(): string {
    let route = this.activatedRoute.firstChild;
    while (route?.firstChild) route = route.firstChild;
    return (route?.snapshot.data?.['breadcrumb'] as string) ?? 'Painel';
  }
}
