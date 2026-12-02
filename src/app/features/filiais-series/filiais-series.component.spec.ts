import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { ColaboradorEscopo, FilialOpcao, OpcoesEscopo, SerieOpcao } from '../../core/services/escopo.service';
import { EscopoDoUsuarioService } from '../../core/services/escopo-do-usuario.service';
import { MinhasPermissoesService } from '../../core/services/minhas-permissoes.service';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmDialogService } from '../../shared/ui/confirm-dialog/confirm-dialog.service';
import {
  FiliaisSeriesComponent,
  SeriesDoCurso,
  filiaisDo,
  marcarSeries,
  rascunhoDe,
  resumoDasSeries,
  seriesForaDaLista,
} from './filiais-series.component';

const API = `${environment.apiUrl}/escopo`;

const serie = (codCurso: string, codHabilitacao: string, nome: string): SerieOpcao => ({ codCurso, codHabilitacao, nome });

/** Como a API.PERM.SERIES: o Fundamental (curso 2) com séries em dois segmentos. */
const CASJ: FilialOpcao = {
  codFilial: 2,
  nome: 'CASJ - UNIDADE I',
  segmentos: [
    { nome: 'Anos Iniciais', series: [serie('2', '1', '1º Ano'), serie('2', '2', '2º Ano')] },
    { nome: 'Anos Finais', series: [serie('2', '6', '6º Ano')] },
  ],
};
const LICEU: FilialOpcao = { codFilial: 3, nome: 'LICEU', segmentos: [{ nome: 'Ensino Médio', series: [serie('3', '1', '1ª Série')] }] };
const OPCOES: OpcoesEscopo = { filiais: [CASJ, LICEU] };
const [PRIMEIRO, SEGUNDO] = CASJ.segmentos[0].series;
const SEXTO = CASJ.segmentos[1].series[0];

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

  it('resumo: segmentos inteiros pelo nome e as séries soltas pela quantidade', () => {
    const cursos = (...pares: [string, SeriesDoCurso][]) => new Map(pares);
    expect(resumoDasSeries(CASJ, cursos(['2', new Set(['1', '2'])]))).toBe('Anos Iniciais');
    expect(resumoDasSeries(CASJ, cursos(['2', 'todas']))).toBe('Anos Iniciais e Anos Finais');
    expect(resumoDasSeries(CASJ, cursos(['2', new Set(['1', '6'])]))).toBe('Anos Finais e 1 série');
    expect(resumoDasSeries(CASJ, cursos(['2', new Set(['1'])]), 1)).toBe('2 séries');
  });

  it('o Fundamental em dois segmentos: marcar os dois vira o curso inteiro; tirar uma série volta às outras', () => {
    const cursos = new Map<string, SeriesDoCurso>();
    marcarSeries(cursos, CASJ, CASJ.segmentos[0].series, true);
    expect(cursos.get('2')).toEqual(new Set(['1', '2']));
    marcarSeries(cursos, CASJ, CASJ.segmentos[1].series, true);
    expect(cursos.get('2')).toBe('todas');
    marcarSeries(cursos, CASJ, [SEGUNDO], false);
    expect(cursos.get('2')).toEqual(new Set(['1', '6']));
    marcarSeries(cursos, CASJ, [PRIMEIRO, SEXTO], false);
    expect(cursos.has('2')).toBe(false);
  });

  it('o que está gravado e a consulta não traz para a unidade fica à parte, com o nome gravado', () => {
    const cursos = new Map<string, SeriesDoCurso>([
      ['2', new Set(['1', '9'])],
      ['11', 'todas'],
    ]);
    expect(
      seriesForaDaLista(CASJ, cursos, [{ codCurso: '11', codHabilitacao: null, curso: 'Educação Infantil' }]).map((s) => s.nome),
    ).toEqual(['Curso 2 · série 9', 'Educação Infantil (todas as séries)']);
    expect(seriesForaDaLista(CASJ, new Map([['2', 'todas']]))).toEqual([]);
  });
});

