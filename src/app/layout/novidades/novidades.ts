import { computed, inject } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { MinhasPermissoesService, ROTA_PERMISSOES } from '../../core/services/minhas-permissoes.service';
import { SaeaNewsItem, provideSaeaNews } from './news.service';

/**
 * O que aparece no sino de novidades do cabeçalho. Para anunciar algo novo, acrescente um item aqui: o
 * sino mostra o contador para quem ainda não abriu. Cada item fica no sino por 60 dias a partir de
 * `publishedAt`. Com `target` (uma rota), o "Mostrar onde fica" leva até ela.
 */
export const NOVIDADES: readonly SaeaNewsItem[] = [
  {
    id: 'permissoes',
    publishedAt: '2026-12-03',
    icon: 'admin_panel_settings',
    title: 'Você tem acesso às Permissões',
    text:
      'Você escolhe o que cada colaborador vê e faz em cada tela e, na aba Unidades e séries, as unidades e ' +
      'séries de cada um.',
    where: 'No menu da sua foto, no canto de cima à direita, em "Permissões".',
    target: `/${ROTA_PERMISSOES}`,
  },
];

/** Liga o sino: o visto fica no navegador por login; a de Permissões só aparece para quem tem Ver nela. */
export function provideNovidades() {
  return provideSaeaNews({
    app: 'distribuicao-salas',
    user: () => {
      const auth = inject(AuthService);
      return computed(() => auth.currentUser()?.id ?? null);
    },
    items: () => {
      const permissoes = inject(MinhasPermissoesService);
      return computed(() => NOVIDADES.filter((n) => n.id !== 'permissoes' || permissoes.podeVerPermissoes()));
    },
  });
}
