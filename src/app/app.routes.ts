import { Routes } from '@angular/router';
import { SaeaScreenMeta } from '@sistemas-saea/saea-design-system/permissions';
import { environment } from '../environments/environment';
import { authGuard } from './core/auth/auth.guard';
import { ROTA_FILIAIS_SERIES, ROTA_SEM_ACESSO, podeVerPermissoesGuard, telaLiberadaGuard } from './core/auth/tela-liberada.guard';
import { rotaPermissoes } from './features/permissoes/permissoes.routes';

/**
 * Login + as permissões: a tela não abre se o Ver dela foi negado (ver telaLiberadaGuard).
 * `data.saeaMenu` é o item do menu (App) e a linha da tela de Permissões, na ordem das rotas.
 */
const guardas = [authGuard, telaLiberadaGuard];

/** As telas do app ficam no grupo com o nome do sistema; Permissões fica em "Configurações" (padrão da lib). */
function menu(icon: string, description: string): SaeaScreenMeta {
  return { icon, description, group: 'Gestão de Salas' };
}

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'painel' },
  {
    path: 'login',
    loadComponent: () => import('./features/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'painel',
    canActivate: guardas,
    loadComponent: () => import('./features/painel/painel.component').then((m) => m.PainelComponent),
    data: { breadcrumb: 'Painel', saeaMenu: menu('space_dashboard', 'Ocupação e capacidade das salas.') },
  },
  {
    path: 'planta',
    canActivate: guardas,
    loadComponent: () => import('./features/planta/planta.component').then((m) => m.PlantaComponent),
    data: { breadcrumb: 'Planta da sala', saeaMenu: menu('chair', 'Disposição das carteiras e movimentação.') },
  },
  {
    path: 'turmas',
    canActivate: guardas,
    loadComponent: () => import('./features/turmas/turmas.component').then((m) => m.TurmasComponent),
    data: { breadcrumb: 'Salas → Turmas', saeaMenu: menu('groups', 'Vínculo das turmas por turno.') },
  },
  {
    path: 'solicitacoes',
    canActivate: guardas,
    loadComponent: () =>
      import('./features/solicitacoes/solicitacoes.component').then((m) => m.SolicitacoesComponent),
    data: { breadcrumb: 'Solicitações', saeaMenu: menu('inbox', 'Pedidos de novas carteiras.') },
  },
  {
    path: 'regras',
    canActivate: guardas,
    loadComponent: () => import('./features/regras/regras.component').then((m) => m.RegrasComponent),
    data: { breadcrumb: 'Regras de ocupação', saeaMenu: menu('rule', 'Critérios de capacidade física.') },
  },
  {
    path: 'ocupacao',
    canActivate: guardas,
    loadComponent: () =>
      import('./features/ocupacao/ocupacao.component').then((m) => m.OcupacaoComponent),
    data: {
      breadcrumb: 'Mapa de Ocupação',
      saeaMenu: menu('bar_chart', 'Total por unidade, turno, segmento, série e turma.'),
    },
  },
  {
    path: 'salas-por-ano',
    canActivate: guardas,
    loadComponent: () => import('./features/copiar-ano/copiar-ano.component').then((m) => m.CopiarAnoComponent),
    // Calendário com setas: levar as salas de um ano para o outro (o mesmo ícone do aviso dentro da tela).
    data: {
      breadcrumb: 'Sala por Ano Letivo',
      saeaMenu: menu('event_repeat', 'Copiar salas e carteiras para outro ano, por unidade.'),
    },
  },
  // Endereço antigo da tela (Copiar ano letivo).
  { path: 'copiar-ano', redirectTo: 'salas-por-ano', pathMatch: 'full' },
  // Em construção (dados reais; o back só grava no TTESTE). Desligado no environment, a rota não existe
  // (some do menu junto) e o endereço cai no '**' (Painel).
  ...(environment.telaVincularAlunos
    ? [
        {
          path: 'vincular-alunos',
          canActivate: guardas,
          loadComponent: () =>
            import('./features/vincular-alunos/vincular-alunos.component').then((m) => m.VincularAlunosComponent),
          data: { breadcrumb: 'Pré-enturmação', saeaMenu: menu('person_add', 'Mover alunos entre as turmas da sala.') },
        },
        // Os alunos da pré-enturmação que a secretaria importa para a matrícula.
        {
          path: 'enturmacao',
          canActivate: guardas,
          loadComponent: () => import('./features/enturmacao/enturmacao.component').then((m) => m.EnturmacaoComponent),
          data: {
            breadcrumb: 'Enturmação',
            saeaMenu: menu('group_add', 'Enturmar na matrícula os alunos pendentes e ver a situação de cada um.'),
          },
        },
      ]
    : []),
  // Tela de Permissões (/permissoes), cópia da lib com o padrão "Editar" marcado: só abre com Ver permitido
  // nela (o backend também confere).
  rotaPermissoes({ canActivate: guardas }),
  // Filiais e séries de cada colaborador: no menu do avatar, ao lado de Permissões, e para quem tem Ver nela.
  // Fora do menu lateral e da lista de Permissões (saeaMenu: false).
  {
    path: ROTA_FILIAIS_SERIES,
    canActivate: [authGuard, podeVerPermissoesGuard],
    loadComponent: () =>
      import('./features/filiais-series/filiais-series.component').then((m) => m.FiliaisSeriesComponent),
    data: { breadcrumb: 'Filiais e séries', saeaMenu: false },
  },
  // Quem não pode ver nenhuma tela. Fora do menu e da lista de Permissões.
  {
    path: ROTA_SEM_ACESSO,
    canActivate: [authGuard],
    loadComponent: () => import('./features/sem-acesso/sem-acesso.component').then((m) => m.SemAcessoComponent),
    data: { breadcrumb: 'Sem acesso', saeaMenu: false },
  },
  { path: '**', redirectTo: 'painel' },
];
