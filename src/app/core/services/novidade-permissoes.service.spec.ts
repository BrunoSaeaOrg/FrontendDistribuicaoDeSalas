import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthUser } from '../auth/auth.model';
import { AuthService } from '../auth/auth.service';
import { MinhasPermissoesService } from './minhas-permissoes.service';
import { NovidadePermissoesService, PRAZO_DA_NOVIDADE_MS } from './novidade-permissoes.service';

const DIA = 24 * 60 * 60 * 1000;
const usuario = (id: string): AuthUser => ({ id, nome: id, email: '', username: id });

describe('NovidadePermissoesService', () => {
  const currentUser = signal<AuthUser | null>(usuario('Ana.Costa'));
  const podeVerPermissoes = signal(true);
  let novidade: NovidadePermissoesService;
  let router: Router;

  /** Um serviço novo, como ao recarregar a página: só o que ficou no navegador continua. */
  function abrir(): void {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { currentUser } },
        { provide: MinhasPermissoesService, useValue: { podeVerPermissoes } },
        provideRouter([{ path: '**', children: [] }]),
      ],
    });
    novidade = TestBed.inject(NovidadePermissoesService);
    router = TestBed.inject(Router);
    TestBed.tick();
  }

  beforeEach(() => {
    localStorage.clear();
    currentUser.set(usuario('Ana.Costa'));
    podeVerPermissoes.set(true);
  });

  afterEach(() => vi.useRealTimers());

  it('aparece só para quem pode ver Permissões e com alguém logado', () => {
    abrir();
    expect(novidade.ativa()).toBe(true);

    podeVerPermissoes.set(false);
    TestBed.tick();
    expect(novidade.ativa()).toBe(false);

    podeVerPermissoes.set(true);
    currentUser.set(null);
    TestBed.tick();
    expect(novidade.ativa()).toBe(false);
  });

  it('a primeira vez que aparece marca o começo dos 7 dias, e o cartão conta quantos faltam', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 2, 10, 0));
    abrir();
    expect(localStorage.getItem('distribuicao.novidadePermissoes.desde.ana.costa')).toBe(String(Date.now()));
    expect(novidade.diasRestantes()).toBe(7);
    expect(novidade.diasRestantes(Date.now() + 1.5 * DIA)).toBe(6);
    expect(novidade.diasRestantes(Date.now() + 6.9 * DIA)).toBe(1);

    // Recarregar não recomeça o prazo.
    vi.setSystemTime(new Date(2026, 11, 5, 10, 0));
    abrir();
    expect(novidade.ativa()).toBe(true);
    expect(novidade.diasRestantes()).toBe(4);
  });

  it('passados os 7 dias, encerra e não volta', () => {
    localStorage.setItem('distribuicao.novidadePermissoes.desde.ana.costa', String(Date.now() - PRAZO_DA_NOVIDADE_MS - 1));
    abrir();
    expect(novidade.ativa()).toBe(false);
    expect(localStorage.getItem('distribuicao.novidadePermissoes.encerrada.ana.costa')).toBe('1');
  });

  it('"Agora não" encerra, e continua encerrada depois de recarregar', () => {
    abrir();
    novidade.dispensar();
    expect(novidade.ativa()).toBe(false);
    abrir();
    expect(novidade.ativa()).toBe(false);
  });

  it('abrir Permissões ou Filiais e séries (por qualquer caminho) encerra; as outras telas não', async () => {
    abrir();
    await router.navigateByUrl('/painel');
    expect(novidade.ativa()).toBe(true);
    await router.navigateByUrl('/filiais-series?x=1');
    expect(novidade.ativa()).toBe(false);

    localStorage.clear();
    abrir();
    await router.navigateByUrl('/permissoes');
    expect(novidade.ativa()).toBe(false);
  });

  it('é de cada usuário: encerrar a de um não encerra a do outro', () => {
    abrir();
    novidade.dispensar();
    currentUser.set(usuario('joao.silva'));
    TestBed.tick();
    expect(novidade.ativa()).toBe(true);
    currentUser.set(usuario('ana.costa'));
    TestBed.tick();
    expect(novidade.ativa()).toBe(false);
  });
});
