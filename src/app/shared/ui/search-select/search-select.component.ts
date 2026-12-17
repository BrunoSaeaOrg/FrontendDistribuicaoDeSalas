// Cópia do select com pesquisa da lib (saea-search-select, ainda não publicada). Ao subir a lib, importar de
// @sistemas-saea/saea-design-system e apagar esta pasta.
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  booleanAttribute,
  computed,
  effect,
  forwardRef,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { SaeaSelectOption } from '@sistemas-saea/saea-design-system';

let proximoId = 0;

/** Minúsculas e sem acento: "São José" e "sao jose" são iguais na pesquisa. */
export function saeaSearchNormalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/** A opção combina quando o rótulo tem todas as palavras digitadas, em qualquer ordem. */
export function saeaSearchMatches(label: string, query: string): boolean {
  const words = saeaSearchNormalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = saeaSearchNormalize(label);
  return words.every((word) => text.includes(word));
}

/**
 * Select com pesquisa: o mesmo campo do `saea-select` (label, ícone, ajuda, erro), mas dá para digitar e a
 * lista mostra só as opções parecidas com o que foi digitado (sem diferença de acento nem de maiúscula; com
 * várias palavras, todas precisam aparecer). Para listas longas: usuários, perfis, unidades.
 *
 * Teclado: digitar abre e filtra; setas andam pela lista; Enter escolhe; Esc fecha sem mudar. Funciona com
 * Reactive Forms, `ngModel` ou `[(value)]`, como o `saea-select`.
 *
 * ```html
 * <saea-search-select label="Usuário" icon="person" placeholder="Escolha o usuário"
 *   [options]="usuarios" [(value)]="usuario" />
 * ```
 */
