import { HttpClient } from '@angular/common/http';
import { DOCUMENT, Location } from '@angular/common';
import { Injectable, InjectionToken, effect, inject, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { API_ESCOPO, FilialEscopo } from './escopo.service';
import { ToastService } from './toast.service';

/** GET /api/escopo/meu: o que quem está logado vê; `restrito` false = tudo. */
interface MeuEscopo {
  restrito: boolean;
  filiais: FilialEscopo[];
}

/** Voltar para a aba confere de novo, no máximo uma vez neste intervalo. */
const INTERVALO_MINIMO_MS = 60_000;

/** Abre a página do zero no endereço dado (o F5 automático). Um token para os testes não recarregarem de verdade. */
export const ABRIR_DO_ZERO = new InjectionToken<(url: string) => void>('ABRIR_DO_ZERO', {
  providedIn: 'root',
  factory: () => {
    const janela = inject(DOCUMENT).defaultView;
    return (url: string) => janela?.location.assign(url);
  },
});

/**
 * Quando a restrição "Filiais e séries" de quem está logado muda, as telas passam a valer a nova.
 *
 * O back corta os dados pela restrição em toda chamada, mas as telas leem as salas, os anos, as turmas, as
 * regras, as solicitações e os alunos uma vez e guardam na memória: sem isto, a restrição nova só aparecia
 * depois de recarregar a página. Aqui o app confere a restrição (GET /api/escopo/meu) ao entrar, ao voltar
 * para a aba (no máximo uma vez por minuto) e logo depois de gravar a do próprio usuário (aba Unidades e séries de Permissões).
 *
 * Se ela mudou, a próxima tela aberta carrega a página do zero (uma vez só): nada é recarregado no meio de
 * uma tela, para não perder o que estiver sendo editado. Se a leitura falhar, fica como está.
 */
@Injectable({ providedIn: 'root' })
export class EscopoDoUsuarioService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly location = inject(Location);
  private readonly documento = inject(DOCUMENT);
  private readonly abrirDoZero = inject(ABRIR_DO_ZERO);

  /** A restrição com que as telas carregaram; null enquanto não leu. */
  private assinatura: string | null = null;
  /** Mudou depois que as telas carregaram: a próxima tela aberta carrega do zero. */
  private mudou = false;
  private ultimaConferencia = 0;
  /** Uma leitura por vez; um novo login descarta a do anterior. */
  private leitura = 0;

  constructor() {
    // A cada login, a restrição lida é a base (as telas carregam com ela); ao sair, esquece.
    effect(() => {
      const usuario = this.auth.currentUser()?.username;
      untracked(() => {
        this.assinatura = null;
        this.mudou = false;
        this.leitura++;
        if (usuario) void this.conferir();
      });
    });

    // Abrir outra tela com a restrição mudada: carrega a página do zero, já na tela pedida.
    inject(Router)
      .events.pipe(
        filter((e): e is NavigationStart => e instanceof NavigationStart),
        takeUntilDestroyed(),
      )
      .subscribe((e) => {
        if (!this.mudou) return;
        this.mudou = false;
        this.abrirDoZero(this.location.prepareExternalUrl(e.url));
      });

    const aoVoltar = () => {
      if (this.documento.visibilityState !== 'visible' || !this.auth.currentUser()) return;
      if (Date.now() - this.ultimaConferencia < INTERVALO_MINIMO_MS) return;
      void this.conferir();
    };
    this.documento.addEventListener('visibilitychange', aoVoltar);
    this.documento.defaultView?.addEventListener('focus', aoVoltar);
  }

  /** Depois de gravar (ou tirar) a restrição de alguém (aba Unidades e séries de Permissões): se foi a de quem está logado, confere já. */
  aposGravar(codUsuario: string): Promise<void> {
    const eu = this.auth.currentUser()?.username;
    return eu && mesmo(eu, codUsuario) ? this.conferir() : Promise.resolve();
  }

  /** Lê a restrição; se mudou desde que as telas carregaram, avisa e marca para a próxima tela carregar do zero. */
  private async conferir(): Promise<void> {
    const leitura = ++this.leitura;
    this.ultimaConferencia = Date.now();
    let nova: string;
    try {
      nova = assinaturaDe(await firstValueFrom(this.http.get<MeuEscopo>(`${API_ESCOPO}/meu`)));
    } catch {
      return; // RM ou back fora do ar: fica como está, e a próxima volta à aba tenta de novo.
    }
    if (leitura !== this.leitura) return; // outro login (ou leitura) no meio
    if (this.assinatura === null) {
      this.assinatura = nova;
      return;
    }
    if (nova === this.assinatura) return;
    this.assinatura = nova;
    if (this.mudou) return;
    this.mudou = true;
    this.toast.info('Suas unidades e séries mudaram', 'As telas se atualizam quando você abrir a próxima.');
  }
}

/** A restrição em texto, na mesma ordem sempre (para comparar uma leitura com a outra). */
export function assinaturaDe(meu: Partial<MeuEscopo> | null | undefined): string {
  if (!meu?.restrito) return 'tudo';
  const filiais = [...(meu.filiais ?? [])]
    .map((f) => ({
      f: f.codFilial,
      s: (f.series ?? []).map((s) => `${s.codCurso.trim()}|${(s.codHabilitacao ?? '').trim()}`.toUpperCase()).sort(),
    }))
    .sort((a, b) => a.f - b.f);
  return JSON.stringify(filiais);
}

function mesmo(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');
}
