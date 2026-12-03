import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, Routes } from '@angular/router';
import {
  SaeaAlertComponent,
  SaeaBadgeComponent,
  SaeaButtonComponent,
  SaeaCardComponent,
  SaeaCheckboxComponent,
  SaeaDialogComponent,
  SaeaDialogFooterDirective,
  SaeaDialogMetaDirective,
  SaeaEmptyStateComponent,
  SaeaInputComponent,
  SaeaSelectComponent,
  SaeaSelectOption,
  SaeaSkeletonComponent,
  SaeaSpinnerComponent,
  SaeaTab,
  SaeaTabsComponent,
} from '@sistemas-saea/saea-design-system';
import { EMPTY, catchError, defaultIfEmpty, forkJoin, of, switchMap, tap } from 'rxjs';
import {
  ColaboradorEscopo,
  EscopoService,
  FilialEscopo,
  OpcoesEscopo,
  UsuarioDaFilial,
  mensagemDoErro,
} from '../../core/services/escopo.service';
import { ToastService } from '../../core/services/toast.service';
import { SEM_RESTRICAO, UnidadesSalvas, UnidadesSeriesComponent, UsuarioDoPainel } from './unidades-series/unidades-series.component';
import {
  SAEA_ACCESS_TYPES,
  SAEA_PERMISSIONS_CONFIG,
  SAEA_PERMISSIONS_STORE,
  SaeaAccessType,
  SaeaCourseOption,
  SaeaCourseScope,
  SaeaPermissionRule,
  SaeaPermissionSubject,
  SaeaPermissionsAccess,
  SaeaProfileSubject,
  SaeaRestrictionOptions,
  SaeaRuleChange,
  SaeaRuleScope,
  SaeaScreen,
  SaeaSystemOption,
  SaeaUserSubject,
  saeaSameScreen,
  saeaScreensFromRoutes,
  saeaSubjectKey,
} from '@sistemas-saea/saea-design-system/permissions';

type LoadState = 'loading' | 'ready' | 'error' | 'denied';
type OptionsState = 'idle' | 'loading' | 'ready' | 'error';

/** As abas de um usuário: o acesso às telas e as unidades e séries que ele vê. Perfil do RM só tem Telas. */
type Aba = 'telas' | 'unidades';

const ABAS: SaeaTab[] = [
  { value: 'telas', label: 'Telas', icon: 'dashboard' },
  { value: 'unidades', label: 'Unidades e séries', icon: 'apartment' },
];

/** Os três níveis de acesso de uma tela, na ordem dos botões. */
type Level = 'hide' | 'view' | 'edit';

const LEVELS: readonly { level: Level; label: string }[] = [
  { level: 'hide', label: 'Ocultar' },
  { level: 'view', label: 'Ver' },
  { level: 'edit', label: 'Editar' },
];

/** Grupo das telas que não dizem o seu (`data.saeaMenu.group`). */
const DEFAULT_GROUP = 'Telas';

/** A rota da tela Permissões: a única que, sem regra, ninguém abre (precisa de Ver permitido nela). */
const TELA_PERMISSOES = 'permissoes';

/**
 * O nível que vale numa tela sem nenhuma regra gravada. Quem entra no sistema já edita todas as telas: só
 * uma regra que nega barra (telaLiberadaGuard no front, SaeaPermissao no back). A exceção é Permissões,
 * que sem regra fica fechada: o padrão dela é Ocultar.
 */
export function nivelPadrao(screen: Pick<SaeaScreen, 'id'>): Level {
  return saeaSameScreen(screen.id, TELA_PERMISSOES) ? 'hide' : 'edit';
}

type RulesByType = Record<SaeaAccessType, SaeaPermissionRule | null>;

interface Row {
  screen: SaeaScreen;
  rules: RulesByType;
  /** O nível gravado. null = sem regra (ou regras que não formam um nível). */
  level: Level | null;
  /**
   * O nível marcado nos botões: o gravado ou, sem nenhuma regra na tela, o padrão (`nivelPadrao`).
   * null = há regras, mas elas não formam um nível (nenhum botão marcado).
   */
  shown: Level | null;
  /** Nenhuma regra na tela: o botão marcado é o padrão, mais claro. */
  byDefault: boolean;
  /** O retorno da última gravação da tela, enquanto não some. */
  feedback: Feedback | null;
  saving: boolean;
  /** Onde vale, quando a tela está liberada só em algumas filiais ou cursos ("Filial 2 · 1 curso"); vazio = em tudo. */
  scope: string;
}

/** O retorno de uma gravação na linha da tela: um destaque e um selo que somem sozinhos. */
interface Feedback {
  ok: boolean;
  /** O texto do selo: "Salvo", "Voltou ao padrão" ou "Não salvou". */
  text: string;
  /** A cor do destaque: o nível que ficou marcado, ou 'error'. */
  tone: Level | 'error';
  /** Muda a cada gravação: o destaque e o selo recomeçam (o @for recria o elemento). */
  seq: number;
}

/** Quanto tempo o retorno fica na linha (o mesmo das animações no CSS); o erro fica mais. */
export const TEMPO_DO_RETORNO_MS = 2600;
export const TEMPO_DO_RETORNO_ERRO_MS = 5000;

interface Group {
  name: string;
  rows: Row[];
}

/** Uma gravação de um tipo de acesso; change null = tira a regra. */
interface Change {
  type: SaeaAccessType;
  change: SaeaRuleChange | null;
}

/** O que está aberto no diálogo de restrições. Curso: 'all' = todas as séries; Set = só essas. */
interface ScopeEdit {
  screen: SaeaScreen;
  filiais: ReadonlySet<number>;
  cursos: ReadonlyMap<string, 'all' | ReadonlySet<string>>;
}

/**
 * Tela de Permissões: escolha um usuário (ou um perfil do RM, com `profiles: true` na configuração;
 * o padrão é só por usuário) e marque, em cada tela do app (lidas das
 * rotas, ver `saeaScreensFromRoutes`, agrupadas por `data.saeaMenu.group`), se ele pode **Ver**
 * (consultar sem alterar), **Editar** (consultar e alterar) ou se a tela fica **Oculta** (não aparece
 * no menu). Cada nível grava os quatro tipos de acesso do RM:
 *
 * - Ocultar: Ver, Incluir, Alterar e Excluir negados;
 * - Ver: Ver permitido, os outros três negados;
 * - Editar: os quatro permitidos (lendo, Ver + Alterar já conta como Editar).
 *
 * Clicar de novo no nível marcado tira as regras da tela (sem regra). Com `restrictions` ligado, as
 * telas com Ver ou Editar podem valer só em algumas filiais e cursos.
 *
 * **Cópia da tela da lib** (`SaeaPermissionsPageComponent` da @sistemas-saea/saea-design-system 0.9.2),
 * para mudar só neste app, sem mexer na lib. As diferenças:
 * - tela sem regra gravada vem marcada no nível que vale por padrão (`nivelPadrao`: Editar; Permissões,
 *   Ocultar), mais claro que uma regra gravada, e o resumo do grupo conta essas telas como "Editar (padrão)".
 *   Clicar no padrão grava a regra;
 * - cada gravação dá retorno na linha: um destaque na cor do nível que apaga sozinho e o selo "Salvo",
 *   "Voltou ao padrão" ou "Não salvou", anunciado ao leitor de tela; o "Todas:" do grupo também dá um toast.
 * - sem o aviso "Você pode ver as permissões, mas não alterá-las" (quem só vê tem os botões desativados).
 * - no cartão Usuário, a Unidade antes do Usuário: escolhida a unidade, o select traz todos os usuários
 *   dela (funcionários, pela consulta API.PERM.USUFIL), com o cargo; sem unidade, quem já tem regra.
 * - a faixa de quem mostra o resumo ("8 de 10 telas", "Vê só 2 unidades"), e o usuário tem duas abas: Telas
 *   (os níveis de sempre, cada clique grava) e Unidades e séries (a antiga tela Filiais e séries, que grava
 *   pelo "Salvar unidades"; ver `UnidadesSeriesComponent`). Perfil do RM só tem as telas.
 * O botão "Onde vale" (restrição por filial e curso) está desligado no app.config (`restrictions: false`).
 * O selector continua o da lib: o styles.css do app estica a tela pela tag.
 *
 * As regras: a do usuário vale mais que a dos perfis dele; no mesmo nível, negar vence. Quem decide de
 * verdade é o backend, que confere em toda gravação.
 *
 * Enquanto grava, a linha da tela mostra um spinner; no "Todas:" do grupo, um spinner só, no cabeçalho,
 * até a última tela gravar. No fim de cada gravação (dando certo ou não) sai o evento `rulesChange`,
 * para o app reler o que a pessoa logada pode e aplicar no menu sem recarregar a página.
 *
 * Entra nas rotas com `rotaPermissoes()` (app.routes), e os dados vêm do `SaeaPermissionsStore`
 * (`provideSaeaPermissions` em app.config).
 */
