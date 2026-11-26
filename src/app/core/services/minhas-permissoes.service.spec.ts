import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { MinhasPermissoesService } from './minhas-permissoes.service';

describe('MinhasPermissoesService', () => {
  const URL = `${environment.apiUrl}/permissoes/minhas`;
  const usuario = signal<{ id: string } | null>(null);
  let servico: MinhasPermissoesService;
  let http: HttpTestingController;

  beforeEach(() => {
    usuario.set(null);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { currentUser: usuario } },
      ],
    });
    servico = TestBed.inject(MinhasPermissoesService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function entrar(id: string): void {
    usuario.set({ id });
    TestBed.tick();
  }

  it('sem login não pergunta nada; no login lê o que a pessoa pode', () => {
    TestBed.tick();
    http.expectNone(URL);
    expect(servico.carregadas()).toBe(false);
    expect(servico.podeVerPermissoes()).toBe(false);

    entrar('45497432808');
    expect(servico.carregadas()).toBe(false);
    http.expectOne(URL).flush({
      codUsuario: '45497432808',
      permissoes: [
        { rota: 'permissoes', tipoAcessoId: 1, filiais: null, cursos: null },
        { rota: 'enturmacao', tipoAcessoId: 3, filiais: [2], cursos: null },
      ],
      negados: [],
    });
    expect(servico.carregadas()).toBe(true);
    expect(servico.podeVerPermissoes()).toBe(true);
    expect(servico.pode('/enturmacao', 3)).toBe(true);
    expect(servico.pode('enturmacao', 4)).toBe(false);

    usuario.set(null);
    TestBed.tick();
    expect(servico.carregadas()).toBe(false);
    expect(servico.podeVerPermissoes()).toBe(false);
  });

  it('renovar o token (mesmo login, outro objeto) não relê', () => {
    entrar('joao');
    http.expectOne(URL).flush({ permissoes: [], negados: [] });
    usuario.set({ id: 'joao' });
    TestBed.tick();
    http.expectNone(URL);
    expect(servico.carregadas()).toBe(true);
  });

  it('a tela só some com Ver negado; Permissões precisa de Ver permitido', () => {
    entrar('joao');
    http.expectOne(URL).flush({
      permissoes: [{ rota: 'planta', tipoAcessoId: 1, filiais: null }],
      negados: [
        { rota: 'regras', tipoAcessoId: 1 },
        { rota: 'turmas', tipoAcessoId: 3 },
      ],
    });
    expect(servico.podeVerTela('painel')).toBe(true); // sem regra: como antes
    expect(servico.podeVerTela('planta')).toBe(true);
    expect(servico.podeVerTela('/regras')).toBe(false);
    expect(servico.podeVerTela('turmas')).toBe(true); // negado só o Alterar
    expect(servico.nega('turmas', 3)).toBe(true);
    expect(servico.podeVerTela('permissoes')).toBe(false);
  });

  it('se a primeira leitura falhar, fica sem nenhuma permissão e sem nenhum Nega', () => {
    entrar('joao');
    http.expectOne(URL).flush({ message: 'O RM não respondeu.' }, { status: 502, statusText: 'Bad Gateway' });
    expect(servico.carregadas()).toBe(true);
    expect(servico.permissoes()).toEqual([]);
    expect(servico.podeVerPermissoes()).toBe(false);
    expect(servico.podeVerTela('painel')).toBe(true);
  });

  it('atualizar relê sem limpar antes; se falhar, fica como estava', async () => {
    entrar('joao');
    http.expectOne(URL).flush({
      permissoes: [{ rota: 'permissoes', tipoAcessoId: 1, filiais: null }],
      negados: [{ rota: 'regras', tipoAcessoId: 1 }],
    });

    const relida = servico.atualizar();
    expect(servico.podeVerPermissoes()).toBe(true); // não pisca enquanto relê
    http.expectOne(URL).flush({ permissoes: [], negados: [{ rota: 'painel', tipoAcessoId: 1 }] });
    await relida;
    expect(servico.podeVerPermissoes()).toBe(false);
    expect(servico.podeVerTela('regras')).toBe(true);
    expect(servico.podeVerTela('painel')).toBe(false);

    const falha = servico.atualizar();
    http.expectOne(URL).flush({ message: 'erro' }, { status: 500, statusText: 'Server Error' });
    await falha;
    expect(servico.podeVerTela('painel')).toBe(false);
  });

  it('a leitura de quem já saiu não vale para quem entrou depois', () => {
    entrar('joao');
    const doJoao = http.expectOne(URL);
    entrar('maria');
    expect(doJoao.cancelled).toBe(true);
    http.expectOne(URL).flush({ permissoes: [{ rota: 'permissoes', tipoAcessoId: 1, filiais: null }], negados: [] });
    expect(servico.podeVerPermissoes()).toBe(true);
  });
});