@Component({
  selector: 'saea-search-select',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => SaeaSearchSelectComponent), multi: true }],
  host: {
    class: 'saea-search-select',
    '[class.saea-search-select--disabled]': 'isDisabled()',
    '[class.saea-search-select--open]': 'open()',
    // O `id` é repassado ao campo; tirar do host evita id duplicado na página.
    '[attr.id]': 'null',
    '(document:pointerdown)': 'onDocumentPointer($event)',
  },
  template: `
    @if (label()) {
      <label class="saea-search-select__label" [attr.for]="inputId()">
        {{ label() }}
        @if (required()) {
          <span class="saea-search-select__required" aria-hidden="true">*</span>
        }
      </label>
    }
    <div
      class="saea-search-select__control"
      [class.saea-search-select__control--error]="!!error()"
      [class.saea-search-select__control--icon]="!!icon()"
    >
      @if (icon()) {
        <span class="material-icons saea-search-select__icon" aria-hidden="true">{{ icon() }}</span>
      }
      <input
        #field
        class="saea-search-select__field"
        type="text"
        role="combobox"
        autocomplete="off"
        spellcheck="false"
        aria-autocomplete="list"
        [id]="inputId()"
        [attr.name]="name() || null"
        [attr.aria-label]="label() ? null : ariaLabel() || placeholder() || null"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="listId"
        [attr.aria-activedescendant]="activeId()"
        [attr.aria-invalid]="error() ? 'true' : null"
        [attr.aria-describedby]="error() || helper() ? messageId : null"
        [attr.aria-required]="required() ? 'true' : null"
        [placeholder]="fieldPlaceholder()"
        [value]="open() ? query() : selectedLabel()"
        [disabled]="isDisabled()"
        (focus)="onFocus()"
        (click)="openList()"
        (input)="onInput($event)"
        (keydown)="onKeydown($event)"
        (blur)="onBlur($event)"
      />
      <span class="material-icons saea-search-select__arrow" aria-hidden="true">{{
        open() ? 'expand_less' : 'expand_more'
      }}</span>
      <!-- Sempre no HTML (escondida quando fechada): o leitor de tela e os testes acham as opções. -->
      <ul
        class="saea-search-select__list"
        role="listbox"
        [id]="listId"
        [hidden]="!open()"
        [attr.aria-label]="label() || ariaLabel() || placeholder() || null"
      >
        @for (option of filtered(); track option.value; let i = $index) {
          <li
            class="saea-search-select__option"
            role="option"
            [id]="listId + '-' + i"
            [attr.data-value]="option.value"
            [attr.aria-selected]="option.value === value()"
            [attr.aria-disabled]="option.disabled ? 'true' : null"
            [class.saea-search-select__option--active]="i === active()"
            (mousedown)="$event.preventDefault()"
            (mousemove)="hover(i)"
            (click)="choose(option)"
          >
            <span class="saea-search-select__option-label">{{ option.label }}</span>
            @if (option.value === value()) {
              <span class="material-icons saea-search-select__check" aria-hidden="true">check</span>
            }
          </li>
        } @empty {
          <li class="saea-search-select__empty" role="presentation">
            @if (query().trim()) {
              Nenhum resultado para "{{ query().trim() }}".
            } @else {
              Nenhuma opção.
            }
          </li>
        }
      </ul>
    </div>
    @if (error() || helper()) {
      <span
        class="saea-search-select__message"
        [class.saea-search-select__message--error]="!!error()"
        [id]="messageId"
      >
        {{ error() || helper() }}
      </span>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--sp-2);
      font-family: var(--font-body);
      min-width: 0;
    }
    .saea-search-select__label {
      font-size: var(--fs-sm);
      font-weight: 500;
      color: var(--saea-ink);
    }
    .saea-search-select__required {
      color: var(--saea-danger);
      margin-left: 2px;
    }
    .saea-search-select__control {
      position: relative;
      display: flex;
      align-items: center;
      background: var(--saea-field-bg, var(--saea-surface));
      border: 1px solid var(--saea-border);
      border-radius: var(--radius-sm);
      transition:
        border-color var(--dur-short) var(--ease-out),
        box-shadow var(--dur-short) var(--ease-out);
    }
    .saea-search-select__control:focus-within {
      border-color: var(--saea-primary-strong);
      box-shadow: var(--saea-focus-ring);
    }
    .saea-search-select__control--error,
    .saea-search-select__control--error:focus-within {
      border-color: var(--saea-danger);
    }
    :host(.saea-search-select--disabled) .saea-search-select__control {
      background: var(--saea-surface-sunken);
    }
    .saea-search-select__field {
      width: 100%;
      min-width: 0;
      box-sizing: border-box;
      margin: 0;
      padding: var(--sp-3) var(--sp-8) var(--sp-3) var(--sp-4);
      border: 0;
      border-radius: var(--radius-sm);
      outline: 0;
      background: transparent;
      font-family: inherit;
      font-size: var(--fs-lg);
      line-height: 1.4;
      color: var(--saea-ink);
      text-overflow: ellipsis;
      cursor: pointer;
    }
    :host(.saea-search-select--open) .saea-search-select__field {
      cursor: text;
    }
    .saea-search-select__control--icon .saea-search-select__field {
      padding-left: var(--sp-10);
    }
    .saea-search-select__field::placeholder {
      color: var(--saea-ink-faint);
      opacity: 1;
    }
    :host(.saea-search-select--disabled) .saea-search-select__field {
      cursor: not-allowed;
      color: var(--saea-ink-soft);
    }
    .saea-search-select__icon,
    .saea-search-select__arrow {
      position: absolute;
      top: 50%;
      transform: translateY(-50%);
      color: var(--saea-ink-faint);
      pointer-events: none;
    }
    .saea-search-select__icon {
      left: var(--sp-4);
      font-size: 20px;
    }
    .saea-search-select__arrow {
      right: var(--sp-3);
      font-size: 20px;
    }
    /* A lista: um cartão logo abaixo do campo, por cima do que vem depois. */
    .saea-search-select__list {
      position: absolute;
      top: calc(100% + 4px);
      right: 0;
      left: 0;
      z-index: 30;
      box-sizing: border-box;
      max-height: 280px;
      margin: 0;
      padding: var(--sp-1) 0;
      overflow-y: auto;
      list-style: none;
      border: 1px solid var(--saea-border);
      border-radius: var(--radius-sm);
      background: var(--saea-surface);
      box-shadow: var(--elev-2);
    }
    .saea-search-select__list[hidden] {
      display: none;
    }
    .saea-search-select__option {
      display: flex;
      align-items: center;
      gap: var(--sp-2);
      padding: var(--sp-2) var(--sp-4);
      font-size: var(--fs-lg);
      line-height: 1.4;
      color: var(--saea-ink);
      cursor: pointer;
    }
    .saea-search-select__option-label {
      flex: 1;
      min-width: 0;
    }
    .saea-search-select__option--active {
      background: var(--saea-chip-bg);
    }
    .saea-search-select__option[aria-selected='true'] {
      font-weight: 600;
    }
    .saea-search-select__option[aria-disabled='true'] {
      color: var(--saea-ink-faint);
      cursor: not-allowed;
    }
    .saea-search-select__check {
      flex: none;
      font-size: 18px;
      color: var(--saea-primary-strong);
    }
    .saea-search-select__empty {
      padding: var(--sp-2) var(--sp-4);
      font-size: var(--fs-md);
      color: var(--saea-ink-soft);
    }
    .saea-search-select__message {
      font-size: var(--fs-xs);
      color: var(--saea-ink-soft);
    }
    .saea-search-select__message--error {
      color: var(--saea-danger);
    }
  `,
})
export class SaeaSearchSelectComponent implements ControlValueAccessor {
  readonly label = input<string>();
  readonly options = input<SaeaSelectOption[]>([]);
  /** Texto do campo enquanto não há valor. */
  readonly placeholder = input<string>();
  /** Ícone do Material Icons à esquerda. */
  readonly icon = input<string>();
  /** Texto de ajuda abaixo do campo. `error` tem prioridade. */
  readonly helper = input<string>();
  /** Mensagem de erro — deixa a borda e a mensagem vermelhas. */
  readonly error = input<string | null>();
  readonly name = input<string>();
  readonly id = input<string>();
  /** Rótulo acessível quando não há `label` visível. */
  readonly ariaLabel = input<string>();
  readonly required = input(false, { transform: booleanAttribute });
  readonly disabled = input(false, { transform: booleanAttribute });