@Component({
  selector: 'saea-permissions-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    SaeaAlertComponent,
    SaeaBadgeComponent,
    SaeaButtonComponent,
    SaeaCardComponent,
    SaeaCheckboxComponent,
    SaeaDialogComponent,
    SaeaDialogFooterDirective,
    SaeaDialogMetaDirective,
    SaeaEmptyStateComponent,
    SaeaInputComponent,
    SaeaSelectComponent,
    SaeaSkeletonComponent,
    SaeaSpinnerComponent,
    SaeaTabsComponent,
    UnidadesSeriesComponent,
  ],
  host: { class: 'saea-permissions-page' },
  template: `
    <!-- Sempre no DOM, para o leitor de tela anunciar cada gravação ("Painel: Ver salvo."). -->
    <p class="saea-permissions__sr-only" role="status" aria-live="polite">{{ announcement() }}</p>
    <saea-card
      title="Permissões"
      [subtitle]="
        bySystem
          ? 'Escolha um sistema do RM e um perfil dele, ou um usuário, e marque o que ele pode fazer em cada tela e, para usuário, em quais unidades e séries.'
          : withProfiles
          ? 'Escolha um perfil do RM ou um usuário e marque o que ele pode fazer em cada tela e, para usuário, em quais unidades e séries.'
          : 'Escolha um usuário e marque o que ele pode fazer em cada tela e em quais unidades e séries.'
      "
    >
      <div class="saea-permissions__content">
        @if (demo) {
          <saea-alert tone="warning" label="Demonstração" icon="science">
            As permissões ainda não são gravadas e nenhuma tela é travada de verdade. Ao recarregar a página, tudo
            volta ao início.
          </saea-alert>
        }

        @switch (state()) {
          @case ('loading') {
            <ul class="saea-permissions__skeleton" role="list" aria-busy="true" aria-label="Carregando as permissões">
              @for (row of skeletonRows(); track $index) {
                <li><saea-skeleton width="100%" height="44px" radius="var(--radius-sm)" /></li>
              }
            </ul>
          }
          @case ('error') {
            <saea-empty-state icon="cloud_off" title="Não foi possível carregar as permissões" description="Verifique a conexão e tente de novo.">
              <button saea-button size="sm" variant="secondary" icon="refresh" (click)="load()">Tentar de novo</button>
            </saea-empty-state>
          }
          @case ('denied') {
            <saea-empty-state icon="lock" title="Você não tem acesso às permissões" description="Peça a um administrador deste sistema." />
          }
          @default {
            @if (syncNotice(); as notice) {
              <saea-alert tone="primary" icon="sync" dismissible (closed)="syncNotice.set(null)">{{ notice }}</saea-alert>
            }
            @if (saveError(); as erro) {
              <saea-alert tone="danger" dismissible (closed)="saveError.set(null)">{{ erro }}</saea-alert>
            }

            <!--
              Quem recebe o acesso: o cartão do perfil do RM ou o do usuário; o que está em uso fica destacado.
              Recriado (chave) quando a troca é cancelada, para os selects voltarem a quem está escolhido.
            -->
            @for (chave of [chaveDoSeletor()]; track chave) {
            <div class="saea-permissions__bar" [class.saea-permissions__bar--single]="!withProfiles">
              @if (withProfiles) {
                <section
                  class="saea-permissions__picker"
                  [class.saea-permissions__picker--active]="selected()?.kind === 'profile'"
                  aria-labelledby="saea-permissions-picker-profile"
                >
                  <h4 class="saea-permissions__picker-title" id="saea-permissions-picker-profile">
                    <span class="material-icons" aria-hidden="true">badge</span> Perfil do RM
                  </h4>
                  <div class="saea-permissions__picker-fields">
                    @if (bySystem) {
                      <saea-select
                        class="saea-permissions__system"
                        label="Sistema do RM"
                        icon="apps"
                        placeholder="Escolha o sistema"
                        [options]="systemOptions()"
                        [value]="systemCode()"
                        (valueChange)="selectSystem($event)"
                      />
                    }
                    <saea-select
                      class="saea-permissions__profile"
                      label="Perfil"
                      icon="badge"
                      [placeholder]="
                        profilesLoading()
                          ? 'Carregando os perfis…'
                          : bySystem && !systemCode()
                            ? 'Escolha o sistema antes'
                            : 'Escolha o perfil'
                      "
                      [options]="profileOptions()"
                      [disabled]="(bySystem && !systemCode()) || trocaTravada()"
                      [value]="selected()?.kind === 'profile' ? selectedKey() : null"
                      (valueChange)="selectSubject($event, 'profile')"
                    />
                  </div>
                </section>
                <span class="saea-permissions__or" aria-hidden="true">ou</span>
              }
              <section
                class="saea-permissions__picker"
                [class.saea-permissions__picker--active]="withProfiles && selected()?.kind === 'user'"
                aria-labelledby="saea-permissions-picker-user"
              >
                <h4 class="saea-permissions__picker-title" id="saea-permissions-picker-user">
                  <span class="material-icons" aria-hidden="true">person</span> Usuário
                </h4>
                <!-- A unidade antes do usuário: escolhida, o select traz todos os usuários dela. -->
                <div class="saea-permissions__picker-fields saea-permissions__picker-fields--user">
                  <saea-select
                    class="saea-permissions__unit"
                    label="Unidade"
                    icon="apartment"
                    [placeholder]="unidadePlaceholder()"
                    [options]="unidadeOptions()"
                    [disabled]="escopoEstado() !== 'ready' || trocaTravada()"
                    [value]="unidadeValor()"
                    (valueChange)="escolherUnidade($event)"
                  />
                  <saea-select
                    class="saea-permissions__subject"
                    label="Usuário"
                    icon="person"
                    [placeholder]="usuarioPlaceholder()"
                    [helper]="unidade() === null ? 'Quem já tem regra. Escolha a unidade para ver todos dela.' : undefined"
                    [error]="erroUsuarios()"
                    [options]="usuarioOptions()"
                    [disabled]="lendoUsuarios() || trocaTravada()"
                    [value]="selected()?.kind === 'user' ? selectedKey() : null"
                    (valueChange)="selectSubject($event, 'user')"
                  />
                  @if (access().canEdit) {
                    <form class="saea-permissions__find" (submit)="$event.preventDefault(); findUser()">
                      <saea-input
                        class="saea-permissions__find-input"
                        label="Ou pelo login ou CPF"
                        placeholder="Login ou CPF"
                        icon="person_search"
                        [value]="userQuery()"
                        [error]="userError()"
                        [disabled]="searching() || trocaTravada()"
                        (valueChange)="userQuery.set($event); userError.set(null)"
                      />
                      <button
                        saea-button
                        type="submit"
                        variant="secondary"
                        icon="person_add"
                        aria-label="Adicionar usuário"
                        [disabled]="!userQuery().trim() || searching() || trocaTravada()"
                      >
                        Adicionar
                      </button>
                    </form>
                  }
                </div>
              </section>
            </div>
            }

            @if (screens().length === 0) {
              <saea-empty-state
                icon="account_tree"
                title="Nenhuma tela encontrada"
                description="A lista sai das rotas do app. Rotas com componente aparecem aqui, menos as de login e as marcadas com data.saeaMenu: false."
              />
            } @else if (!selected()) {
              <saea-empty-state
                [icon]="withProfiles ? 'badge' : 'person_search'"
                [title]="withProfiles ? 'Escolha um perfil ou um usuário' : 'Escolha um usuário'"
                [description]="
                  access().canEdit
                    ? 'Escolha na lista quem já tem regras (ou a unidade, para ver todos dela), ou busque outro pelo login ou CPF. As telas do app aparecem aqui, cada uma com Ocultar, Ver e Editar.'
                    : 'Ninguém tem regras ainda. As telas do app aparecem aqui, cada uma com Ocultar, Ver e Editar.'
                "
              />
            } @else {
              @let doUsuario = selected()!.kind === 'user';
              <section class="saea-permissions__access" [attr.aria-label]="'Acesso de ' + subjectLabel(selected()!)">
                <!-- De quem é o acesso que aparece embaixo, e o resumo das duas partes. -->
                <div class="saea-permissions__who-bar">
                  <h3 class="saea-permissions__who">
                    <!-- &ngsp;: um espaço de verdade entre as partes, para o leitor de tela e para quem copia. -->
                    <span class="saea-permissions__who-kind">{{ selected()!.kind === 'profile' ? 'Perfil do RM' : 'Usuário' }}</span>&ngsp;
                    <span class="saea-permissions__who-name">{{ selected()!.nome }}</span>&ngsp;
                    <span class="saea-permissions__who-extra">{{ subjectExtra(selected()!) }}</span>
                  </h3>
                  <span class="saea-permissions__chips">
                    <saea-badge tone="info">{{ resumoDasTelas() }}</saea-badge>
                    @if (doUsuario && escopoEstado() === 'ready') {
                      @let unidades = unidadesGravadas().length;
                      @if (unidades > 0) {
                        <saea-badge tone="warning">Vê só {{ unidades }} {{ unidades === 1 ? 'unidade' : 'unidades' }}</saea-badge>
                      } @else {
                        <saea-badge tone="success">Vê todas as unidades</saea-badge>
                      }
                    }
                  </span>
                </div>

                <!-- Usuário: Telas e Unidades e séries. Os dois painéis ficam montados: trocar de aba não perde o rascunho. -->
                @if (doUsuario) {
                  <saea-tabs
                    class="saea-permissions__tabs"
                    [tabs]="abas"
                    [active]="abaAtiva()"
                    (activeChange)="escolherAba($event)"
                    [ariaLabel]="'O que ' + selected()!.nome + ' pode'"
                    idPrefix="saea-permissions"
                  />
                }
                <div
                  class="saea-permissions__panel"
                  [hidden]="abaAtiva() !== 'telas'"
                  [attr.role]="doUsuario ? 'tabpanel' : null"
                  [attr.id]="doUsuario ? 'saea-permissions-panel-telas' : null"
                  [attr.aria-labelledby]="doUsuario ? 'saea-permissions-tab-telas' : null"
                >
                <div class="saea-permissions__access-head">
                  <p class="saea-permissions__legend">
                    <strong>Ver</strong> consulta sem alterar · <strong>Editar</strong> consulta e altera ·
                    <strong>Ocultar</strong> não aparece no menu
                  </p>
                  <p class="saea-permissions__legend">
                    Marcado mais claro é o <strong>padrão</strong>, sem regra gravada: todo usuário já edita as telas (Permissões
                    fica oculta). Clique nele para gravar a regra.
                  </p>
                </div>

                <div class="saea-permissions__groups">
                  @for (group of groups(); track group.name) {
                    <section class="saea-permissions__group" [attr.aria-label]="group.name">
                      <header class="saea-permissions__group-head">
                        <span class="saea-permissions__group-title">
                          <h4 class="saea-permissions__group-name">{{ group.name }}</h4>
                          <small class="saea-permissions__group-count">· {{ group.rows.length }} {{ group.rows.length === 1 ? 'tela' : 'telas' }}</small>
                        </span>
                        @if (access().canEdit) {
                          <span class="saea-permissions__all" [attr.aria-busy]="groupBusy(group) || null">
                            @if (groupBusy(group)) {
                              <saea-spinner [size]="14" tone="var(--saea-primary-strong)" [label]="'Salvando as telas de ' + group.name" />
                            }
                            <span>Todas:</span>
                            @for (option of levels; track option.level) {
                              <button
                                type="button"
                                class="saea-permissions__all-option"
                                [disabled]="groupSaving(group)"
                                [attr.aria-label]="option.label + ' em todas as telas de ' + group.name"
                                (click)="setGroup(group, option.level)"
                              >
                                {{ option.label }}
                              </button>
                            }
                          </span>
                        }
                        <!-- Como as telas do grupo estão, de relance: "2 Editar · 1 Ver · 3 Editar (padrão)". -->
                        <span class="saea-permissions__summary">
                          @for (item of groupSummary(group); track item.key) {
                            <span class="saea-permissions__pill" [attr.data-level]="item.key">{{ item.count }} {{ item.label }}</span>
                          }
                        </span>
                      </header>
                      <ul class="saea-permissions__rows" role="list">
                        @for (row of group.rows; track row.screen.id) {
                          <li class="saea-permissions__row">
                            <!-- O retorno da gravação: um destaque na cor do nível que some sozinho (atrás do conteúdo). -->
                            @for (f of feedbackOf(row); track f.seq) {
                              <span class="saea-permissions__flash" [attr.data-tone]="f.tone" aria-hidden="true"></span>
                            }
                            <span class="saea-permissions__text">
                              <span class="saea-permissions__label">{{ row.screen.label }}</span>
                              @if (row.screen.description) {
                                <span class="saea-permissions__description">{{ row.screen.description }}</span>
                              }
                              @if (row.scope) {
                                <span class="saea-permissions__scope-text">Só em: {{ row.scope }}</span>
                              }
                            </span>
                            @if (restrictions && access().canEdit && (row.level === 'view' || row.level === 'edit')) {
                              <button
                                type="button"
                                class="saea-permissions__scope"
                                [disabled]="row.saving"
                                [attr.aria-label]="'Onde vale o acesso a ' + row.screen.label + ': ' + (row.scope || 'em tudo')"
                                [attr.title]="'Onde vale: ' + (row.scope || 'em tudo')"
                                (click)="openScope(row)"
                              >
                                <span class="material-icons" aria-hidden="true">tune</span>
                              </button>
                            }
                            @if (row.saving && !groupBusy(group)) {
                              <saea-spinner
                                class="saea-permissions__spinner"
                                [size]="16"
                                tone="var(--saea-primary-strong)"
                                [label]="'Salvando ' + row.screen.label"
                              />
                            }
                            <!-- O selo some sozinho; o leitor de tela ouve o aviso da região aria-live. -->
                            @for (f of feedbackOf(row); track f.seq) {
                              <span class="saea-permissions__saved" [class.saea-permissions__saved--error]="!f.ok" aria-hidden="true">
                                <span class="material-icons">{{ f.ok ? 'check_circle' : 'error' }}</span>{{ f.text }}
                              </span>
                            }
                            <span
                              class="saea-permissions__levels"
                              role="group"
                              [attr.aria-label]="'Acesso a ' + row.screen.label"
                              [attr.aria-busy]="row.saving || null"
                            >
                              @for (option of levels; track option.level) {
                                <button
                                  type="button"
                                  class="saea-permissions__level"
                                  [class.saea-permissions__level--active]="row.shown === option.level"
                                  [class.saea-permissions__level--padrao]="row.byDefault && row.shown === option.level"
                                  [attr.data-level]="option.level"
                                  [attr.aria-pressed]="row.shown === option.level"
                                  [disabled]="!access().canEdit || row.saving"
                                  [attr.title]="levelTitle(row, option.level)"
                                  (click)="choose(row, option.level)"
                                >
                                  {{ option.label }}
                                </button>
                              }
                            </span>
                          </li>
                        }
                      </ul>
                    </section>
                  }
                </div>
                </div>

                @if (doUsuario) {
                  <div
                    class="saea-permissions__panel"
                    [hidden]="abaAtiva() !== 'unidades'"
                    role="tabpanel"
                    id="saea-permissions-panel-unidades"
                    aria-labelledby="saea-permissions-tab-unidades"
                  >
                    @switch (escopoEstado()) {
                      @case ('ready') {
                        <app-unidades-series
                          [usuario]="usuarioDoPainel()!"
                          [opcoes]="opcoesEscopo()"
                          [gravado]="unidadesGravadas()"
                          [podeEditar]="access().canEdit"
                          (salvo)="aoSalvarUnidades($event)"
                          (falhou)="recarregarColaboradores()"
                        />
                      }
                      @case ('error') {
                        <div class="saea-permissions__escopo-erro">
                          <saea-alert tone="danger">{{ escopoErro() }}</saea-alert>
                          <button saea-button size="sm" variant="secondary" icon="refresh" (click)="carregarEscopo()">Tentar de novo</button>
                        </div>
                      }
                      @default {
                        <div class="saea-permissions__skeleton" aria-busy="true" aria-label="Lendo as unidades e séries no RM">
                          <saea-skeleton width="60%" height="16px" />
                          <saea-skeleton width="100%" height="48px" radius="var(--radius-sm)" />
                          <saea-skeleton width="100%" height="48px" radius="var(--radius-sm)" />
                        </div>
                      }
                    }
                  </div>
                }
              </section>
            }
          }
        }
      </div>
    </saea-card>

    <saea-dialog
      [open]="!!scope()"
      (openChange)="onScopeOpenChange($event)"
      [eyebrow]="selected() ? subjectLabel(selected()!) : ''"
      [title]="scope()?.screen.label ?? ''"
    >
      <span saeaDialogMeta><span class="material-icons" aria-hidden="true">tune</span> Onde o acesso vale</span>
      @if (scope(); as edit) {
        @switch (optionsState()) {
          @case ('ready') {
            <div class="saea-permissions__scope-form">
              <fieldset class="saea-permissions__fieldset">
                <legend>Filiais</legend>
                @if (options().filiais.length) {
                  <p class="saea-permissions__hint">Nenhuma marcada: vale em todas.</p>
                  <div class="saea-permissions__checks">
                    @for (filial of options().filiais; track filial.codFilial) {
                      <saea-checkbox
                        [label]="filial.nome"
                        [checked]="edit.filiais.has(filial.codFilial)"
                        (checkedChange)="toggleBranch(filial.codFilial, $event)"
                      />
                    }
                  </div>
                } @else {
                  <p class="saea-permissions__hint">O sistema ainda não informa as filiais: o acesso vale em todas.</p>
                }
              </fieldset>
              @if (options().cursos.length) {
                <fieldset class="saea-permissions__fieldset">
                  <legend>Cursos e séries</legend>
                  <p class="saea-permissions__hint">Nenhum marcado: vale em todos. Marque o curso para todas as séries dele, ou só algumas séries.</p>
                  @for (course of options().cursos; track course.codCurso) {
                    <div class="saea-permissions__course">
                      <saea-checkbox
                        [label]="course.nome"
                        [checked]="courseState(edit, course) === 'all'"
                        [indeterminate]="courseState(edit, course) === 'some'"
                        (checkedChange)="toggleCourse(course, $event)"
                      />
                      @if (course.series.length) {
                        <div class="saea-permissions__series">
                          @for (serie of course.series; track serie.codHabilitacao) {
                            <saea-checkbox
                              [label]="serie.nome"
                              [checked]="serieChecked(edit, course, serie.codHabilitacao)"
                              (checkedChange)="toggleSerie(course, serie.codHabilitacao, $event)"
                            />
                          }
                        </div>
                      }
                    </div>
                  }
                </fieldset>
              }
              @if (scopeError(); as erro) {
                <saea-alert tone="danger">{{ erro }}</saea-alert>
              }
            </div>
          }
          @case ('error') {
            <saea-empty-state icon="cloud_off" title="Não foi possível carregar as filiais e os cursos">
              <button saea-button size="sm" variant="secondary" icon="refresh" (click)="loadOptions()">Tentar de novo</button>
            </saea-empty-state>
          }
          @default {
            <div class="saea-permissions__skeleton" aria-busy="true">
              <saea-skeleton width="40%" height="16px" />
              <saea-skeleton width="100%" height="64px" />
              <saea-skeleton width="100%" height="120px" />
            </div>
          }
        }
      }
      <button saeaDialogFooter saea-button variant="ghost" (click)="closeScope()">Cancelar</button>
      <button saeaDialogFooter saea-button icon="check" [disabled]="optionsState() !== 'ready' || scopeSaving()" (click)="saveScope()">
        Salvar
      </button>
    </saea-dialog>
  `,
  styles: `
    :host {
      display: block;
      font-family: var(--font-body);
    }
    .saea-permissions__content {
      display: flex;
      flex-direction: column;
      gap: var(--sp-4);
    }
    .saea-permissions__skeleton {
      display: flex;
      flex-direction: column;
      gap: var(--sp-2);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    /* ── Quem recebe o acesso: dois cartões, "ou" no meio ─────────────── */
    /* O cartão do usuário tem três campos (unidade, usuário, login ou CPF): fica com o dobro do espaço. */
    .saea-permissions__bar {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 2fr);
      align-items: stretch;
      gap: var(--sp-3);
    }
    .saea-permissions__bar--single {
      grid-template-columns: minmax(0, 1fr);
      max-width: 960px;
    }
    .saea-permissions__picker {
      display: flex;
      flex-direction: column;
      gap: var(--sp-3);
      min-width: 0;
      container-type: inline-size;
      padding: var(--sp-4);
      border: 1px solid var(--saea-border);
      border-radius: var(--radius-sm);
      background: var(--saea-surface);
      transition:
        border-color var(--dur-short) var(--ease-out),
        box-shadow var(--dur-short) var(--ease-out);
    }
    .saea-permissions__picker--active {
      border-color: var(--saea-primary-strong);
      box-shadow: 0 0 0 1px var(--saea-primary-strong);
    }
    .saea-permissions__picker-title {
      display: flex;
      align-items: center;
      gap: var(--sp-2);
      margin: 0;
      font-size: var(--fs-sm);
      line-height: 1.4;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--saea-ink-soft);
    }
    .saea-permissions__picker-title .material-icons {
      font-size: 18px;
      color: var(--saea-primary-strong);
    }
    .saea-permissions__picker--active .saea-permissions__picker-title {
      color: var(--saea-ink);
    }
    .saea-permissions__picker-fields {
      display: grid;
      /* 260px: o "Adicionar" (campo + botão) cabe sem cortar o "Login ou CPF"; menos que isso, um embaixo do outro. */
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
      align-items: start;
      gap: var(--sp-3);
    }
    /* Unidade, Usuário e o login ou CPF lado a lado; no cartão estreito, um embaixo do outro. */
    .saea-permissions__picker-fields--user {
      grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr) minmax(0, 1.2fr);
    }
    @container (max-width: 680px) {
      .saea-permissions__picker-fields--user {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    .saea-permissions__or {
      align-self: center;
      font-size: var(--fs-sm);
      font-weight: 600;
      color: var(--saea-ink-faint);
    }
    @media (max-width: 760px) {
      .saea-permissions__bar {
        grid-template-columns: minmax(0, 1fr);
      }
      .saea-permissions__or {
        justify-self: center;
      }
    }
    /* min-width 0: no celular o campo encolhe e o "Adicionar" não passa da borda. */
    .saea-permissions__find {
      display: flex;
      align-items: flex-start;
      gap: var(--sp-2);
      min-width: 0;
    }
    .saea-permissions__find-input {
      flex: 1 1 auto;
      min-width: 0;
    }
    /* Alinha o botão com o campo (o rótulo do campo fica em cima). */
    .saea-permissions__find button {
      margin-top: calc(var(--fs-sm) * 1.35 + var(--sp-2));
    }

    /* ── Acesso às telas ─────────────────────────────────────────────── */
    .saea-permissions__access {
      display: flex;
      flex-direction: column;
      gap: var(--sp-3);
    }
    .saea-permissions__access-head {
      display: flex;
      flex-direction: column;
      gap: var(--sp-2);
    }
    /* As abas: os dois painéis ficam montados; o escondido sai da tela (o display do painel venceria o hidden). */
    .saea-permissions__panel {
      display: flex;
      flex-direction: column;
      gap: var(--sp-3);
      min-width: 0;
    }
    .saea-permissions__panel[hidden] {
      display: none;
    }
    .saea-permissions__escopo-erro {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--sp-3);
    }
    /* A faixa de quem: "PERFIL DO RM  Coordenação  TOTVS Educacional", com o resumo à direita. */
    .saea-permissions__who-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--sp-2) var(--sp-4);
      padding: var(--sp-3) var(--sp-4);
      border-radius: var(--radius-sm);
      background: color-mix(in srgb, var(--saea-primary-strong) 10%, var(--saea-surface));
    }
    .saea-permissions__chips {
      display: flex;
      flex-wrap: wrap;
      gap: var(--sp-2);
    }
    .saea-permissions__who {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: var(--sp-1) var(--sp-3);
      min-width: 0;
      margin: 0;
      font-size: var(--fs-base);
      font-weight: 400;
      line-height: 1.35;
      color: var(--saea-ink);
    }
    .saea-permissions__who-kind {
      font-size: var(--fs-xs, 12px);
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--saea-primary-strong);
    }
    .saea-permissions__who-name {
      font-weight: 600;
    }
    .saea-permissions__who-extra {
      font-size: var(--fs-sm);
      color: var(--saea-ink-soft);
    }
    .saea-permissions__legend {
      margin: 0;
      font-size: var(--fs-sm);
      line-height: 1.45;
      color: var(--saea-ink-soft);
    }
    .saea-permissions__legend strong {
      font-weight: 600;
      color: var(--saea-ink);
    }
    .saea-permissions__groups {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 440px), 1fr));
      align-items: start;
      gap: var(--sp-4);
    }
    .saea-permissions__group {
      min-width: 0;
      border: 1px solid var(--saea-border);
      border-radius: var(--radius-sm);
      background: var(--saea-surface);
      overflow: hidden;
    }
    .saea-permissions__group-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--sp-1) var(--sp-3);
      padding: var(--sp-3) var(--sp-4);
      border-bottom: 1px solid var(--saea-border);
      background: var(--saea-surface-sunken);
    }
    .saea-permissions__group-title {
      display: inline-flex;
      align-items: baseline;
      gap: var(--sp-1);
    }
    .saea-permissions__group-count {
      font-size: var(--fs-sm);
      color: var(--saea-ink-faint);
    }
    /* O resumo vai numa linha própria, embaixo do nome e do "Todas:". */
    .saea-permissions__summary {
      display: flex;
      flex-basis: 100%;
      flex-wrap: wrap;
      gap: var(--sp-1);
    }
    .saea-permissions__pill {
      padding: 1px 9px;
      border-radius: 999px;
      font-size: var(--fs-xs, 12px);
      line-height: 1.6;
      font-variant-numeric: tabular-nums;
      color: var(--saea-ink-soft);
      background: var(--saea-chip-bg);
    }
    /* Todos os níveis em preto, sem uma cor para cada um: o texto já diz o nível. */
    .saea-permissions__pill[data-level='edit'],
    .saea-permissions__pill[data-level='view'],
    .saea-permissions__pill[data-level='hide'] {
      color: var(--saea-ink);
    }
    /* O padrão (sem regra gravada) e as outras regras: só o contorno, mais claro. */
    .saea-permissions__pill[data-level='none'],
    .saea-permissions__pill[data-level='edit-padrao'],
    .saea-permissions__pill[data-level='hide-padrao'] {
      background: transparent;
      box-shadow: inset 0 0 0 1px var(--saea-border);
    }
    /* line-height explícito: o CSS global dos apps costuma mexer no dos títulos (h4). */
    .saea-permissions__group-name {
      margin: 0;
      font-size: var(--fs-sm);
      line-height: 1.4;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--saea-ink-soft);
    }
    .saea-permissions__all {
      display: inline-flex;
      align-items: center;
      gap: var(--sp-2);
      font-size: var(--fs-sm);
      line-height: 1.4;
      color: var(--saea-ink-soft);
    }
    .saea-permissions__all-option {
      padding: 0;
      border: 0;
      background: none;
      font: inherit;
      color: var(--saea-primary-strong);
      cursor: pointer;
    }
    .saea-permissions__all-option:hover:not(:disabled) {
      text-decoration: underline;
    }
    .saea-permissions__all-option:disabled {
      opacity: 0.5;
      cursor: default;
    }
    .saea-permissions__rows {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    /* position + isolation: o destaque da gravação (z-index -1) fica atrás do conteúdo e dentro da linha. */
    .saea-permissions__row {
      position: relative;
      isolation: isolate;
      display: flex;
      align-items: center;
      gap: var(--sp-2) var(--sp-3);
      padding: var(--sp-3) var(--sp-4);
    }
    .saea-permissions__row + .saea-permissions__row {
      border-top: 1px solid var(--saea-border);
    }

    /* ── Retorno da gravação ─────────────────────────────────────────── */
    /*
     * A linha acende e apaga: no azul de informação do app (o dos avisos e toasts "info", --saea-primary-fill;
     * o --saea-info da lib é âmbar), o mesmo para todos os níveis; em vermelho só no erro.
     */
    .saea-permissions__flash {
      --flash: var(--saea-primary-fill, var(--saea-primary));
      position: absolute;
      inset: 0;
      z-index: -1;
      pointer-events: none;
      background: color-mix(in srgb, var(--flash) 14%, transparent);
      box-shadow: inset 3px 0 0 var(--flash);
      animation: saea-permissions-flash 2.6s var(--ease-out) forwards;
    }
    .saea-permissions__flash[data-tone='error'] {
      --flash: var(--saea-danger);
      background: color-mix(in srgb, var(--flash) 14%, transparent);
      animation-duration: 5s;
    }
    @keyframes saea-permissions-flash {
      0%,
      55% {
        opacity: 1;
      }
      100% {
        opacity: 0;
      }
    }
    /* O selo ao lado dos botões: "Salvo", "Voltou ao padrão" ou "Não salvou". */
    .saea-permissions__saved {
      display: inline-flex;
      flex-shrink: 0;
      align-items: center;
      gap: 4px;
      padding: 2px 9px 2px 6px;
      border-radius: 999px;
      font-size: var(--fs-sm);
      font-weight: 600;
      line-height: 1.4;
      white-space: nowrap;
      /* Verde de sucesso: é a confirmação da gravação, não a cor de um nível. */
      color: var(--saea-success);
      background: color-mix(in srgb, var(--saea-success) 14%, var(--saea-surface));
      animation: saea-permissions-saved 2.6s var(--ease-out) forwards;
    }
    .saea-permissions__saved .material-icons {
      font-size: 16px;
    }
    .saea-permissions__saved--error {
      color: var(--saea-danger);
      background: color-mix(in srgb, var(--saea-danger) 12%, var(--saea-surface));
      animation-duration: 5s;
    }
    @keyframes saea-permissions-saved {
      0% {
        opacity: 0;
        transform: translateX(6px);
      }
      8%,
      85% {
        opacity: 1;
        transform: none;
      }
      100% {
        opacity: 0;
      }
    }
    /* Sem animação: o destaque e o selo ficam parados e somem juntos, quando o tempo acaba. */
    @media (prefers-reduced-motion: reduce) {
      .saea-permissions__flash,
      .saea-permissions__saved {
        animation: none;
      }
    }
    .saea-permissions__sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: -1px;
      padding: 0;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
      border: 0;
    }
    .saea-permissions__text {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .saea-permissions__label {
      font-size: var(--fs-lg);
      line-height: 1.35;
      color: var(--saea-ink);
    }
    .saea-permissions__description,
    .saea-permissions__scope-text {
      font-size: var(--fs-sm);
      line-height: 1.35;
      color: var(--saea-ink-soft);
    }
    .saea-permissions__scope-text {
      color: var(--saea-primary-strong);
    }
    .saea-permissions__scope {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      width: 30px;
      height: 30px;
      padding: 0;
      border: 0;
      border-radius: 8px;
      background: none;
      color: var(--saea-ink-faint);
      cursor: pointer;
    }
    .saea-permissions__scope .material-icons {
      font-size: 18px;
    }
    .saea-permissions__scope:hover:not(:disabled) {
      background: var(--saea-chip-bg);
      color: var(--saea-primary-strong);
    }
    .saea-permissions__spinner {
      flex-shrink: 0;
    }
    /* Os três níveis: um trilho cinza e o escolhido em destaque, como um seletor. */
    .saea-permissions__levels {
      display: inline-flex;
      flex-shrink: 0;
      gap: 2px;
      padding: 3px;
      border-radius: 10px;
      background: var(--saea-chip-bg);
    }
    .saea-permissions__levels[aria-busy='true'] {
      opacity: 0.6;
    }
    .saea-permissions__level {
      min-width: 60px;
      min-height: 30px;
      padding: 0 var(--sp-3);
      border: 0;
      border-radius: 8px;
      background: transparent;
      font: inherit;
      font-size: var(--fs-md);
      color: var(--saea-ink-soft);
      cursor: pointer;
      transition:
        background var(--dur-short) var(--ease-out),
        color var(--dur-short) var(--ease-out),
        box-shadow var(--dur-short) var(--ease-out);
    }
    .saea-permissions__level:hover:not(:disabled):not(.saea-permissions__level--active) {
      color: var(--saea-ink);
    }
    .saea-permissions__level:disabled {
      cursor: default;
    }
    .saea-permissions__level:focus-visible,
    .saea-permissions__all-option:focus-visible,
    .saea-permissions__scope:focus-visible {
      outline: 2px solid var(--saea-primary);
      outline-offset: 1px;
    }
    .saea-permissions__level--active {
      background: var(--saea-surface);
      box-shadow:
        0 1px 2px rgba(15, 23, 42, 0.1),
        0 1px 3px rgba(15, 23, 42, 0.06);
      font-weight: 600;
      color: var(--saea-ink);
    }
    /*
     * O padrão (sem regra gravada): marcado, mas mais claro que uma regra gravada. Sem o branco e a sombra
     * do botão gravado: um fundo leve, um contorno e o texto em cinza. Gravar a regra deixa o botão cheio.
     * Todos os níveis em preto, sem uma cor para cada um.
     */
    .saea-permissions__level--padrao {
      background: color-mix(in srgb, var(--saea-ink) 5%, var(--saea-surface));
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--saea-ink) 22%, transparent);
      font-weight: 500;
      color: var(--saea-ink-soft);
    }

    /* ── Diálogo de restrições ───────────────────────────────────────── */
    .saea-permissions__scope-form {
      display: flex;
      flex-direction: column;
      gap: var(--sp-4);
      text-align: left;
    }
    .saea-permissions__fieldset {
      display: flex;
      flex-direction: column;
      gap: var(--sp-2);
      margin: 0;
      padding: 0;
      border: 0;
    }
    .saea-permissions__fieldset legend {
      padding: 0;
      margin-bottom: var(--sp-1);
      font-weight: 700;
      color: var(--saea-ink);
    }
    .saea-permissions__hint {
      margin: 0;
      font-size: var(--fs-sm);
      color: var(--saea-ink-soft);
    }
    .saea-permissions__checks {
      display: flex;
      flex-wrap: wrap;
      gap: var(--sp-2) var(--sp-4);
    }
    .saea-permissions__course {
      padding: var(--sp-2) 0;
      border-top: 1px solid var(--saea-border);
    }
    .saea-permissions__series {
      display: flex;
      flex-wrap: wrap;
      gap: var(--sp-1) var(--sp-4);
      padding: var(--sp-1) 0 0 var(--sp-6);
    }

    /* Celular: o nome em cima e os níveis embaixo, à direita. */
    @media (max-width: 560px) {
      .saea-permissions__row {
        flex-wrap: wrap;
        padding: var(--sp-3);
      }
      .saea-permissions__text {
        flex-basis: 100%;
      }
      .saea-permissions__levels {
        margin-left: auto;
      }
    }
  `,
})
export class PermissoesComponent {
  /** Rotas lidas para montar a lista. Padrão: as do app (`Router.config`). */
  readonly routes = input<Routes>();