describe('FiliaisSeriesComponent', () => {
  let fixture: ComponentFixture<FiliaisSeriesComponent>;
  let http: HttpTestingController;
  let podeAlterar: boolean;
  let toast: { success: ReturnType<typeof vi.fn>; danger: ReturnType<typeof vi.fn> };
  const escopoDoUsuario = { aposGravar: vi.fn(async () => undefined) };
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
        { provide: EscopoDoUsuarioService, useValue: escopoDoUsuario },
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
    escopoDoUsuario.aposGravar.mockClear();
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
    tela().marcarSerie(CASJ, SEGUNDO, false);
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
    // Se for a de quem está logado, as outras telas passam a valer a nova (o serviço confere).
    expect(escopoDoUsuario.aposGravar).toHaveBeenCalledWith('joao');
  });

  it('desmarcar uma série de um curso inteiro deixa as outras; marcar todas volta a ser o curso inteiro', async () => {
    await abrir([{ codUsuario: 'joao', nome: 'JOÃO', filiais: [{ codFilial: 2, series: [{ codCurso: '2', codHabilitacao: null }] }] }]);
    await tela().escolher('joao');
    const [iniciais, finais] = CASJ.segmentos;
    expect(tela().segmentoInteiro(CASJ, iniciais)).toBe(true);
    expect(tela().segmentoInteiro(CASJ, finais)).toBe(true);

    tela().marcarSerie(CASJ, SEXTO, false);
    expect(tela().segmentoInteiro(CASJ, finais)).toBe(false);
    expect(tela().segmentoInteiro(CASJ, iniciais)).toBe(true);
    expect(filiaisDo(tela().rascunho())[0].series.map((s) => s.codHabilitacao)).toEqual(['1', '2']);

    tela().marcarSegmento(CASJ, finais, true);
    expect(tela().mudou()).toBe(false);
  });

  it('mostra cada unidade da consulta com os segmentos dela', async () => {
    await abrir();
    await tela().escolher('joao');
    fixture.detectChanges();
    const texto = (e: Element | null) => e?.textContent?.replace(/\s+/g, ' ').trim();
    expect([...el().querySelectorAll('.fs-filial-linha saea-checkbox')].map(texto)).toEqual(['CASJ - UNIDADE I', 'LICEU']);
    const casj = el().querySelector('.fs-filial--marcada')!;
    expect([...casj.querySelectorAll('.fs-curso-linha saea-checkbox')].map(texto)).toEqual(['Anos Iniciais', 'Anos Finais']);
    expect(texto(casj.querySelector('.fs-filial-resumo'))).toBe('Anos Iniciais');
    expect(casj.querySelector('.fs-fora-titulo')).toBeNull();
  });

  it('unidade e série gravadas fora da consulta aparecem à parte e dá para tirar', async () => {
    await abrir([
      {
        codUsuario: 'joao',
        nome: 'JOÃO',
        filiais: [
          { codFilial: 2, series: [{ codCurso: '2', codHabilitacao: '1' }, { codCurso: '11', codHabilitacao: null, curso: 'Educação Infantil' }] },
          { codFilial: 9, series: [] },
        ],
      },
    ]);
    await tela().escolher('joao');
    fixture.detectChanges();
    const texto = (e: Element | null) => e?.textContent?.replace(/\s+/g, ' ').trim();
    expect([...el().querySelectorAll('.fs-filial-linha saea-checkbox')].map(texto)).toEqual(['CASJ - UNIDADE I', 'LICEU', 'Filial 9']);
    expect(texto(el().querySelector('.fs-fora-titulo'))).toBe('Gravadas, mas fora da lista desta unidade no RM');
    expect([...el().querySelectorAll('.fs-curso--fora saea-checkbox')].map(texto)).toEqual(['Educação Infantil (todas as séries)']);
    expect(texto(el().querySelector('.fs-sem-series'))).toContain('vale para a unidade inteira');

    const [fora] = tela().foraDaLista(CASJ);
    tela().tirarForaDaLista(2, fora, false);
    tela().marcarFilial(9, false);
    fixture.detectChanges();
    expect(el().querySelector('.fs-curso--fora')).toBeNull();
    expect(filiaisDo(tela().rascunho())).toEqual([{ codFilial: 2, series: [{ codCurso: '2', codHabilitacao: '1' }] }]);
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
    expect(escopoDoUsuario.aposGravar).toHaveBeenCalledWith('joao');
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
        { provide: EscopoDoUsuarioService, useValue: escopoDoUsuario },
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
