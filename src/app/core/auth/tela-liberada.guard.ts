import { inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { CanActivateFn, Router, Routes, UrlTree } from '@angular/router';
import { catchError, filter, map, of, take, timeout } from 'rxjs';
import { MinhasPermissoesService } from '../services/minhas-permissoes.service';
import { AuthService } from './auth.service';

/** Para onde vai quem não pode ver nenhuma tela. */
export const ROTA_SEM_ACESSO = 'sem-acesso';

/** A tela Filiais e séries (restrição de cada colaborador), no menu do avatar. */
export const ROTA_FILIAIS_SERIES = 'filiais-series';

/** Quanto o guard espera a primeira leitura das permissões antes de deixar abrir (RM lento ou fora do ar). */
const ESPERA_MAXIMA_MS = 8_000;

/** As telas do menu, na ordem: as rotas com `data.saeaMenu` (as mesmas que a tela de Permissões lista). */
export function rotasDoMenu(config: Routes): string[] {
  return config.filter((r) => !!r.path && !!r.data?.['saeaMenu']).map((r) => r.path!);
}

/** A primeira tela do menu que a pessoa pode ver; sem nenhuma, a "Sem acesso". */
export function primeiraTelaLiberada(router: Router, permissoes: MinhasPermissoesService): UrlTree {
  const rota = rotasDoMenu(router.config).find((r) => permissoes.podeVerTela(r));
  return router.createUrlTree(['/', rota ?? ROTA_SEM_ACESSO]);
}

/**
 * Não abre a tela que as permissões escondem (Ver negado; na de Permissões, sem Ver permitido) e manda
 * para a primeira liberada. Espera a leitura das permissões de quem entrou; se ela não chegar a tempo,
 * deixa abrir, como antes das permissões. Vem depois do `authGuard`.
 */
export const telaLiberadaGuard: CanActivateFn = (route) => {
  if (!inject(AuthService).isAuthenticated()) return true; // o authGuard manda para o login
  const permissoes = inject(MinhasPermissoesService);
  const router = inject(Router);
  const rota = route.routeConfig?.path ?? '';
  const decidir = () => (permissoes.podeVerTela(rota) ? true : primeiraTelaLiberada(router, permissoes));

  if (permissoes.carregadas()) return decidir();
  return toObservable(permissoes.carregadas).pipe(
    filter(Boolean),
    take(1),
    timeout(ESPERA_MAXIMA_MS),
    map(decidir),
    catchError(() => of(true)),
  );
};

/**
 * Para as telas de quem cuida das permissões (Filiais e séries): precisa de Ver permitido na tela de
 * Permissões, como ela. Sem a leitura a tempo, não abre (ao contrário das outras telas): sem regra não há acesso.
 */
export const podeVerPermissoesGuard: CanActivateFn = () => {
  if (!inject(AuthService).isAuthenticated()) return true; // o authGuard manda para o login
  const permissoes = inject(MinhasPermissoesService);
  const router = inject(Router);
  const decidir = () => (permissoes.podeVerPermissoes() ? true : primeiraTelaLiberada(router, permissoes));

  if (permissoes.carregadas()) return decidir();
  return toObservable(permissoes.carregadas).pipe(
    filter(Boolean),
    take(1),
    timeout(ESPERA_MAXIMA_MS),
    map(decidir),
    catchError(() => of(primeiraTelaLiberada(router, permissoes))),
  );
};
