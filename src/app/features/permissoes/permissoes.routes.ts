import { Route } from '@angular/router';
import { SAEA_PERMISSIONS_MENU_ITEM } from '@sistemas-saea/saea-design-system/permissions';

/**
 * A rota da tela Permissões (/permissoes): a mesma da `saeaPermissionsRoute` da lib (caminho, item de menu
 * e linha na lista de Permissões), mas abrindo a cópia do app (PermissoesComponent).
 */
export function rotaPermissoes(extra: Partial<Route> = {}): Route {
  return {
    path: 'permissoes',
    loadComponent: () => import('./permissoes.component').then((m) => m.PermissoesComponent),
    ...extra,
    data: {
      breadcrumb: SAEA_PERMISSIONS_MENU_ITEM.label,
      saeaMenu: SAEA_PERMISSIONS_MENU_ITEM,
      ...extra.data,
    },
  };
}
