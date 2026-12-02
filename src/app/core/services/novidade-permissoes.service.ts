import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { ROTA_FILIAIS_SERIES } from '../auth/tela-liberada.guard';
import { MinhasPermissoesService, ROTA_PERMISSOES } from './minhas-permissoes.service';

/** A "Novidade" do avatar fica no ar por 7 dias, contados da primeira vez que apareceu para a pessoa. */
export const PRAZO_DA_NOVIDADE_MS = 7 * 24 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;

/** As telas da novidade: abrir qualquer uma delas (por qualquer caminho) encerra o aviso. */
const TELAS_DA_NOVIDADE = [ROTA_PERMISSOES, ROTA_FILIAIS_SERIES];

/**
 * "Novidade" das permissões no avatar, no mesmo jeito da agenda do Outlook no Reserva de Salas: para quem
 * recebeu acesso à tela Permissões, um ponto pulsante no avatar e um cartão no topo do menu dizendo que a
 * pessoa tem essa permissão, o que dá para fazer com ela e quantos dos 7 dias faltam.
 *
 * Fica 7 dias, contados da primeira vez que apareceu, ou até a pessoa abrir Permissões ou Filiais e séries
 * (pelo cartão, pelo menu ou pelo endereço) ou clicar em "Agora não". Depois disso não volta. Fica no
 * navegador, por usuário; sem localStorage (aba privada), dura até abrir as telas ou "Agora não", e volta
 * no próximo login.
 */
@Injectable({ providedIn: 'root' })
export class NovidadePermissoesService {
  private readonly auth = inject(AuthService);
  private readonly minhasPermissoes = inject(MinhasPermissoesService);

  /** O login de quem está logado, em minúsculas (a chave no navegador). */
  private readonly login = computed(() => this.auth.currentUser()?.id?.trim().toLowerCase() || null);

  /** Encerrada: passou o prazo, abriu as telas ou "Agora não". */
  private readonly encerrada = signal(false);
  /** Quando a novidade apareceu pela primeira vez (ms); null = ainda não apareceu. */
  private readonly desde = signal<number | null>(null);

  /** O ponto no avatar e o cartão no menu: quem pode ver Permissões, enquanto não encerrou. */
  readonly ativa = computed(() => !!this.login() && this.minhasPermissoes.podeVerPermissoes() && !this.encerrada());

  constructor() {
    // A cada login (ou troca de usuário), lê o que ficou guardado da pessoa.
    effect(() => {
      const login = this.login();
      untracked(() => {
        this.encerrada.set(!!login && ler(chaveEncerrada(login)) === '1');
        this.desde.set(login ? momento(ler(chaveDesde(login))) : null);
      });
    });

    // Apareceu: marca a primeira vez e, passados os 7 dias, encerra.
    effect(() => {
      if (this.ativa()) untracked(() => this.contarPrazo());
    });

    // Abrir Permissões ou Filiais e séries encerra (pelo menu, pelo cartão ou pelo endereço).
    inject(Router)
      .events.pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((e) => {
        const rota = e.urlAfterRedirects.split(/[?#;]/)[0].replace(/^\/+|\/+$/g, '');
        if (TELAS_DA_NOVIDADE.includes(rota)) this.encerrar();
      });
  }

  /** Quantos dos 7 dias faltam, arredondado para cima (de 7 a 1). */
  diasRestantes(agora = Date.now()): number {
    const desde = this.desde();
    if (desde === null) return 7;
    return Math.min(7, Math.max(1, Math.ceil((desde + PRAZO_DA_NOVIDADE_MS - agora) / DIA_MS)));
  }

  /** "Agora não" no cartão: o aviso some de vez. */
  dispensar(): void {
    this.encerrar();
  }

  /** Encerra a novidade de quem está logado e guarda no navegador, para não voltar. */
  encerrar(): void {
    const login = this.login();
    if (!login) return;
    this.encerrada.set(true);
    gravar(chaveEncerrada(login), '1');
  }

  private contarPrazo(): void {
    const login = this.login();
    if (!login) return;
    const desde = momento(ler(chaveDesde(login)));
    if (desde === null) {
      const agora = Date.now();
      this.desde.set(agora);
      gravar(chaveDesde(login), String(agora));
    } else if (Date.now() - desde >= PRAZO_DA_NOVIDADE_MS) {
      this.encerrar();
    } else {
      this.desde.set(desde);
    }
  }
}

function chaveEncerrada(login: string): string {
  return `distribuicao.novidadePermissoes.encerrada.${login}`;
}

function chaveDesde(login: string): string {
  return `distribuicao.novidadePermissoes.desde.${login}`;
}

function momento(valor: string | null): number | null {
  const n = Number(valor);
  return valor && Number.isFinite(n) && n > 0 ? n : null;
}

function ler(chave: string): string | null {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
}

function gravar(chave: string, valor: string): void {
  try {
    localStorage.setItem(chave, valor);
  } catch {
    // Sem localStorage (aba privada): vale só até recarregar.
  }
}
