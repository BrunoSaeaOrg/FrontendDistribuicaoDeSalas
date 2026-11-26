import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, computed, signal } from '@angular/core';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { Observable, firstValueFrom, isObservable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { MinhasPermissoesService } from '../services/minhas-permissoes.service';
import { AuthService } from './auth.service';
import { primeiraTelaLiberada, rotasDoMenu, telaLiberadaGuard } from './tela-liberada.guard';

@Component({ template: '' })
class Vazia {}

describe('telaLiberadaGuard', () => {
  const URL = `${environment.apiUrl}/permissoes/minhas`;
  const usuario = signal<{ id: string } | null>(null);
  let http: HttpTestingController;
  let router: Router;

  const tela = (path: string) => ({ path, component: Vazia, data: { saeaMenu: { icon: 'x' } } });

  beforeEach(() => {
    usuario.set(null);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'login', component: Vazia },
          tela('painel'),
          tela('planta'),
          tela('permissoes'),
          { path: 'sem-acesso', component: Vazia, data: { saeaMenu: false } },
        ]),
        {
          provide: AuthService,
          useValue: { currentUser: usuario, isAuthenticated: computed(() => !!usuario()) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    TestBed.inject(MinhasPermissoesService);
  });

  afterEach(() => http.verify());

  function rodar(path: string): boolean | UrlTree | Observable<boolean | UrlTree> {
    const rota = { routeConfig: { path } } as ActivatedRouteSnapshot;
    return TestBed.runInInjectionContext(() => telaLiberadaGuard(rota, {} as RouterStateSnapshot)) as
      | boolean
      | UrlTree
      | Observable<boolean | UrlTree>;
  }

  function entrar(negados: { rota: string; tipoAcessoId: number }[], permissoes: unknown[] = []): void {
    usuario.set({ id: 'joao' });
    TestBed.tick();
    http.expectOne(URL).flush({ permissoes, negados });
  }

  it('as telas do menu são as rotas com saeaMenu, na ordem', () => {
    expect(rotasDoMenu(router.config)).toEqual(['painel', 'planta', 'permissoes']);
  });

  it('sem login deixa para o authGuard', () => {
    expect(rodar('painel')).toBe(true);
  });

  it('com Ver negado manda para a primeira tela liberada', () => {
    entrar([{ rota: 'painel', tipoAcessoId: 1 }]);
    expect(rodar('planta')).toBe(true);
    const destino = rodar('painel') as UrlTree;
    expect(router.serializeUrl(destino)).toBe('/planta');
  });

  it('sem nenhuma tela liberada vai para a "Sem acesso"', () => {
    entrar([
      { rota: 'painel', tipoAcessoId: 1 },
      { rota: 'planta', tipoAcessoId: 1 },
    ]);
    const permissoes = TestBed.inject(MinhasPermissoesService);
    expect(router.serializeUrl(primeiraTelaLiberada(router, permissoes))).toBe('/sem-acesso');
    expect(router.serializeUrl(rodar('permissoes') as UrlTree)).toBe('/sem-acesso');
  });

  it('espera a leitura das permissões antes de decidir', async () => {
    usuario.set({ id: 'joao' });
    TestBed.tick();
    const resultado = rodar('painel');
    expect(isObservable(resultado)).toBe(true);
    const decisao = firstValueFrom(resultado as Observable<boolean | UrlTree>);
    http.expectOne(URL).flush({ permissoes: [], negados: [{ rota: 'painel', tipoAcessoId: 1 }] });
    TestBed.tick();
    expect(router.serializeUrl((await decisao) as UrlTree)).toBe('/planta');
  });
});
