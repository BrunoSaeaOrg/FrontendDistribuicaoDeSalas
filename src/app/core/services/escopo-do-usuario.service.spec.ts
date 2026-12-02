import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthUser } from '../auth/auth.model';
import { AuthService } from '../auth/auth.service';
import { ABRIR_DO_ZERO, EscopoDoUsuarioService, assinaturaDe } from './escopo-do-usuario.service';
import { API_ESCOPO } from './escopo.service';
import { ToastService } from './toast.service';

const MEU = `${API_ESCOPO}/meu`;
const TUDO = { restrito: false, filiais: [] };
const SO_CASJ = { restrito: true, filiais: [{ codFilial: 2, series: [{ codCurso: '2', codHabilitacao: '5' }] }] };
const usuario = (username: string): AuthUser => ({ id: username, nome: username, email: '', username });

describe('EscopoDoUsuarioService', () => {
  const currentUser = signal<AuthUser | null>(usuario('joao'));
  let http: HttpTestingController;
  let router: Router;
  let escopo: EscopoDoUsuarioService;
  const abrirDoZero = vi.fn();
  const toast = { info: vi.fn() };

  /** Responde a leitura da restrição que está pendente. */
  const responder = (meu: object) => http.expectOne(MEU).flush(meu);
  const ate = () => new Promise((r) => setTimeout(r));

  beforeEach(() => {
    currentUser.set(usuario('joao'));
    abrirDoZero.mockClear();
    toast.info.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
        { provide: AuthService, useValue: { currentUser } },
        { provide: ToastService, useValue: toast },
        { provide: ABRIR_DO_ZERO, useValue: abrirDoZero },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    escopo = TestBed.inject(EscopoDoUsuarioService);
    TestBed.tick();
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  it('ao entrar lê a restrição só como base: abrir telas não recarrega nada', async () => {
    responder(TUDO);
    await ate();
    await router.navigateByUrl('/painel');
    expect(abrirDoZero).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
  });

  it('gravar a restrição de quem está logado: avisa, e a próxima tela abre do zero (uma vez só)', async () => {
    responder(TUDO);
    await ate();

    const conferindo = escopo.aposGravar('JOAO');
    responder(SO_CASJ);
    await conferindo;
    expect(toast.info).toHaveBeenCalledWith('Suas unidades e séries mudaram', 'As telas se atualizam quando você abrir a próxima.');
    expect(abrirDoZero).not.toHaveBeenCalled(); // nada recarrega no meio da tela

    await router.navigateByUrl('/turmas?ano=2026');
    expect(abrirDoZero).toHaveBeenCalledTimes(1);
    expect(abrirDoZero).toHaveBeenCalledWith('/turmas?ano=2026');
    await router.navigateByUrl('/painel');
    expect(abrirDoZero).toHaveBeenCalledTimes(1);
  });

  it('gravar sem mudar nada (ou a de outro colaborador) não recarrega', async () => {
    responder(SO_CASJ);
    await ate();

    const conferindo = escopo.aposGravar('joao');
    responder(SO_CASJ);
    await conferindo;
    await escopo.aposGravar('maria');
    http.expectNone(MEU);

    await router.navigateByUrl('/painel');
    expect(abrirDoZero).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
  });

  it('voltar para a aba confere de novo, no máximo uma vez por minuto', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    responder(TUDO);
    await ate();

    document.dispatchEvent(new Event('visibilitychange'));
    http.expectNone(MEU);

    vi.setSystemTime(Date.now() + 61_000);
    document.dispatchEvent(new Event('visibilitychange'));
    responder(SO_CASJ);
    await ate();
    await router.navigateByUrl('/painel');
    expect(abrirDoZero).toHaveBeenCalledWith('/painel');
  });

  it('se a leitura falhar, fica como está', async () => {
    responder(TUDO);
    await ate();
    const conferindo = escopo.aposGravar('joao');
    http.expectOne(MEU).flush({ message: 'O RM não respondeu.' }, { status: 502, statusText: 'Bad Gateway' });
    await conferindo;
    await router.navigateByUrl('/painel');
    expect(abrirDoZero).not.toHaveBeenCalled();
  });

  it('outro login começa do zero: a restrição dele é a nova base', async () => {
    responder(TUDO);
    await ate();
    currentUser.set(usuario('maria'));
    TestBed.tick();
    responder(SO_CASJ);
    await ate();
    await router.navigateByUrl('/painel');
    expect(abrirDoZero).not.toHaveBeenCalled();
  });

  it('a assinatura não muda com a ordem, nem com maiúsculas', () => {
    responder(TUDO); // a leitura do login, que o beforeEach dispara
    const a = assinaturaDe({
      restrito: true,
      filiais: [
        { codFilial: 6, series: [] },
        { codFilial: 2, series: [{ codCurso: '2', codHabilitacao: '6' }, { codCurso: '2', codHabilitacao: '1' }] },
      ],
    });
    const b = assinaturaDe({
      restrito: true,
      filiais: [
        { codFilial: 2, series: [{ codCurso: '2', codHabilitacao: '1' }, { codCurso: '2', codHabilitacao: '6' }] },
        { codFilial: 6, series: [] },
      ],
    });
    expect(a).toBe(b);
    expect(assinaturaDe(TUDO)).toBe('tudo');
    expect(assinaturaDe(SO_CASJ)).not.toBe('tudo');
  });
});
