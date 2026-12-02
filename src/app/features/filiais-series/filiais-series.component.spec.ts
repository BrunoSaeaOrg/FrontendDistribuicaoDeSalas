import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { ColaboradorEscopo, OpcoesEscopo } from '../../core/services/escopo.service';
import { MinhasPermissoesService } from '../../core/services/minhas-permissoes.service';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmDialogService } from '../../shared/ui/confirm-dialog/confirm-dialog.service';
import { FiliaisSeriesComponent, filiaisDo, rascunhoDe, resumoDasSeries } from './filiais-series.component';

const API = `${environment.apiUrl}/escopo`;

const OPCOES: OpcoesEscopo = {
  filiais: [
    { codFilial: 2, nome: 'CASJ - UNIDADE I' },
    { codFilial: 3, nome: 'LICEU' },
  ],
  cursos: [
    {
      codCurso: '2',
      nome: 'Ensino Fundamental',
      series: [
        { codHabilitacao: '1', nome: '1º Ano' },
        { codHabilitacao: '2', nome: '2º Ano' },
        { codHabilitacao: '3', nome: '3º Ano' },
      ],
    },
    { codCurso: '3', nome: 'Ensino Médio', series: [{ codHabilitacao: '1', nome: '1ª Série' }] },
  ],
};

const JOAO: ColaboradorEscopo = {
  codUsuario: 'joao',
  nome: 'JOÃO DA SILVA',
  filiais: [{ codFilial: 2, series: [{ codCurso: '2', codHabilitacao: '1' }, { codCurso: '2', codHabilitacao: '2' }] }],
};

describe('Filiais e séries: rascunho', () => {
  it('ida e volta: o que a API manda é o que a tela grava', () => {
    const filiais = [
      { codFilial: 2, series: [{ codCurso: '2', codHabilitacao: '1' }, { codCurso: '3', codHabilitacao: null }] },
      { codFilial: 3, series: [] },
    ];
    expect(filiaisDo(rascunhoDe(filiais))).toEqual(filiais);
  });

  it('curso inteiro cobre as séries dele', () => {
    const r = rascunhoDe([{ codFilial: 2, series: [{ codCurso: '2', codHabilitacao: '1' }, { codCurso: '2', codHabilitacao: null }] }]);
    expect(filiaisDo(r)).toEqual([{ codFilial: 2, series: [{ codCurso: '2', codHabilitacao: null }] }]);
  });

  it('resumo: cursos inteiros pelo nome e as séries soltas pela quantidade', () => {
    expect(resumoDasSeries([['3', 'todas'], ['2', new Set(['1', '2'])]], OPCOES.cursos)).toBe('Ensino Médio e 2 séries');
    expect(resumoDasSeries([['2', new Set(['1'])]], OPCOES.cursos)).toBe('1 série');
  });
});