  /**
   * Avisa quando uma gravação termina (dando certo ou não; no "Todas:", uma vez só, no fim), para o app
   * reler o que a pessoa logada pode e aplicar no menu sem recarregar a página.
   */
  readonly rulesChange = output<void>();

  private readonly config = inject(SAEA_PERMISSIONS_CONFIG);
  private readonly store = inject(SAEA_PERMISSIONS_STORE);
  private readonly router = inject(Router, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  protected readonly demo = !!this.store.demo;
  protected readonly levels = LEVELS;
  protected readonly restrictions = this.config.restrictions;
  /** Perfis do RM na lista (`profiles` na configuração); sem isso, só usuários. */
  protected readonly withProfiles = this.config.profiles;
  /**
   * Com perfis e um store que lista os sistemas do RM: primeiro o sistema (GSISTEMA), depois os perfis
   * dele (GPERFIL). Cada app SAEA pode dar acesso a perfis de qualquer sistema.
   */
  private readonly bySystemSignal = signal(this.withProfiles && !!this.store.systems);
  /** Se o backend não tem `sistemas` (backend antigo), volta para a lista de perfis de uma vez. */
  protected get bySystem(): boolean {
    return this.bySystemSignal();
  }

  protected readonly screens = computed(() =>
    saeaScreensFromRoutes(this.routes() ?? this.router?.config ?? [], { ignore: this.config.ignore }),
  );

  protected readonly state = signal<LoadState>('loading');
  protected readonly access = signal<SaeaPermissionsAccess>({ canView: false, canEdit: false });
  private readonly rules = signal<SaeaPermissionRule[]>([]);
  private readonly profiles = signal<SaeaProfileSubject[]>([]);
  private readonly systems = signal<SaeaSystemOption[]>([]);
  /** O sistema escolhido no select (só com `bySystem`); os perfis da lista são os dele. */
  protected readonly systemCode = signal<string | null>(null);
  protected readonly profilesLoading = signal(false);
  protected readonly systemOptions = computed<SaeaSelectOption[]>(() =>
    this.systems().map((s) => ({ value: s.codSistema, label: `${s.nome} (${s.codSistema})` })),
  );
  /** Usuários achados pela busca que ainda não têm regra. */
  private readonly foundUsers = signal<SaeaUserSubject[]>([]);
  protected readonly selectedKey = signal<string | null>(null);
  /** Telas gravando agora (chave = screenKey). */
  private readonly saving = signal<ReadonlySet<string>>(new Set());
  /** Grupos gravando pelo "Todas:" (nome do grupo): mostram um spinner só, no cabeçalho. */
  private readonly busyGroups = signal<ReadonlySet<string>>(new Set());
  protected readonly saveError = signal<string | null>(null);
  protected readonly syncNotice = signal<string | null>(null);
  private synced = false;
  /** O retorno de cada gravação (chave = feedbackKey: sujeito + tela), até sumir. */
  private readonly feedbacks = signal<ReadonlyMap<string, Feedback>>(new Map());
  private feedbackSeq = 0;
  private readonly feedbackTimers = new Set<ReturnType<typeof setTimeout>>();
  /** O que o leitor de tela anuncia depois de cada gravação (região aria-live). */
  protected readonly announcement = signal('');
  private readonly toast = inject(ToastService);

  protected readonly userQuery = signal('');
  protected readonly userError = signal<string | null>(null);
  protected readonly searching = signal(false);

  protected readonly options = signal<SaeaRestrictionOptions>({ filiais: [], cursos: [] });
  protected readonly optionsState = signal<OptionsState>('idle');
  protected readonly scope = signal<ScopeEdit | null>(null);
  protected readonly scopeSaving = signal(false);
  protected readonly scopeError = signal<string | null>(null);

  // ── Unidades e séries (restrição "Filiais e séries", backend /api/escopo) ────────────────────────

  private readonly escopo = inject(EscopoService);
  protected readonly abas = ABAS;
  /** A aba escolhida; continua a mesma ao trocar de usuário (dá para passar por vários na mesma aba). */
  private readonly aba = signal<Aba>('telas');
  /** Perfil do RM só tem as telas. */
  protected readonly abaAtiva = computed<Aba>(() => (this.selected()?.kind === 'user' ? this.aba() : 'telas'));

  /** As unidades e séries para marcar e quem tem a restrição: lidas uma vez, junto com as regras. */
  protected readonly escopoEstado = signal<OptionsState>('idle');
  protected readonly escopoErro = signal<string | null>(null);
  protected readonly opcoesEscopo = signal<OpcoesEscopo>({ filiais: [], unidades: [] });
  private readonly colaboradoresEscopo = signal<ColaboradorEscopo[]>([]);

  /** A unidade do cartão Usuário: null = o select mostra quem já tem regra. */
  protected readonly unidade = signal<number | null>(null);
  /** Os usuários de cada unidade já lidos (API.PERM.USUFIL), para não ler de novo ao voltar a ela. */
  private readonly usuariosPorUnidade = signal<ReadonlyMap<number, UsuarioDaFilial[]>>(new Map());
  protected readonly lendoUsuarios = signal(false);
  protected readonly erroUsuarios = signal<string | null>(null);

  /** Muda quando uma troca de quem é cancelada: recria os selects, que voltam a quem está escolhido. */
  protected readonly chaveDoSeletor = signal(0);
  private readonly painelUnidades = viewChild(UnidadesSeriesComponent);
  /** Gravando as unidades e séries: não dá para trocar de quem até terminar. */
  protected readonly trocaTravada = computed(() => !!this.painelUnidades()?.gravando());

  /**
   * Quem já tem regra primeiro (por nome): regra numa tela ou a restrição de unidades. Depois os usuários
   * achados e os perfis do RM. Só por usuário (o padrão), as regras de perfil ficam de fora da lista; com o
   * select de sistema, só entram os perfis do sistema escolhido.
   */
  private readonly subjects = computed(() => {
    const all = new Map<string, { subject: SaeaPermissionSubject; screens: Set<string>; unidades: number }>();
    const system = this.systemCode()?.trim().toLowerCase() ?? null;
    for (const rule of this.rules()) {
      if (rule.subject.kind === 'profile') {
        if (!this.withProfiles) continue;
        if (this.bySystem && rule.subject.codSistema.trim().toLowerCase() !== system) continue;
      }
      const key = saeaSubjectKey(rule.subject);
      const entry = all.get(key) ?? { subject: rule.subject, screens: new Set<string>(), unidades: 0 };
      entry.screens.add(screenKey(rule.screenId));
      all.set(key, entry);
    }
    for (const colaborador of this.colaboradoresEscopo()) {
      const subject: SaeaUserSubject = { kind: 'user', codUsuario: colaborador.codUsuario, nome: colaborador.nome || colaborador.codUsuario };
      const key = saeaSubjectKey(subject);
      const entry = all.get(key) ?? { subject, screens: new Set<string>(), unidades: 0 };
      entry.unidades = colaborador.filiais.length;
      all.set(key, entry);
    }
    for (const subject of [...this.foundUsers(), ...this.profiles()]) {
      const key = saeaSubjectKey(subject);
      if (!all.has(key)) all.set(key, { subject, screens: new Set(), unidades: 0 });
    }
    const temRegra = (e: { screens: Set<string>; unidades: number }) => Number(e.screens.size > 0 || e.unidades > 0);
    return [...all.values()].sort((a, b) => temRegra(b) - temRegra(a) || a.subject.nome.localeCompare(b.subject.nome, 'pt-BR'));
  });

  protected readonly subjectOptions = computed<SaeaSelectOption[]>(() =>
    this.subjects().map(({ subject, screens, unidades }) => {
      const partes = [
        screens.size ? `${screens.size} ${screens.size === 1 ? 'tela' : 'telas'}` : '',
        unidades ? `${unidades} ${unidades === 1 ? 'unidade' : 'unidades'}` : '',
      ].filter(Boolean);
      return {
        value: saeaSubjectKey(subject),
        // No select de perfil, o "Perfil" na frente do nome sobra.
        label: `${subject.kind === 'profile' ? subject.nome : this.subjectLabel(subject)}${partes.length ? ` · ${partes.join(' · ')}` : ''}`,
      };
    }),
  );

  /** Os perfis do select Perfil (os do sistema escolhido, quando há o select de sistema). */
  protected readonly profileOptions = computed(() => this.subjectOptions().filter((o) => o.value.startsWith('profile:')));

  /** Os usuários do select Usuário: os que têm regra e os achados pela busca. */
  protected readonly userOptions = computed(() => this.subjectOptions().filter((o) => o.value.startsWith('user:')));

  protected readonly selected = computed(
    () => this.subjects().find((s) => saeaSubjectKey(s.subject) === this.selectedKey())?.subject ?? null,
  );

  /** As telas do sujeito escolhido, agrupadas na ordem em que os grupos aparecem nas rotas. */
  protected readonly groups = computed<Group[]>(() => {
    const subject = this.selected();
    if (!subject) return [];
    const key = saeaSubjectKey(subject);
    const mine = this.rules().filter((r) => saeaSubjectKey(r.subject) === key);
    const saving = this.saving();
    const feedbacks = this.feedbacks();
    const groups = new Map<string, Row[]>();
    for (const screen of this.screens()) {
      const rules = Object.fromEntries(
        SAEA_ACCESS_TYPES.map(({ type }) => [type, mine.find((r) => r.type === type && saeaSameScreen(r.screenId, screen.id)) ?? null]),
      ) as RulesByType;
      const level = levelOf(rules);
      const byDefault = SAEA_ACCESS_TYPES.every(({ type }) => !rules[type]);
      const row: Row = {
        screen,
        rules,
        level,
        shown: byDefault ? nivelPadrao(screen) : level,
        byDefault,
        feedback: feedbacks.get(feedbackKey(key, screen.id)) ?? null,
        saving: saving.has(screenKey(screen.id)),
        scope: level === 'view' || level === 'edit' ? scopeLabel(rules.view) : '',
      };
      const name = screen.group || DEFAULT_GROUP;
      groups.set(name, [...(groups.get(name) ?? []), row]);
    }
    return [...groups].map(([name, rows]) => ({ name, rows }));
  });

  protected readonly skeletonRows = computed(() => Array.from({ length: Math.min(this.screens().length, 5) || 3 }));

  /** "8 de 10 telas": as que ele abre (Ver ou Editar, gravado ou padrão) de todas as do app. */
  protected readonly resumoDasTelas = computed(() => {
    const rows = this.groups().flatMap((g) => g.rows);
    const abre = rows.filter((r) => r.shown === 'view' || r.shown === 'edit').length;
    return `${abre} de ${rows.length} ${rows.length === 1 ? 'tela' : 'telas'}`;
  });

  /** As unidades e séries gravadas do usuário escolhido (`SEM_RESTRICAO` = vê tudo; perfil não tem). */
  protected readonly unidadesGravadas = computed<readonly FilialEscopo[]>(() => {
    const subject = this.selected();
    if (subject?.kind !== 'user') return SEM_RESTRICAO;
    const cod = subject.codUsuario.trim().toLowerCase();
    return this.colaboradoresEscopo().find((c) => c.codUsuario.trim().toLowerCase() === cod)?.filiais ?? SEM_RESTRICAO;
  });

  protected readonly usuarioDoPainel = computed<UsuarioDoPainel | null>(() => {
    const subject = this.selected();
    return subject?.kind === 'user' ? { codUsuario: subject.codUsuario, nome: subject.nome } : null;
  });

  protected readonly unidadeOptions = computed<SaeaSelectOption[]>(() =>
    this.opcoesEscopo().unidades.map((u) => ({ value: String(u.codFilial), label: u.nome })),
  );

  protected readonly unidadeValor = computed(() => {
    const cod = this.unidade();
    return cod === null ? null : String(cod);
  });

  protected readonly unidadePlaceholder = computed(() => {
    switch (this.escopoEstado()) {
      case 'ready':
        return 'Todas · quem já tem regra';
      case 'error':
        return 'Unidades indisponíveis';
      default:
        return 'Carregando as unidades…';
    }
  });

  /** Os usuários da unidade escolhida (com o cargo); sem unidade, quem já tem regra e os achados pela busca. */
  private readonly usuariosDaUnidade = computed<UsuarioDaFilial[] | null>(() => {
    const cod = this.unidade();
    return cod === null ? null : (this.usuariosPorUnidade().get(cod) ?? []);
  });

  protected readonly usuarioOptions = computed<SaeaSelectOption[]>(() => {
    const daUnidade = this.usuariosDaUnidade();
    if (!daUnidade) return this.userOptions();
    return daUnidade.map((u) => ({
      value: saeaSubjectKey({ kind: 'user', codUsuario: u.codUsuario, nome: u.nome }),
      label: u.funcao ? `${u.nome} · ${u.funcao}` : u.nome,
    }));
  });

  protected readonly usuarioPlaceholder = computed(() => {
    if (this.lendoUsuarios()) return 'Carregando os usuários…';
    if (this.erroUsuarios()) return 'Não foi possível ler';
    const daUnidade = this.usuariosDaUnidade();
    if (daUnidade && daUnidade.length === 0) return 'Ninguém desta unidade no RM';
    return 'Escolha o usuário';
  });

  constructor() {
    this.load();
    this.destroyRef.onDestroy(() => this.feedbackTimers.forEach(clearTimeout));
  }

  /**
   * Lê o acesso de quem está logado; com Ver, as regras e os perfis (ou, com o select de sistema, os
   * sistemas; os perfis vêm depois, do sistema escolhido).
   */
  load(): void {
    this.state.set('loading');
    this.store
      .access()
      .pipe(
        switchMap((access) => {
          this.access.set(access);
          if (!access.canView) return of(null);
          if (!this.withProfiles) {
            return forkJoin({ rules: this.store.rules(), profiles: of<SaeaProfileSubject[]>([]), systems: of<SaeaSystemOption[]>([]) });
          }
          // Lê os sistemas; se o backend não os tem, lê todos os perfis de uma vez (como antes do select).
          const systems = this.store.systems ? this.store.systems().pipe(catchError(() => of(null))) : of(null);
          return systems.pipe(
            switchMap((list) => {
              this.bySystemSignal.set(!!list);
              const profiles = list ? of<SaeaProfileSubject[]>([]) : this.store.profiles();
              return forkJoin({ rules: this.store.rules(), profiles, systems: of(list ?? []) });
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (data) => {
          if (!data) {
            this.state.set('denied');
            return;
          }
          this.rules.set(data.rules);
          this.systems.set(data.systems);
          if (this.bySystem) this.openSystem(this.initialSystem(data.systems, data.rules));
          else this.profiles.set(data.profiles);
          this.state.set('ready');
          if (!this.selected()) this.selectedKey.set(this.subjectOptions()[0]?.value ?? null);
          this.syncScreens();
          // As unidades e séries vêm à parte: as telas não esperam por elas (nem caem se elas falharem).
          this.carregarEscopo();
        },
        error: () => this.state.set('error'),
      });
  }

  /** O sistema que já estava escolhido; senão, o do primeiro perfil com regra; senão, nenhum. */
  private initialSystem(systems: SaeaSystemOption[], rules: SaeaPermissionRule[]): string | null {
    const has = (code: string | null | undefined) =>
      systems.find((s) => !!code && s.codSistema.trim().toLowerCase() === code.trim().toLowerCase())?.codSistema ?? null;
    const current = has(this.systemCode());
    if (current) return current;
    const withRule = rules.find((r) => r.subject.kind === 'profile' && has(r.subject.codSistema));
    return withRule?.subject.kind === 'profile' ? has(withRule.subject.codSistema) : null;
  }

  protected selectSystem(code: string | null): void {
    if (code === this.systemCode()) return;
    // O perfil escolhido é de outro sistema: sai da escolha (usuário continua escolhido).
    if (this.selected()?.kind === 'profile') this.selectedKey.set(null);
    this.saveError.set(null);
    this.openSystem(code);
  }

  /** Escolhe o sistema e lê os perfis dele (GPERFIL); trocar de novo antes de chegar ignora a resposta velha. */
  private openSystem(code: string | null): void {
    this.systemCode.set(code);
    this.profiles.set([]);
    if (!code) {
      this.profilesLoading.set(false);
      return;
    }
    this.profilesLoading.set(true);
    this.store
      .profiles(code)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (profiles) => {
          if (this.systemCode() !== code) return;
          this.profiles.set(profiles);
          this.profilesLoading.set(false);
        },
        error: () => {
          if (this.systemCode() !== code) return;
          this.profilesLoading.set(false);
          this.saveError.set('Não foi possível ler os perfis desse sistema. Escolha o sistema de novo para tentar outra vez.');
        },
      });
  }

  /** O que vem depois do nome na faixa de quem: o sistema do perfil, ou o login do usuário. */
  protected subjectExtra(subject: SaeaPermissionSubject): string {
    if (subject.kind === 'user') return subject.codUsuario;
    const code = subject.codSistema.trim().toLowerCase();
    return this.systems().find((s) => s.codSistema.trim().toLowerCase() === code)?.nome ?? `Sistema ${subject.codSistema}`;
  }

  /**
   * As telas do grupo por nível gravado (Editar, Ver, Ocultar), as que estão no padrão (sem regra) e as
   * com regras que não formam um nível; só o que tem alguma.
   */
  protected groupSummary(group: Group): { key: string; label: string; count: number }[] {
    const order: { key: string; label: string }[] = [
      { key: 'edit', label: 'Editar' },
      { key: 'view', label: 'Ver' },
      { key: 'hide', label: 'Ocultar' },
      { key: 'edit-padrao', label: 'Editar (padrão)' },
      { key: 'hide-padrao', label: 'Ocultar (padrão)' },
      { key: 'none', label: 'outras regras' },
    ];
    const keyOf = (r: Row) => (r.byDefault ? `${r.shown}-padrao` : (r.level ?? 'none'));
    return order
      .map((o) => ({ ...o, count: group.rows.filter((r) => keyOf(r) === o.key).length }))
      .filter((o) => o.count > 0);
  }

  /** A dica do botão marcado: o padrão diz que não há regra; o gravado, que clicar de novo volta ao padrão. */
  protected levelTitle(row: Row, level: Level): string | null {
    if (row.shown !== level) return null;
    const canEdit = this.access().canEdit;
    if (row.byDefault) return canEdit ? 'Padrão: sem regra gravada. Clique para gravar a regra.' : 'Padrão: sem regra gravada.';
    return canEdit ? 'Clique de novo para tirar a regra e voltar ao padrão' : null;
  }

  protected subjectLabel(subject: SaeaPermissionSubject): string {
    return subject.kind === 'user' ? `${subject.nome} (${subject.codUsuario})` : `Perfil ${subject.nome}`;
  }

  /**
   * Escolhe um perfil ou um usuário: um de cada vez, então o outro select fica vazio. Voltar um
   * select para o vazio só tira a escolha se ela era dele. Com unidades e séries não salvas de quem está
   * aberto, pergunta antes; se a pessoa continua editando, os selects voltam a ele.
   */
  protected async selectSubject(key: string | null, kind?: SaeaPermissionSubject['kind']): Promise<void> {
    if (!key && kind && this.selected()?.kind !== kind) return;
    const painel = this.painelUnidades();
    if (key !== this.selectedKey() && painel && (painel.mudou() || painel.gravando()) && !(await painel.podeSair())) {
      this.chaveDoSeletor.update((n) => n + 1);
      return;
    }
    if (key) this.lembrarUsuarioDaUnidade(key);
    this.selectedKey.set(key);
    this.saveError.set(null);
  }

  /** O usuário escolhido na lista da unidade entra na lista de quem dá para escolher (como os achados pela busca). */
  private lembrarUsuarioDaUnidade(key: string): void {
    if (this.subjects().some((s) => saeaSubjectKey(s.subject) === key)) return;
    const usuario = this.usuariosDaUnidade()?.find((u) => saeaSubjectKey({ kind: 'user', codUsuario: u.codUsuario, nome: u.nome }) === key);
    if (usuario) this.foundUsers.update((list) => [...list, { kind: 'user', codUsuario: usuario.codUsuario, nome: usuario.nome }]);
  }

  protected escolherAba(valor: string | undefined): void {
    if (valor === 'telas' || valor === 'unidades') this.aba.set(valor);
  }

  // ── Unidades e séries ───────────────────────────────────────────────────

  /** Lê as unidades e séries para marcar e quem tem a restrição (só quem vê Permissões chega aqui). */
  protected carregarEscopo(): void {
    this.escopoEstado.set('loading');
    this.escopoErro.set(null);
    forkJoin({ colaboradores: this.escopo.colaboradores(), opcoes: this.escopo.opcoes() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ colaboradores, opcoes }) => {
          this.colaboradoresEscopo.set(colaboradores);
          this.opcoesEscopo.set(opcoes);
          this.escopoEstado.set('ready');
        },
        error: (e: unknown) => {
          this.escopoErro.set(mensagemDoErro(e, 'Não foi possível ler as unidades e séries no RM. Tente de novo.'));
          this.escopoEstado.set('error');
        },
      });
  }

  /** Gravou: o que o RM devolveu passa a ser o gravado (null = sem restrição, sai da lista). */
  protected aoSalvarUnidades({ codUsuario, colaborador }: UnidadesSalvas): void {
    const cod = codUsuario.trim().toLowerCase();
    const outros = this.colaboradoresEscopo().filter((c) => c.codUsuario.trim().toLowerCase() !== cod);
    this.colaboradoresEscopo.set(colaborador ? [...outros, colaborador] : outros);
  }

  /** A gravação falhou no meio: relê quem tem a restrição, para a aba mostrar o que vale. */
  protected recarregarColaboradores(): void {
    this.escopo
      .colaboradores()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (colaboradores) => this.colaboradoresEscopo.set(colaboradores),
        error: () => undefined, // fica como estava: o erro já foi mostrado
      });
  }

  /**
   * Escolhe a unidade do cartão Usuário e lê os usuários dela (uma vez por unidade). Trocar de unidade antes
   * de a resposta chegar ignora a resposta velha.
   */
  protected escolherUnidade(valor: string | null): void {
    const cod = valor ? Number(valor) : null;
    this.unidade.set(cod);
    this.erroUsuarios.set(null);
    if (cod === null || this.usuariosPorUnidade().has(cod)) {
      this.lendoUsuarios.set(false);
      return;
    }
    this.lendoUsuarios.set(true);
    this.escopo
      .usuariosDaFilial(cod)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (usuarios) => {
          this.usuariosPorUnidade.update((mapa) => new Map(mapa).set(cod, usuarios));
          if (this.unidade() === cod) this.lendoUsuarios.set(false);
        },
        error: (e: unknown) => {
          if (this.unidade() !== cod) return;
          this.lendoUsuarios.set(false);
          this.erroUsuarios.set(mensagemDoErro(e, 'Não foi possível ler os usuários da unidade. Busque pelo login ou CPF.'));
        },
      });
  }

  protected findUser(): void {
    const login = this.userQuery().trim();
    if (!login || this.searching()) return;
    this.searching.set(true);
    this.userError.set(null);
    this.store
      .findUser(login)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (user) => {
          this.searching.set(false);
          if (!user) {
            this.userError.set(`Nenhum usuário "${login}" no RM.`);
            return;
          }
          const key = saeaSubjectKey(user);
          if (!this.subjects().some((s) => saeaSubjectKey(s.subject) === key)) this.foundUsers.update((list) => [...list, user]);
          // Achado pela busca: o select Usuário volta para "quem já tem regra", onde ele agora está.
          this.escolherUnidade(null);
          void this.selectSubject(key);
          this.userQuery.set('');
        },
        error: () => {
          this.searching.set(false);
          this.userError.set('Não foi possível buscar agora. Tente de novo.');
        },
      });
  }

  // ── Níveis ──────────────────────────────────────────────────────────────

  /**
   * Marca o nível da tela; clicar no que já está marcado tira as regras dela. No fim, a linha mostra o
   * retorno (destaque + "Salvo", "Voltou ao padrão" ou "Não salvou").
   */
  protected choose(row: Row, level: Level): void {
    if (!this.access().canEdit || row.saving) return;
    const subject = this.selected();
    const target = row.level === level ? null : level;
    const changes = changesFor(row.rules, target);
    this.apply(row.screen, changes, {
      done: () => {
        if (subject && changes.length > 0) this.showFeedback(subject, row.screen, target);
        this.rulesChange.emit();
      },
      error: (message) => {
        this.saveError.set(message ?? `Não foi possível mudar o acesso a "${row.screen.label}". Tente de novo em instantes.`);
        if (subject) this.showFeedback(subject, row.screen, 'error');
        this.rulesChange.emit();
      },
    });
  }

  /**
   * "Todas:" do grupo: o mesmo nível em todas as telas dele, com um spinner só até a última gravar. Cada
   * tela que mudou mostra o retorno na linha, e um toast resume o grupo.
   */
  protected setGroup(group: Group, level: Level): void {
    if (!this.access().canEdit || this.groupSaving(group)) return;
    const rows = group.rows;
    let pending = rows.length;
    if (!pending) return;
    const subject = this.selected();
    let saved = 0;
    let failed = 0;
    this.setGroupBusy(group.name, true);
    const finish = () => {
      if (--pending > 0) return;
      this.setGroupBusy(group.name, false);
      if (subject) this.groupToast(group, level, subject, saved, failed);
      this.rulesChange.emit();
    };
    for (const row of rows) {
      const changes = changesFor(row.rules, level);
      this.apply(row.screen, changes, {
        done: () => {
          if (subject && changes.length > 0) {
            saved++;
            this.showFeedback(subject, row.screen, level);
          }
          finish();
        },
        error: (message) => {
          failed++;
          this.saveError.set(message ?? `Não foi possível mudar o acesso a "${row.screen.label}". Tente de novo em instantes.`);
          if (subject) this.showFeedback(subject, row.screen, 'error');
          finish();
        },
      });
    }
  }

  /**
   * O retorno de uma gravação na linha da tela: `result` é o nível gravado, null (tirou a regra, voltou ao
   * padrão) ou 'error'. Também vai para o leitor de tela. Some sozinho; o erro fica mais tempo.
   */
  private showFeedback(subject: SaeaPermissionSubject, screen: SaeaScreen, result: Level | null | 'error'): void {
    const key = feedbackKey(saeaSubjectKey(subject), screen.id);
    const seq = ++this.feedbackSeq;
    const padrao = nivelPadrao(screen);
    const feedback: Feedback =
      result === 'error'
        ? { ok: false, text: 'Não salvou', tone: 'error', seq }
        : result === null
          ? { ok: true, text: 'Voltou ao padrão', tone: padrao, seq }
          : { ok: true, text: 'Salvo', tone: result, seq };
    this.feedbacks.update((map) => new Map(map).set(key, feedback));
    this.announcement.set(
      result === 'error'
        ? `${screen.label}: não foi possível salvar.`
        : result === null
          ? `${screen.label}: regra tirada, voltou ao padrão (${levelLabel(padrao)}).`
          : `${screen.label}: ${levelLabel(result)} salvo.`,
    );
    const timer = setTimeout(
      () => {
        this.feedbackTimers.delete(timer);
        this.feedbacks.update((map) => {
          if (map.get(key)?.seq !== seq) return map;
          const next = new Map(map);
          next.delete(key);
          return next;
        });
      },
      feedback.ok ? TEMPO_DO_RETORNO_MS : TEMPO_DO_RETORNO_ERRO_MS,
    );
    this.feedbackTimers.add(timer);
  }

  /** O resumo do "Todas:" num toast (e para o leitor de tela): quantas telas gravaram e quantas não. */
  private groupToast(group: Group, level: Level, subject: SaeaPermissionSubject, saved: number, failed: number): void {
    const label = levelLabel(level);
    const telas = (n: number) => `${n} ${n === 1 ? 'tela' : 'telas'}`;
    if (failed > 0 && saved === 0) {
      this.toast.danger('Não foi possível salvar', `${group.name}: ${telas(failed)} não salvaram. Tente de novo.`);
      this.announcement.set(`${group.name}: ${telas(failed)} não salvaram.`);
    } else if (failed > 0) {
      this.toast.warning('Algumas telas não salvaram', `${group.name}: ${telas(saved)} em ${label}; ${telas(failed)} não. Tente de novo.`);
      this.announcement.set(`${group.name}: ${telas(saved)} em ${label}; ${telas(failed)} não salvaram.`);
    } else if (saved > 0) {
      this.toast.success('Permissões salvas', `${group.name}: ${telas(saved)} em ${label} para ${subject.nome}.`);
      this.announcement.set(`${group.name}: ${telas(saved)} em ${label}, salvo.`);
    } else {
      this.toast.info('Nada mudou', `As telas de ${group.name} já estavam em ${label}.`);
      this.announcement.set(`${group.name}: nada mudou, as telas já estavam em ${label}.`);
    }
  }

  /** O retorno da linha numa lista de 0 ou 1 item: com `track seq`, cada gravação recria o elemento. */
  protected feedbackOf(row: Row): Feedback[] {
    return row.feedback && !row.saving ? [row.feedback] : [];
  }

  protected groupSaving(group: Group): boolean {
    return this.groupBusy(group) || group.rows.some((row) => row.saving);
  }

  protected groupBusy(group: Group): boolean {
    return this.busyGroups().has(group.name);
  }

  private setGroupBusy(name: string, on: boolean): void {
    this.busyGroups.update((set) => {
      const next = new Set(set);
      if (on) next.add(name);
      else next.delete(name);
      return next;
    });
  }

  // ── Restrições ──────────────────────────────────────────────────────────

  /** As restrições da tela são as do Ver; ao salvar, valem para todos os tipos permitidos dela. */
  protected openScope(row: Row): void {
    const view = row.rules.view;
    if (!view?.allowed) return;
    const cursos = new Map<string, 'all' | ReadonlySet<string>>();
    for (const c of view.cursos) {
      const current = cursos.get(c.codCurso);
      if (!c.codHabilitacao || current === 'all') cursos.set(c.codCurso, 'all');
      else cursos.set(c.codCurso, new Set([...(current ?? []), c.codHabilitacao]));
    }
    this.scopeError.set(null);
    this.scope.set({ screen: row.screen, filiais: new Set(view.filiais), cursos });
    if (this.optionsState() === 'idle' || this.optionsState() === 'error') this.loadOptions();
  }

  protected loadOptions(): void {
    this.optionsState.set('loading');
    this.store
      .restrictionOptions()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (options) => {
          this.options.set(options);
          this.optionsState.set('ready');
        },
        error: () => this.optionsState.set('error'),
      });
  }

  protected closeScope(): void {
    if (this.scopeSaving()) return;
    this.scope.set(null);
  }

  /** O X, o Esc e o clique fora fecham o diálogo pelo `open` dele. */
  protected onScopeOpenChange(open: boolean): void {
    if (!open) this.closeScope();
  }

  protected courseState(edit: ScopeEdit, course: SaeaCourseOption): 'none' | 'some' | 'all' {
    const value = edit.cursos.get(course.codCurso);
    if (!value) return 'none';
    if (value === 'all') return 'all';
    return value.size === 0 ? 'none' : 'some';
  }

  protected serieChecked(edit: ScopeEdit, course: SaeaCourseOption, codHabilitacao: string): boolean {
    const value = edit.cursos.get(course.codCurso);
    return value === 'all' || !!value?.has(codHabilitacao);
  }

  protected toggleBranch(codFilial: number, checked: boolean): void {
    this.updateScope((edit) => {
      const filiais = new Set(edit.filiais);
      if (checked) filiais.add(codFilial);
      else filiais.delete(codFilial);
      return { ...edit, filiais };
    });
  }

  protected toggleCourse(course: SaeaCourseOption, checked: boolean): void {
    this.updateScope((edit) => {
      const cursos = new Map(edit.cursos);
      if (checked) cursos.set(course.codCurso, 'all');
      else cursos.delete(course.codCurso);
      return { ...edit, cursos };
    });
  }

  /** Desmarcar uma série de um curso inteiro deixa as outras; marcar todas volta a ser o curso inteiro. */
  protected toggleSerie(course: SaeaCourseOption, codHabilitacao: string, checked: boolean): void {
    this.updateScope((edit) => {
      const cursos = new Map(edit.cursos);
      const current = cursos.get(course.codCurso);
      const series = new Set(current === 'all' ? course.series.map((s) => s.codHabilitacao) : (current ?? []));
      if (checked) series.add(codHabilitacao);
      else series.delete(codHabilitacao);
      if (series.size === 0) cursos.delete(course.codCurso);
      else if (course.series.length && course.series.every((s) => series.has(s.codHabilitacao))) cursos.set(course.codCurso, 'all');
      else cursos.set(course.codCurso, series);
      return { ...edit, cursos };
    });
  }

  protected saveScope(): void {
    const edit = this.scope();
    const subject = this.selected();
    if (!edit || !subject || this.scopeSaving()) return;
    const change: SaeaRuleChange = {
      allowed: true,
      filiais: [...edit.filiais].sort((a, b) => a - b),
      cursos: [...edit.cursos].flatMap<SaeaCourseScope>(([codCurso, value]) =>
        value === 'all' ? [{ codCurso, codHabilitacao: null }] : [...value].map((codHabilitacao) => ({ codCurso, codHabilitacao })),
      ),
    };
    const changes: Change[] = SAEA_ACCESS_TYPES.flatMap(({ type }) => {
      const rule = this.ruleOf(subject, edit.screen.id, type);
      return rule?.allowed && !sameRule(rule, change) ? [{ type, change }] : [];
    });
    this.scopeSaving.set(true);
    this.scopeError.set(null);
    this.apply(edit.screen, changes, {
      done: () => {
        this.scopeSaving.set(false);
        this.scope.set(null);
        this.rulesChange.emit();
      },
      error: (message) => {
        this.scopeSaving.set(false);
        this.scopeError.set(message ?? 'Não foi possível salvar. Tente de novo em instantes.');
        this.rulesChange.emit();
      },
    });
  }

  private updateScope(change: (edit: ScopeEdit) => ScopeEdit): void {
    this.scope.update((edit) => (edit ? change(edit) : edit));
  }

  // ── Gravação ────────────────────────────────────────────────────────────

  /**
   * Muda na hora e grava cada tipo (em paralelo); o que o store devolve é o que fica. O tipo que falhar
   * volta como estava, e a primeira mensagem do backend vai para `handlers.error`.
   */
  private apply(
    screen: SaeaScreen,
    changes: readonly Change[],
    handlers: { done?: () => void; error: (message: string | null) => void },
  ): void {
    const subject = this.selected();
    if (!subject) return;
    if (changes.length === 0) {
      handlers.done?.();
      return;
    }
    const key = screenKey(screen.id);
    let failed = false;
    let message: string | null = null;
    this.saveError.set(null);
    this.setSaving(key, true);
    const saves = changes.map(({ type, change }) => {
      const before = this.ruleOf(subject, screen.id, type);
      this.setRule(subject, screen.id, type, change ? { subject, screenId: screen.id, type, ...change } : null);
      return this.store.save(subject, screen.id, type, change).pipe(
        tap((saved) => this.setRule(subject, screen.id, type, saved)),
        catchError((e: unknown) => {
          this.setRule(subject, screen.id, type, before);
          if (!failed) message = serverMessage(e);
          failed = true;
          return EMPTY;
        }),
        defaultIfEmpty(null),
      );
    });
    forkJoin(saves)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        complete: () => {
          this.setSaving(key, false);
          if (failed) handlers.error(message);
          else handlers.done?.();
        },
      });
  }

  private ruleOf(subject: SaeaPermissionSubject, screenId: string, type: SaeaAccessType): SaeaPermissionRule | null {
    const key = saeaSubjectKey(subject);
    return (
      this.rules().find((r) => saeaSubjectKey(r.subject) === key && r.type === type && saeaSameScreen(r.screenId, screenId)) ??
      null
    );
  }

  private setRule(subject: SaeaPermissionSubject, screenId: string, type: SaeaAccessType, rule: SaeaPermissionRule | null): void {
    const key = saeaSubjectKey(subject);
    this.rules.update((rules) => {
      const others = rules.filter((r) => !(saeaSubjectKey(r.subject) === key && r.type === type && saeaSameScreen(r.screenId, screenId)));
      return rule ? [...others, rule] : others;
    });
  }

  private setSaving(key: string, on: boolean): void {
    this.saving.update((set) => {
      const next = new Set(set);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  /** Quem pode alterar põe no backend as telas novas do app, uma vez por abertura da tela. */
  private syncScreens(): void {
    const sync = this.store.syncScreens;
    if (this.synced || !this.access().canEdit || !sync) return;
    this.synced = true;
    sync
      .call(this.store, this.screens())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (result.notInApp.length)
            this.syncNotice.set(
              `Há telas guardadas que este app não tem mais: ${result.notInApp.join(', ')}. As regras delas continuam guardadas.`,
            );
        },
        error: () =>
          this.syncNotice.set('Não foi possível atualizar a lista de telas agora. Regras de telas novas podem não ser gravadas.'),
      });
  }
}

