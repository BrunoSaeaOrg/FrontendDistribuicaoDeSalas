// Cópia do sino de novidades da lib (saea-news-bell, ainda não publicada). Ao subir a lib, importar de
// @sistemas-saea/saea-design-system e apagar esta pasta.
import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Directive,
  ElementRef,
  TemplateRef,
  computed,
  contentChild,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { SaeaButtonComponent } from '@sistemas-saea/saea-design-system';
import { SaeaNewsItem, SaeaNewsService } from './news.service';

/**
 * Ações a mais num item do sino (ex.: "Conectar minha agenda"), ao lado do "Mostrar onde fica".
 *
 * ```html
 * <saea-news-bell>
 *   <ng-template saeaNewsActions let-item>
 *     @if (item.id === 'agenda-outlook') { <button saea-button size="sm">Conectar</button> }
 *   </ng-template>
 * </saea-news-bell>
 * ```
 */
let proximoId = 0;

@Directive({ selector: 'ng-template[saeaNewsActions]', standalone: true })
export class SaeaNewsActionsDirective {
  readonly template = inject<TemplateRef<{ $implicit: SaeaNewsItem }>>(TemplateRef);
}

/**
 * Sino de novidades do cabeçalho. Com novidade que a pessoa ainda não viu, o sino balança e mostra
 * o contador; abrir o painel zera o contador. Cada item explica a novidade e onde ela fica, e com
 * `target` ganha o botão "Mostrar onde fica" (o sino fecha e emite `showWhere`).
 *
 * A lista vem do `provideSaeaNews({ app, user, items })`. Vai nas ações do cabeçalho; o
 * `saea-auth-header` já põe o sino sozinho quando o `provideSaeaNews` está ligado.
 *
 * ```html
 * <saea-header [userName]="usuario.nome" subtitle="Gestão de Salas">
 *   <saea-theme-toggle saeaHeaderActions />
 *   <saea-news-bell saeaHeaderActions (showWhere)="mostrar($event)" />
 *   <saea-avatar saeaHeaderUser [name]="usuario.nome" />
 * </saea-header>
 * ```
 */