describe('FiliaisSeriesComponent', () => {
  let fixture: ComponentFixture<FiliaisSeriesComponent>;
  let http: HttpTestingController;
  let podeAlterar: boolean;
  let toast: { success: ReturnType<typeof vi.fn>; danger: ReturnType<typeof vi.fn> };
  const tela = () => fixture.componentInstance as any;
  const el = () => fixture.nativeElement as HTMLElement;

  async function abrir(colaboradores: ColaboradorEscopo[] = [JOAO]): Promise<void> {
    TestBed.configureTestingModule({
      imports: [FiliaisSeriesComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: MinhasPermissoesService,
          useValue: { pode: (_rota: string, tipo: number) => tipo === 1 || podeAlterar, podeVerPermissoes: () => true },
        },
        { provide: ToastService, useValue: toast },
        { provide: ConfirmDialogService, useValue: { confirm: vi.fn(async () => true) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(FiliaisSeriesComponent);
    fixture.detectChanges();
    http.expectOne(`${API}/colaboradores`).flush(colaboradores);
    http.expectOne(`${API}/opcoes`).flush(OPCOES);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    podeAlterar = true;
    toast = { success: vi.fn(), danger: vi.fn() };
  });

  afterEach(() => http.verify());

  it('lista quem tem a restrição, com as unidades', async () => {
    await abrir();
    const itens = [...el().querySelectorAll('.fs-colaborador')].map((b) => [
      b.querySelector('.fs-colaborador-nome')?.textContent?.trim(),
      b.querySelector('.fs-colaborador-detalhe')?.textContent?.trim(),
    ]);
    expect(itens).toEqual([['JOÃO DA SILVA', 'joao · CASJ - UNIDADE I · só algumas séries']]);
  });

  it('abre o colaborador com as unidades e séries dele e grava a mudança', async () => {
    await abrir();
    await tela().escolher('joao');
    fixture.detectChanges();
    expect(tela().marcada(2)).toBe(true);
    expect(tela().marcada(3)).toBe(false);
    expect(tela().mudou()).toBe(false);

    // Tira o 2º ano da unidade 2 e põe o LICEU inteiro.
    tela().marcarSerie(2, OPCOES.cursos[0], '2', false);
    tela().marcarFilial(3, true);
    expect(tela().mudou()).toBe(true);

    const salvando = tela().salvar();
    const pedido = http.expectOne(`${API}/colaboradores/joao`);
    expect(pedido.request.method).toBe('PUT');
    expect(pedido.request.body).toEqual({
      filiais: [
        { codFilial: 2, series: [{ codCurso: '2', codHabilitacao: '1' }] },
        { codFilial: 3, series: [] },
      ],
    });
    pedido.flush({ ...JOAO, filiais: pedido.request.body.filiais });
    await salvando;

    expect(tela().mudou()).toBe(false);
    expect(toast.success).toHaveBeenCalled();
  });

  it('desmarcar uma série de um curso inteiro deixa as outras; marcar todas volta a ser o curso inteiro', async () => {
    await abrir([{ codUsuario: 'joao', nome: 'JOÃO', filiais: [{ codFilial: 2, series: [{ codCurso: '2', codHabilitacao: null }] }] }]);
    await tela().escolher('joao');
    const fundamental = OPCOES.cursos[0];

    tela().marcarSerie(2, fundamental, '3', false);
    expect(tela().cursoInteiro(2, fundamental)).toBe(false);
    expect(tela().cursoEmParte(2, fundamental)).toBe(true);
    expect(filiaisDo(tela().rascunho())[0].series.map((s) => s.codHabilitacao)).toEqual(['1', '2']);

    tela().marcarSerie(2, fundamental, '3', true);
    expect(tela().cursoInteiro(2, fundamental)).toBe(true);
    expect(tela().mudou()).toBe(false);
  });

  it('busca outro colaborador pelo login e grava a primeira restrição dele', async () => {
    await abrir([]);
    tela().login.set('maria');
    const buscando = tela().buscar();
    // A busca pergunta antes se há mudança por gravar (assíncrono): o GET sai logo depois.
    (await vi.waitFor(() => http.expectOne(`${environment.apiUrl}/permissoes/usuarios/maria`))).flush({ codUsuario: 'maria', nome: 'MARIA SOUZA' });
    await buscando;
    fixture.detectChanges();

    expect(tela().atual()?.nome).toBe('MARIA SOUZA');
    expect(tela().temRestricaoGravada()).toBe(false);

    tela().marcarFilial(3, true);
    const salvando = tela().salvar();
    const pedido = http.expectOne(`${API}/colaboradores/maria`);
    expect(pedido.request.body).toEqual({ filiais: [{ codFilial: 3, series: [] }] });
    pedido.flush({ codUsuario: 'maria', nome: 'MARIA SOUZA', filiais: [{ codFilial: 3, series: [] }] });
    await salvando;

    expect(tela().colaboradores().map((c: ColaboradorEscopo) => c.codUsuario)).toEqual(['maria']);
  });

  it('login que não existe no RM avisa e não abre ninguém', async () => {
    await abrir([]);
    tela().login.set('ninguem');
    const buscando = tela().buscar();
    (await vi.waitFor(() => http.expectOne(`${environment.apiUrl}/permissoes/usuarios/ninguem`))).flush(
      { message: 'não existe' },
      { status: 404, statusText: 'Not Found' },
    );
    await buscando;

    expect(tela().erroBusca()).toContain('ninguem');
    expect(tela().atual()).toBeNull();
  });

  it('tirar a restrição apaga e ele volta a ver tudo', async () => {
    await abrir();
    await tela().escolher('joao');

    const tirando = tela().tirarRestricao();
    // Depois da confirmação (assíncrona), sai o DELETE.
    const pedido = await vi.waitFor(() => http.expectOne(`${API}/colaboradores/joao`));
    expect(pedido.request.method).toBe('DELETE');
    pedido.flush(null, { status: 204, statusText: 'No Content' });
    await tirando;

    expect(tela().colaboradores()).toEqual([]);
    expect(tela().temRestricaoGravada()).toBe(false);
  });

  it('só com Ver: sem a busca nem os botões de gravar, e as caixas travadas', async () => {
    podeAlterar = false;
    await abrir();
    await tela().escolher('joao');
    fixture.detectChanges();

    expect(el().querySelector('.fs-busca')).toBeNull();
    expect(el().querySelector('.fs-acoes')).toBeNull();
    expect(el().querySelector('.fs-dica--leitura')).not.toBeNull();
    const caixas = [...el().querySelectorAll<HTMLInputElement>('.fs-filiais input[type="checkbox"]')];
    expect(caixas.length).toBeGreaterThan(0);
    expect(caixas.every((c) => c.disabled)).toBe(true);
  });

  it('erro ao ler mostra o aviso e deixa tentar de novo', async () => {
    TestBed.configureTestingModule({
      imports: [FiliaisSeriesComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MinhasPermissoesService, useValue: { pode: () => true, podeVerPermissoes: () => true } },
        { provide: ToastService, useValue: toast },
        { provide: ConfirmDialogService, useValue: { confirm: vi.fn(async () => true) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(FiliaisSeriesComponent);
    fixture.detectChanges();
    http.expectOne(`${API}/colaboradores`).flush({ message: 'O RM não respondeu.' }, { status: 502, statusText: 'Bad Gateway' });
    // O forkJoin desiste das opções quando a outra leitura falha.
    http.match(`${API}/opcoes`);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el().querySelector('.fs-erro')?.textContent).toContain('O RM não respondeu.');
  });
});