/** `/Painel/` e `painel` são a mesma tela. */
function screenKey(screenId: string): string {
  return screenId.trim().replace(/^\/+|\/+$/g, '').toLowerCase();
}

/** O nível que as regras formam: Ver negado = Ocultar; Ver + Alterar permitidos = Editar; só Ver = Ver. */
/** A chave do retorno de uma gravação: o mesmo sujeito e a mesma tela (trocar de usuário não mostra o do outro). */
function feedbackKey(subjectKey: string, screenId: string): string {
  return `${subjectKey}|${screenKey(screenId)}`;
}

function levelLabel(level: Level): string {
  return LEVELS.find((l) => l.level === level)!.label;
}

function levelOf(rules: RulesByType): Level | null {
  if (!rules.view) return null;
  if (!rules.view.allowed) return 'hide';
  return rules.update?.allowed ? 'edit' : 'view';
}

/** O que cada nível grava: Ocultar nega os quatro tipos, Ver permite só o Ver, Editar permite os quatro. */
function allowedIn(level: Level, type: SaeaAccessType): boolean {
  return level === 'edit' || (level === 'view' && type === 'view');
}

/**
 * As gravações para a tela ficar no nível (null = sem regra), só dos tipos que mudam. O que passa a
 * permitir herda as restrições do Ver, se ele já permitia; negar não tem restrição.
 */