  /** Valor da opção escolhida (`null` = nada escolhido). Suporta `[(value)]` além de formulários. */
  readonly value = model<string | null>(null);

  readonly blurred = output<FocusEvent>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  private readonly formDisabled = signal(false);

  private readonly autoId = `saea-search-select-${++proximoId}`;
  protected readonly messageId = `${this.autoId}-message`;
  protected readonly listId = `${this.autoId}-list`;
  protected readonly inputId = computed(() => this.id() || this.autoId);
  protected readonly isDisabled = computed(() => this.disabled() || this.formDisabled());

  protected readonly open = signal(false);
  /** O que a pessoa digitou (só vale com a lista aberta). */
  protected readonly query = signal('');
  /** A opção destacada pelas setas ou pelo mouse (índice em `filtered`). */
  protected readonly active = signal(-1);

  protected readonly selectedLabel = computed(() => {
    const value = this.value();
    return this.options().find((o) => o.value === value)?.label ?? '';
  });
  /** Só as opções parecidas com o que foi digitado. */
  protected readonly filtered = computed(() => {
    const query = this.query();
    return this.options().filter((o) => saeaSearchMatches(o.label, query));
  });
  protected readonly fieldPlaceholder = computed(() =>
    this.open() ? this.selectedLabel() || 'Digite para pesquisar' : this.placeholder() || '',
  );
  protected readonly activeId = computed(() =>
    this.open() && this.active() >= 0 && this.active() < this.filtered().length
      ? `${this.listId}-${this.active()}`
      : null,
  );

  private onChange: (value: string | null) => void = () => {};
  private onTouched: () => void = () => {};

  constructor() {
    // A opção destacada pelas setas fica sempre à vista na lista.
    effect(() => {
      const id = this.activeId();
      if (!id) return;
      // O id é gerado aqui (só letras, números e hífen), então dá para usar no seletor sem escapar.
      queueMicrotask(() =>
        this.host.nativeElement.querySelector(`[id="${id}"]`)?.scrollIntoView?.({ block: 'nearest' }),
      );
    });
  }

  /** Coloca o foco no campo. */
  focus(): void {
    this.field()?.nativeElement.focus();
  }

  protected onFocus(): void {
    // Chegando pelo Tab: o texto fica selecionado, e digitar já troca pela pesquisa.
    if (!this.open()) this.field()?.nativeElement.select();
  }

  protected openList(): void {
    if (this.isDisabled() || this.open()) return;
    this.query.set('');
    this.open.set(true);
    this.active.set(this.indexOfSelected());
  }

  protected onInput(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
    this.open.set(true);
    this.active.set(this.nextEnabled(-1, 1));
  }

  protected onKeydown(event: KeyboardEvent): void {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (!this.open()) this.openList();
        else this.active.set(this.nextEnabled(this.active(), 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (this.open()) this.active.set(this.nextEnabled(this.active(), -1));
        break;
      case 'Enter': {
        if (!this.open()) return;
        // Dentro de um formulário, Enter com a lista aberta escolhe em vez de enviar.
        event.preventDefault();
        const option = this.filtered()[this.active()];
        if (option) this.choose(option);
        break;
      }
      case 'Escape':
        if (!this.open()) return;
        event.preventDefault();
        event.stopPropagation();
        this.close();
        break;
      case 'Tab':
        this.close();
        break;
    }
  }

  protected onBlur(event: FocusEvent): void {
    this.close();
    this.onTouched();
    this.blurred.emit(event);
  }

  protected hover(index: number): void {
    if (!this.filtered()[index]?.disabled) this.active.set(index);
  }

  protected choose(option: SaeaSelectOption): void {
    if (option.disabled || this.isDisabled()) return;
    this.close();
    if (option.value === this.value()) return;
    this.value.set(option.value);
    this.onChange(option.value);
  }

  protected onDocumentPointer(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.close();
  }

  private close(): void {
    this.open.set(false);
    this.query.set('');
    this.active.set(-1);
  }

  private indexOfSelected(): number {
    const index = this.filtered().findIndex((o) => o.value === this.value());
    return index >= 0 ? index : this.nextEnabled(-1, 1);
  }

  /** A próxima opção habilitada a partir de `from`, na direção `step` (fica onde está se não houver). */
  private nextEnabled(from: number, step: 1 | -1): number {
    const list = this.filtered();
    for (let i = from + step; i >= 0 && i < list.length; i += step) {
      if (!list[i].disabled) return i;
    }
    return from >= 0 && from < list.length ? from : -1;
  }

  writeValue(value: unknown): void {
    this.value.set(value == null ? null : String(value));
  }

  registerOnChange(fn: (value: string | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.formDisabled.set(isDisabled);
  }
}
