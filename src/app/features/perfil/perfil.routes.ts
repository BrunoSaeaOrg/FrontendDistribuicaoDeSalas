import { Route } from '@angular/router';
import { authGuard } from '../../core/auth/auth.guard';

export const ROTA_PERFIL = 'perfil';

/**
 * Meu perfil (/perfil), aberto pelo menu da foto. Qualquer pessoa logada abre: sem `saeaMenu`, fica fora do menu
 * lateral e da tela de Permissões. `semMenuLateral` faz o App abrir a tela sem o menu lateral.
 */
export const rotaPerfil: Route = {
  path: ROTA_PERFIL,
  canActivate: [authGuard],
  loadComponent: () => import('./perfil.component').then((m) => m.PerfilComponent),
  data: { breadcrumb: 'Meu perfil', saeaMenu: false, semMenuLateral: true },
};