function changesFor(rules: RulesByType, level: Level | null): Change[] {
  const view = rules.view;
  const scope: SaeaRuleScope = view?.allowed ? { filiais: view.filiais, cursos: view.cursos } : { filiais: [], cursos: [] };
  const changes: Change[] = [];
  for (const { type } of SAEA_ACCESS_TYPES) {
    const current = rules[type];
    if (level === null) {
      if (current) changes.push({ type, change: null });
      continue;
    }
    const change: SaeaRuleChange = allowedIn(level, type)
      ? { allowed: true, filiais: [...scope.filiais], cursos: [...scope.cursos] }
      : { allowed: false, filiais: [], cursos: [] };
    if (!current || !sameRule(current, change)) changes.push({ type, change });
  }
  return changes;
}

function sameRule(rule: SaeaRuleChange, change: SaeaRuleChange): boolean {
  return (
    rule.allowed === change.allowed &&
    sameItems(rule.filiais.map(String), change.filiais.map(String)) &&
    sameItems(rule.cursos.map(courseKey), change.cursos.map(courseKey))
  );
}

function courseKey(course: SaeaCourseScope): string {
  return `${course.codCurso}|${course.codHabilitacao ?? ''}`;
}

function sameItems(a: readonly string[], b: readonly string[]): boolean {
  const set = new Set(a);
  return a.length === b.length && b.every((item) => set.has(item));
}

/** Onde a regra vale, quando é só em algumas filiais ou cursos; vazio quando vale em tudo. */
function scopeLabel(rule: SaeaPermissionRule | null): string {
  if (!rule?.allowed) return '';
  const parts: string[] = [];
  if (rule.filiais.length === 1) parts.push(`Filial ${rule.filiais[0]}`);
  else if (rule.filiais.length > 1) parts.push(`${rule.filiais.length} filiais`);
  const cursos = new Set(rule.cursos.map((c) => c.codCurso)).size;
  if (cursos) parts.push(`${cursos} ${cursos === 1 ? 'curso' : 'cursos'}`);
  return parts.join(' · ');
}

/** A mensagem que o backend mandou ({ message }), quando há uma. */
function serverMessage(error: unknown): string | null {
  if (error instanceof HttpErrorResponse) {
    const message = (error.error as { message?: unknown } | null)?.message;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return null;
}
