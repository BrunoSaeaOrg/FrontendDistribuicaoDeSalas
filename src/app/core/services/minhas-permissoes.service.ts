import { HttpClient } from '@angular/common/http';
import { DOCUMENT, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';

/** As permissões do backend (MDs de permissão do RM, projeto 1). */
export const API_PERMISSOES = `${environment.apiUrl}/permissoes`;

/** A rota da tela de Permissões da biblioteca. */
export const ROTA_PERMISSOES = 'permissoes';

/** Os tipos de acesso do RM: 1 Ver, 2 Incluir, 3 Alterar, 4 Excluir. */
export type TipoDeAcesso = 1 | 2 | 3 | 4;

/** Um tipo permitido numa tela, já com as regras aplicadas pelo backend. Filiais e cursos null = todos. */
export interface PermissaoEfetiva {
  rota: string;
  tipoAcessoId: TipoDeAcesso;
  filiais: number[] | null;
  cursos?: { codCurso: string; codHabilitacao: string | null }[] | null;
}

/** Um tipo que a regra que vale nega de fato (não vem para "sem regra"). */
export interface AcessoNegado {
  rota: string;
  tipoAcessoId: TipoDeAcesso;
}

interface RespostaMinhas {
  permissoes?: PermissaoEfetiva[];
  negados?: AcessoNegado[];
}

/** Ao voltar para a aba, relê no máximo a cada 15 s (o foco e a troca de aba chegam juntos). */
const INTERVALO_MINIMO_MS = 15_000;

/**
 * O que quem entrou pode fazer (GET /permissoes/minhas), lido a cada login e relido sem recarregar a
 * página (`atualizar`): depois de gravar na tela de Permissões e ao voltar para a aba, porque um
 * administrador pode ter mudado as regras de quem está com o app aberto.
 * - A tela de Permissões segue a regra dos MDs: sem Ver permitido, não aparece.
 * - As outras telas só somem com um Nega no Ver: "sem regra" mantém como era, para ninguém perder
 *   acesso enquanto as regras não existem.
 * Se a leitura falhar (token vencido, RM das permissões fora do ar), fica sem nenhuma permissão e sem
 * nenhum Nega: some só o item Permissões.
 */
@Injectable({ providedIn: 'root' })
export class MinhasPermissoesService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly documento = inject(DOCUMENT);
  private leitura?: Subscription;
  private ultimaLeitura = 0;

  /** O login de quem está logado; só muda no login, na troca de usuário e ao sair (não na renovação do token). */
  private readonly usuario = computed(() => this.auth.currentUser()?.id ?? null);

  /** null enquanto não leu (ou sem login). */
  private readonly _permissoes = signal<PermissaoEfetiva[] | null>(null);
  readonly permissoes = this._permissoes.asReadonly();

  private readonly _negados = signal<AcessoNegado[]>([]);
  readonly negados = this._negados.asReadonly();

  /** Já leu as permissões de quem está logado (dando certo ou não). */
  readonly carregadas = computed(() => this._permissoes() !== null);

  /** Ver na tela de Permissões (a da biblioteca). */
  readonly podeVerPermissoes = computed(() => this.pode(ROTA_PERMISSOES, 1));

  constructor() {
    // A cada login (ou troca de usuário) lê do zero; ao sair, esquece.
    effect(() => {
      const usuario = this.usuario();
      untracked(() => (usuario ? this.carregar() : this.limpar()));
    });

    const aoVoltar = () => {
      if (this.documento.visibilityState !== 'visible' || !this.usuario()) return;
      if (Date.now() - this.ultimaLeitura < INTERVALO_MINIMO_MS) return;
      this.atualizar();
    };
    this.documento.addEventListener('visibilitychange', aoVoltar);
    this.documento.defaultView?.addEventListener('focus', aoVoltar);
  }

  /** Lê do zero para quem acabou de entrar; se falhar, fica sem nada. */
  carregar(): Promise<void> {
    this._permissoes.set(null);
    this._negados.set([]);
    return this.ler('zerar');
  }

  /**
   * Relê sem limpar antes, para o menu não piscar (nem a tela de Permissões aberta sumir e voltar). Se a
   * leitura falhar, fica como estava. Uma leitura nova cancela a anterior: vale sempre a última.
   */
  atualizar(): Promise<void> {
    return this.ler('manter');
  }

  /** Ao sair: ninguém logado, nenhuma permissão. */
  limpar(): void {
    this.leitura?.unsubscribe();
    this._permissoes.set(null);
    this._negados.set([]);
  }

  /** Permitido pela regra que vale (sem regra = não). */
  pode(rota: string, tipo: TipoDeAcesso): boolean {
    const alvo = normalizar(rota);
    return (this._permissoes() ?? []).some((p) => p.tipoAcessoId === tipo && normalizar(p.rota) === alvo);
  }

  /** Negado pela regra que vale (sem regra = não está negado). */
  nega(rota: string, tipo: TipoDeAcesso): boolean {
    const alvo = normalizar(rota);
    return this._negados().some((n) => n.tipoAcessoId === tipo && normalizar(n.rota) === alvo);
  }

  /**
   * A tela aparece no menu e abre? Permissões precisa de Ver permitido; as outras só ficam de fora com
   * Ver negado. O backend também confere, nos endpoints que gravam ([SaeaPermissao]).
   */
  podeVerTela(rota: string): boolean {
    return normalizar(rota) === ROTA_PERMISSOES ? this.podeVerPermissoes() : !this.nega(rota, 1);
  }

  /**
   * Pode alterar na tela? Vê a tela e o Alterar dela não está negado: é o que o nível "Ver" da tela de
   * Permissões trava (sem regra, pode, como antes). Permissões precisa de Ver e Alterar permitidos.
   * As telas escondem as ações que gravam; o endpoint responde 403 do mesmo jeito.
   */
  podeEditar(rota: string): boolean {
    return normalizar(rota) === ROTA_PERMISSOES
      ? this.podeVerPermissoes() && this.pode(ROTA_PERMISSOES, 3)
      : this.podeVerTela(rota) && !this.nega(rota, 3);
  }

  private ler(seFalhar: 'zerar' | 'manter'): Promise<void> {
    this.leitura?.unsubscribe();
    this.ultimaLeitura = Date.now();
    const usuario = this.usuario();
    // Se esta leitura cancelou a primeira, não há "como estava": falhou, fica sem nada (e não esperando).
    if (this._permissoes() === null) seFalhar = 'zerar';
    return new Promise((resolve) => {
      this.leitura = this.http.get<RespostaMinhas>(`${API_PERMISSOES}/minhas`).subscribe({
        next: (resposta) => {
          // Outro login no meio da leitura: vale a do usuário de agora.
          if (this.usuario() === usuario) this.aplicar(resposta);
          resolve();
        },
        error: () => {
          if (seFalhar === 'zerar' && this.usuario() === usuario) this.aplicar({});
          resolve();
        },
      });
    });
  }

  private aplicar(resposta: RespostaMinhas): void {
    this._permissoes.set(resposta.permissoes ?? []);
    this._negados.set(resposta.negados ?? []);
  }
}

function normalizar(rota: string): string {
  return rota.trim().replace(/^\/+|\/+$/g, '').toLowerCase();
}
