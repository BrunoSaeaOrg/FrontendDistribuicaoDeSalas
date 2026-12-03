// Cópia do sino de novidades da lib (saea-news-bell, ainda não publicada). Ao subir a lib, importar de
// @sistemas-saea/saea-design-system e apagar esta pasta.
import {
  EnvironmentInjector,
  EnvironmentProviders,
  Injectable,
  InjectionToken,
  Signal,
  computed,
  inject,
  isSignal,
  makeEnvironmentProviders,
  runInInjectionContext,
  signal,
} from '@angular/core';

/** Uma novidade do sino (`saea-news-bell`). */
export interface SaeaNewsItem {
  /** Fixo: é o que fica gravado como "visto" no navegador. */
  id: string;
  /** Data de publicação, `yyyy-MM-dd`. O item fica no sino por `days` dias a partir dela. */
  publishedAt: string;
  /** Nome do ícone no Material Icons. */
  icon: string;
  title: string;
  text: string;
  /** Onde a pessoa encontra a novidade na tela ("No menu da sua foto, em ..."). */
  where?: string;
  /**
   * Com `target`, o item ganha o botão "Mostrar onde fica": o sino fecha e emite `showWhere` com o
   * item. O valor é livre (uma rota, um id de elemento...): quem decide o que fazer é o app.
   */
  target?: string;
}

export interface SaeaNewsConfig {
  /** Nome do app na chave do navegador (apps no mesmo domínio não se misturam). */
  app: string;
  /**
   * Quem está logado. Roda num contexto de injeção: `user: () => inject(SessaoService).codUsuario`.
   * Sem usuário, o sino fica vazio.
   */
  user: () => Signal<string | null | undefined>;
  /**
   * As novidades. Roda num contexto de injeção e pode devolver um signal, para um item sumir quando
   * a função estiver desligada: `items: () => computed(() => NOVIDADES.filter(...))`.
   */
  items: () => readonly SaeaNewsItem[] | Signal<readonly SaeaNewsItem[]>;
  /** Quantos dias cada novidade fica no sino. Padrão: 60. */
  days?: number;
}

export const SAEA_NEWS_CONFIG = new InjectionToken<SaeaNewsConfig>('SAEA_NEWS_CONFIG');

/** Chave do navegador com as novidades já vistas: `saea.novidades.<app>.<usuário em minúsculas>`. */
export function saeaNewsKey(app: string, user: string): string {
  return `saea.novidades.${app}.${user.trim().toLowerCase()}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Estado do sino de novidades: a lista que vale para quem está logado (as mais novas primeiro, só as
 * do prazo) e quantas a pessoa ainda não viu. Abrir o sino marca todas como vistas; isso fica no
 * navegador, por app e por usuário.
 */
@Injectable({ providedIn: 'root' })
export class SaeaNewsService {
  private readonly config = inject(SAEA_NEWS_CONFIG, { optional: true });
  private readonly injector = inject(EnvironmentInjector);
  private readonly storage: Storage | null = typeof localStorage === 'undefined' ? null : localStorage;

  private readonly user: Signal<string | null | undefined>;
  private readonly items: Signal<readonly SaeaNewsItem[]>;
  /** Muda a cada "marcar como vistas", para o `seen` ler de novo. */
  private readonly version = signal(0);
  /** O que foi visto, se o navegador não deixar gravar (aba privada). */
  private readonly memory = new Map<string, ReadonlySet<string>>();
  /** O que o usuário logado já viu; lido de novo quando ele muda (login, troca de conta). */
  private readonly seen = computed<ReadonlySet<string>>(() => {
    this.version();
    const user = this.userKey();
    return user ? this.read(user) : new Set();
  });

  /** Relógio do prazo (os testes trocam). */
  now: () => number = () => Date.now();

  constructor() {
    const config = this.config;
    if (!config) {
      this.user = signal(null);
      this.items = signal([]);
      return;
    }
    this.user = runInInjectionContext(this.injector, config.user);
    const items = runInInjectionContext(this.injector, config.items);
    this.items = isSignal(items) ? items : signal(items);
  }

  /** Ligado quando o app chamou `provideSaeaNews`. */
  readonly enabled = computed(() => !!this.config);

  /** As novidades que valem para quem está logado, mais novas primeiro. */
  readonly list = computed<readonly SaeaNewsItem[]>(() => {
    const user = this.userKey();
    if (!user) return [];
    const limit = (this.config?.days ?? 60) * DAY_MS;
    const now = this.now();
    return this.items()
      .filter((n) => now - Date.parse(`${n.publishedAt}T00:00:00`) < limit)
      .slice()
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  });

  /** O número no sino. */
  readonly unseen = computed(() => {
    const seen = this.seen();
    return this.list().filter((n) => !seen.has(n.id)).length;
  });

  isNew(id: string): boolean {
    return !this.seen().has(id);
  }

  /** Ao abrir o sino: o contador zera e não volta para essas novidades. */
  markAllSeen(): void {
    const user = this.userKey();
    if (!user) return;
    const seen = new Set(this.seen());
    this.list().forEach((n) => seen.add(n.id));
    this.memory.set(user, seen);
    try {
      this.storage?.setItem(saeaNewsKey(this.config!.app, user), JSON.stringify([...seen]));
    } catch {
      // Sem localStorage (aba privada): fica só na memória até recarregar a página.
    }
    this.version.update((v) => v + 1);
  }

  private userKey(): string {
    return this.user()?.trim() || '';
  }

  private read(user: string): ReadonlySet<string> {
    const inMemory = this.memory.get(user);
    if (inMemory) return inMemory;
    try {
      const saved = JSON.parse(this.storage?.getItem(saeaNewsKey(this.config!.app, user)) ?? '[]');
      return new Set(Array.isArray(saved) ? saved.map(String) : []);
    } catch {
      return new Set();
    }
  }
}

/**
 * Liga o sino de novidades (`saea-news-bell`). Com ele, o `saea-auth-header` já mostra o sino ao lado
 * do tema.
 *
 * ```ts
 * provideSaeaNews({
 *   app: 'distribuicao-salas',
 *   user: () => inject(UsuarioService).codUsuario,
 *   items: () => NOVIDADES,
 * })
 * ```
 */
export function provideSaeaNews(config: SaeaNewsConfig): EnvironmentProviders {
  return makeEnvironmentProviders([{ provide: SAEA_NEWS_CONFIG, useValue: config }]);
}
