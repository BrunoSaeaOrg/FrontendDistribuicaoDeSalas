import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { API_PERMISSOES } from './minhas-permissoes.service';

/** A restrição "Filiais e séries" de cada colaborador (backend: /api/escopo). */
export const API_ESCOPO = `${environment.apiUrl}/escopo`;

/**
 * A rota da linha da restrição na ZMDCONTMENU. Não é uma tela do app: a tela de Permissões da lib não a mostra
 * (veja o store em app.config.ts).
 */
export const ROTA_DO_ESCOPO = 'escopo-colaborador';

/** Uma série da restrição; sem `codHabilitacao`, o curso inteiro (todas as séries dele). */
export interface SerieEscopo {
  codCurso: string;
  codHabilitacao: string | null;
  /** Nomes (só na resposta). */
  curso?: string | null;
  serie?: string | null;
}

/** Uma unidade que o colaborador vê; `series` vazia = todas as séries dela. */
export interface FilialEscopo {
  codFilial: number;
  series: SerieEscopo[];
}

export interface ColaboradorEscopo {
  codUsuario: string;
  nome: string;
  filiais: FilialEscopo[];
}

/** As unidades e os cursos com as séries que dá para marcar (os mesmos da tela de Permissões). */
export interface OpcoesEscopo {
  filiais: { codFilial: number; nome: string }[];
  cursos: { codCurso: string; nome: string; series: { codHabilitacao: string; nome: string }[] }[];
}

export interface UsuarioRm {
  codUsuario: string;
  nome: string;
}

@Injectable({ providedIn: 'root' })
export class EscopoService {
  private readonly http = inject(HttpClient);

  colaboradores(): Observable<ColaboradorEscopo[]> {
    return this.http.get<ColaboradorEscopo[]>(`${API_ESCOPO}/colaboradores`);
  }

  opcoes(): Observable<OpcoesEscopo> {
    return this.http
      .get<Partial<OpcoesEscopo>>(`${API_ESCOPO}/opcoes`)
      .pipe(map((o) => ({ filiais: o.filiais ?? [], cursos: o.cursos ?? [] })));
  }

  /** Um usuário do RM pelo login ou CPF (o mesmo endpoint da tela de Permissões); null quando não existe. */
  buscarUsuario(login: string): Observable<UsuarioRm | null> {
    return this.http.get<UsuarioRm>(`${API_PERMISSOES}/usuarios/${encodeURIComponent(login.trim())}`).pipe(
      catchError((e: unknown) => (e instanceof HttpErrorResponse && e.status === 404 ? of(null) : throwError(() => e))),
    );
  }

  /** Grava a restrição e devolve como ficou; null quando a lista era vazia (ele volta a ver tudo). */
  salvar(codUsuario: string, filiais: FilialEscopo[]): Observable<ColaboradorEscopo | null> {
    const corpo = {
      filiais: filiais.map((f) => ({
        codFilial: f.codFilial,
        series: f.series.map((s) => ({ codCurso: s.codCurso, codHabilitacao: s.codHabilitacao })),
      })),
    };
    return this.http
      .put<ColaboradorEscopo | null>(`${API_ESCOPO}/colaboradores/${encodeURIComponent(codUsuario)}`, corpo)
      .pipe(map((r) => r ?? null));
  }

  /** Tira a restrição: o colaborador volta a ver todas as unidades e séries. */
  remover(codUsuario: string): Observable<void> {
    return this.http.delete<void>(`${API_ESCOPO}/colaboradores/${encodeURIComponent(codUsuario)}`);
  }
}

/** A mensagem do backend ({ message }) ou uma genérica. */
export function mensagemDoErro(e: unknown, padrao: string): string {
  if (e instanceof HttpErrorResponse) {
    const mensagem = (e.error as { message?: string } | null)?.message;
    if (typeof mensagem === 'string' && mensagem.trim()) return mensagem;
    if (e.status === 0) return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
  }
  return padrao;
}