@Component({
  selector: 'saea-news-bell',
  standalone: true,
  imports: [NgTemplateOutlet, SaeaButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'saea-news-bell',
    '[class.saea-news-bell--ghost]': "resolvedAppearance() === 'ghost'",
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'close()',
  },
  template: `
    <button
      type="button"
      class="saea-news-bell__button"
      [class.saea-news-bell__button--ringing]="news.unseen() > 0"
      aria-haspopup="dialog"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="panelId"
      [attr.aria-label]="label()"
      [attr.title]="news.unseen() ? 'Você tem novidades' : 'Novidades'"
      (click)="toggle()"
    >
      <span class="material-icons" aria-hidden="true">{{
        news.unseen() ? 'notifications_active' : 'notifications_none'
      }}</span>
      @if (news.unseen(); as count) {
        <span class="saea-news-bell__count" aria-hidden="true">{{ count }}</span>
      }
    </button>

    @if (open()) {
      <section
        class="saea-news-bell__panel"
        [class.saea-news-bell__panel--start]="align() === 'start'"
        [id]="panelId"
        role="dialog"
        [attr.aria-labelledby]="panelId + '-title'"
      >
        <h2 class="saea-news-bell__title" [id]="panelId + '-title'">Novidades</h2>
        @for (item of news.list(); track item.id) {
          <article class="saea-news-bell__item">
            <span class="saea-news-bell__icon" aria-hidden="true">
              <span class="material-icons">{{ item.icon }}</span>
            </span>
            <div class="saea-news-bell__body">
              <div class="saea-news-bell__head">
                @if (newOnOpen().has(item.id)) {
                  <span class="saea-news-bell__new">Novo</span>
                }
                <strong class="saea-news-bell__item-title">{{ item.title }}</strong>
              </div>
              <p class="saea-news-bell__text">{{ item.text }}</p>
              @if (item.where) {
                <p class="saea-news-bell__where">
                  <span class="material-icons" aria-hidden="true">place</span>
                  <span><strong>Onde fica:</strong> {{ item.where }}</span>
                </p>
              }
              @if (item.target || actions()) {
                <div class="saea-news-bell__actions">
                  @if (actions(); as extra) {
                    <ng-container *ngTemplateOutlet="extra.template; context: { $implicit: item }" />
                  }
                  @if (item.target) {
                    <button
                      saea-button
                      size="sm"
                      variant="secondary"
                      icon="near_me"
                      (click)="showWhereOf(item, $event)"
                    >
                      Mostrar onde fica
                    </button>
                  }
                </div>
              }
            </div>
          </article>
        } @empty {
          <p class="saea-news-bell__empty">Nenhuma novidade por enquanto. Quando chegar algo novo, o sino avisa.</p>
        }
      </section>
    }
  `,
  styles: `
    :host {
      /* Contador: laranja escuro com número branco; no escuro, âmbar com número escuro. */
      --saea-news: #c2410c;
      --saea-news-text: #fff;
      --saea-news-wave: var(--saea-warning, #ee6211);
      --saea-news-ink: #a8430a;
      /* Anel do contador na cor de fundo do cabeçalho, para separar do sino. */
      --saea-news-ring: var(--saea-chrome);
      position: relative;
      display: inline-flex;
    }
    :host-context([data-theme='dark']) {
      --saea-news: #f4b344;
      --saea-news-text: #1b1f24;
      --saea-news-wave: #f4b344;
      --saea-news-ink: #f4b344;
    }
    :host(.saea-news-bell--ghost) {
      --saea-news-ring: var(--saea-surface);
    }
    .saea-news-bell__button {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 40px;
      height: 40px;
      padding: 0;
      border: none;
      border-radius: 50%;
      background: transparent;
      color: #fff;
      cursor: pointer;
      transition: background-color 0.15s ease;
    }
    .saea-news-bell__button:hover,
    .saea-news-bell__button[aria-expanded='true'] {
      background: rgba(255, 255, 255, 0.16);
    }
    .saea-news-bell__button:focus-visible {
      outline: 2px solid #fff;
      outline-offset: 2px;
    }
    :host(.saea-news-bell--ghost) .saea-news-bell__button {
      color: var(--saea-ink-soft);
    }
    :host(.saea-news-bell--ghost) .saea-news-bell__button:hover,
    :host(.saea-news-bell--ghost) .saea-news-bell__button[aria-expanded='true'] {
      background: var(--saea-chip-bg);
      color: var(--saea-ink);
    }
    :host(.saea-news-bell--ghost) .saea-news-bell__button:focus-visible {
      outline-color: var(--saea-primary-strong);
    }
    .saea-news-bell__button .material-icons {
      font-size: 24px;
    }
    /* Com novidade: o sino balança duas vezes ao aparecer, e o contador pulsa. */
    .saea-news-bell__button--ringing .material-icons {
      transform-origin: 50% 8%;
      animation: saea-news-ring 1.2s ease 2;
    }
    @keyframes saea-news-ring {
      0%,
      75%,
      100% {
        transform: rotate(0);
      }
      15% {
        transform: rotate(14deg);
      }
      30% {
        transform: rotate(-12deg);
      }
      45% {
        transform: rotate(8deg);
      }
      60% {
        transform: rotate(-4deg);
      }
    }
    .saea-news-bell__count {
      position: absolute;
      top: 2px;
      right: 1px;
      box-sizing: border-box;
      min-width: 18px;
      height: 18px;
      padding: 0 5px;
      border-radius: 9px;
      background: var(--saea-news);
      box-shadow: 0 0 0 2px var(--saea-news-ring);
      color: var(--saea-news-text);
      font-family: var(--font-body);
      font-size: 11px;
      font-weight: 700;
      line-height: 18px;
      text-align: center;
      pointer-events: none;
      animation: saea-news-wave 1.8s ease infinite;
    }
    @keyframes saea-news-wave {
      0% {
        box-shadow:
          0 0 0 2px var(--saea-news-ring),
          0 0 0 2px color-mix(in srgb, var(--saea-news-wave) 70%, transparent);
      }
      70%,
      100% {
        box-shadow:
          0 0 0 2px var(--saea-news-ring),
          0 0 0 10px color-mix(in srgb, var(--saea-news-wave) 0%, transparent);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .saea-news-bell__button--ringing .material-icons,
      .saea-news-bell__count {
        animation: none;
      }
    }

    /* Painel: o mesmo cartão do menu do avatar. */
    .saea-news-bell__panel {
      position: absolute;
      top: calc(100% + 8px);
      right: 0;
      z-index: 50;
      box-sizing: border-box;
      width: 360px;
      max-width: calc(100vw - 32px);
      max-height: min(70vh, 520px);
      overflow-y: auto;
      padding: 12px;
      border: 1px solid var(--saea-border);
      border-radius: 12px;
      background: var(--saea-surface);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18);
      color: var(--saea-ink);
      font-family: var(--font-body);
      text-align: left;
    }
    .saea-news-bell__panel--start {
      right: auto;
      left: 0;
    }
    /* Celular: o painel ocupa a largura da tela, logo abaixo do cabeçalho, para não sair pela borda. */
    @media (max-width: 600px) {
      .saea-news-bell__panel,
      .saea-news-bell__panel--start {
        position: fixed;
        top: 64px;
        right: 16px;
        left: 16px;
        width: auto;
        max-width: none;
      }
    }
    .saea-news-bell__title {
      margin: 0 0 4px;
      padding: 0 4px;
      color: var(--saea-ink-soft);
      font-size: 11px;
      font-weight: 600;
      line-height: 1.4;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .saea-news-bell__item {
      display: flex;
      gap: 12px;
      padding: 10px 4px;
    }
    .saea-news-bell__item + .saea-news-bell__item {
      border-top: 1px solid var(--saea-border);
    }
    .saea-news-bell__icon {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 36px;
      height: 36px;
      border-radius: 50%;
      background: color-mix(in srgb, var(--saea-primary-strong) 12%, transparent);
      color: var(--saea-primary-strong);
    }
    .saea-news-bell__icon .material-icons {
      font-size: 20px;
    }
    .saea-news-bell__body {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: 8px;
      min-width: 0;
    }
    .saea-news-bell__head {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 4px;
    }
    .saea-news-bell__new {
      padding: 2px 8px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--saea-news-wave) 14%, transparent);
      color: var(--saea-news-ink);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .saea-news-bell__item-title {
      font-size: 15px;
      line-height: 1.3;
    }
    .saea-news-bell__text,
    .saea-news-bell__empty {
      margin: 0;
      color: var(--saea-ink-soft);
      font-size: 13px;
      line-height: 1.45;
    }
    .saea-news-bell__empty {
      padding: 8px 4px 4px;
    }
    /* "Onde fica": um balão cinza, para a pessoa achar a novidade na tela. */
    .saea-news-bell__where {
      display: flex;
      align-items: flex-start;
      gap: 6px;
      margin: 0;
      padding: 8px 10px;
      border-radius: 10px;
      background: var(--saea-chip-bg);
      font-size: 13px;
      line-height: 1.4;
    }
    .saea-news-bell__where .material-icons {
      flex: none;
      font-size: 18px;
      color: var(--saea-primary-strong);
    }
    .saea-news-bell__actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
  `,
})
export class SaeaNewsBellComponent {
  /** `on-primary` (sobre o teal do Clássico) ou `ghost` (Barra lateral). */
  readonly appearance = input<'on-primary' | 'ghost'>('on-primary');
  /** Lado em que o painel se alinha com o sino. Padrão: `end` (abre para a esquerda). */
  readonly align = input<'start' | 'end'>('end');
  /** "Mostrar onde fica" de um item com `target`: o sino já fechou. */
  readonly showWhere = output<SaeaNewsItem>();

  protected readonly news = inject(SaeaNewsService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly actions = contentChild(SaeaNewsActionsDirective);
  protected readonly panelId = `saea-news-bell-${++proximoId}`;
  protected readonly open = signal(false);
  /** As que eram novas quando o painel abriu: ganham o selo "Novo". */
  protected readonly newOnOpen = signal<ReadonlySet<string>>(new Set());

  protected readonly resolvedAppearance = this.appearance;
  protected readonly label = computed(() => {
    const count = this.news.unseen();
    return count ? `Novidades: ${count} ${count === 1 ? 'nova' : 'novas'}` : 'Novidades';
  });

  toggle(): void {
    if (this.open()) {
      this.close();
      return;
    }
    this.newOnOpen.set(new Set(this.news.list().filter((n) => this.news.isNew(n.id)).map((n) => n.id)));
    this.open.set(true);
    this.news.markAllSeen();
  }

  close(): void {
    this.open.set(false);
  }

  protected showWhereOf(item: SaeaNewsItem, event: Event): void {
    event.stopPropagation();
    this.close();
    this.showWhere.emit(item);
  }

  protected onDocumentClick(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.close();
  }
}
