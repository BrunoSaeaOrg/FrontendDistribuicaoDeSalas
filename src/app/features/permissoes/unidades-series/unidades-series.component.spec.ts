import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import { FilialEscopo, FilialOpcao, OpcoesEscopo, SerieOpcao } from '../../../core/services/escopo.service';
import { EscopoDoUsuarioService } from '../../../core/services/escopo-do-usuario.service';
import { ToastService } from '../../../core/services/toast.service';
import { ConfirmDialogService } from '../../../shared/ui/confirm-dialog/confirm-dialog.service';
import {
  SEM_RESTRICAO,
  SeriesDoCurso,
  UnidadesSalvas,
  UnidadesSeriesComponent,
  filiaisDo,
  marcarSeries,
  rascunhoDe,
  resumoDasSeries,
  seriesForaDaLista,
} from './unidades-series.component';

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
const OPCOES: OpcoesEscopo = {
  filiais: [CASJ, LICEU],
  unidades: [
    { codFilial: 1, nome: 'SAEA' },
    { codFilial: 2, nome: 'CASJ - UNIDADE I' },
    { codFilial: 3, nome: 'LICEU' },
  ],
};
const [PRIMEIRO, SEGUNDO] = CASJ.segmentos[0].series;
const SEXTO = CASJ.segmentos[1].series[0];

const JOAO = { codUsuario: 'joao', nome: 'JOÃO DA SILVA' };
const DO_JOAO: FilialEscopo[] = [{ codFilial: 2, series: [{ codCurso: '2', codHabilitacao: '1' }, { codCurso: '2', codHabilitacao: '2' }] }];

describe('Unidades e séries: rascunho', () => {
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

describe('UnidadesSeriesComponent', () => {
  let fixture: ComponentFixture<UnidadesSeriesComponent>;
  let http: HttpTestingController;
  let toast: { success: ReturnType<typeof vi.fn>; danger: ReturnType<typeof vi.fn> };
  let confirmar: ReturnType<typeof vi.fn>;
  let salvos: UnidadesSalvas[];
  let falhas: string[];
  const escopoDoUsuario = { aposGravar: vi.fn(async () => undefined) };
  const painel = () => fixture.componentInstance as any;
  const el = () => fixture.nativeElement as HTMLElement;
  const texto = (e: Element | null) => e?.textContent?.replace(/\s+/g, ' ').trim();

  function abrir(gravado: readonly FilialEscopo[] = DO_JOAO, podeEditar = true, usuario = JOAO): void {
    TestBed.configureTestingModule({
      imports: [UnidadesSeriesComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ToastService, useValue: toast },
        { provide: ConfirmDialogService, useValue: { confirm: confirmar } },
        { provide: EscopoDoUsuarioService, useValue: escopoDoUsuario },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(UnidadesSeriesComponent);
    fixture.componentRef.setInput('usuario', usuario);
    fixture.componentRef.setInput('opcoes', OPCOES);
    fixture.componentRef.setInput('gravado', gravado);
    fixture.componentRef.setInput('podeEditar', podeEditar);
    fixture.componentInstance.salvo.subscribe((s) => salvos.push(s));
    fixture.componentInstance.falhou.subscribe((c) => falhas.push(c));
    fixture.detectChanges();
  }

  beforeEach(() => {
    toast = { success: vi.fn(), danger: vi.fn() };
    confirmar = vi.fn(async () => true);
    salvos = [];
    falhas = [];
    escopoDoUsuario.aposGravar.mockClear();
  });

  afterEach(() => http.verify());

  it('abre com as unidades e séries gravadas e grava a mudança de uma vez', async () => {
    abrir();
    expect(painel().marcada(2)).toBe(true);
    expect(painel().marcada(3)).toBe(false);
    expect(painel().mudou()).toBe(false);
    expect(el().querySelector('.us-pendente')).toBeNull();

    // Tira o 2º ano da unidade 2 e põe o LICEU inteiro.
    painel().marcarSerie(CASJ, SEGUNDO, false);
    painel().marcarFilial(3, true);
    fixture.detectChanges();
    expect(painel().mudou()).toBe(true);
    expect(texto(el().querySelector('.us-pendente'))).toBe('Mudanças não salvas');

    const salvando = painel().salvar();
    const pedido = http.expectOne(`${API}/colaboradores/joao`);
    expect(pedido.request.method).toBe('PUT');
    expect(pedido.request.body).toEqual({
      filiais: [
        { codFilial: 2, series: [{ codCurso: '2', codHabilitacao: '1' }] },
        { codFilial: 3, series: [] },
      ],
    });
    const gravado = { ...JOAO, filiais: pedido.request.body.filiais };
    pedido.flush(gravado);
    await salvando;

    // A tela Permissões recebe o que o RM gravou e devolve como o novo gravado.
    expect(salvos).toEqual([{ codUsuario: 'joao', colaborador: gravado }]);
    fixture.componentRef.setInput('gravado', gravado.filiais);
    fixture.detectChanges();
    expect(painel().mudou()).toBe(false);
    expect(toast.success).toHaveBeenCalled();
    // Se for a de quem está logado, as outras telas passam a valer a nova (o serviço confere).
    expect(escopoDoUsuario.aposGravar).toHaveBeenCalledWith('joao');
  });

  it('desmarcar uma série de um curso inteiro deixa as outras; marcar todas volta a ser o curso inteiro', () => {
    abrir([{ codFilial: 2, series: [{ codCurso: '2', codHabilitacao: null }] }]);
    const [iniciais, finais] = CASJ.segmentos;
    expect(painel().segmentoInteiro(CASJ, iniciais)).toBe(true);
    expect(painel().segmentoInteiro(CASJ, finais)).toBe(true);

    painel().marcarSerie(CASJ, SEXTO, false);
    expect(painel().segmentoInteiro(CASJ, finais)).toBe(false);
    expect(painel().segmentoInteiro(CASJ, iniciais)).toBe(true);
    expect(filiaisDo(painel().rascunho())[0].series.map((s) => s.codHabilitacao)).toEqual(['1', '2']);

    painel().marcarSegmento(CASJ, finais, true);
    expect(painel().mudou()).toBe(false);
  });

  it('mostra cada unidade da consulta com os segmentos dela', () => {
    abrir();
    expect([...el().querySelectorAll('.us-filial-linha saea-checkbox')].map(texto)).toEqual(['CASJ - UNIDADE I', 'LICEU']);
    const casj = el().querySelector('.us-filial--marcada')!;
    expect([...casj.querySelectorAll('.us-curso-linha saea-checkbox')].map(texto)).toEqual(['Anos Iniciais', 'Anos Finais']);
    expect(texto(casj.querySelector('.us-filial-resumo'))).toBe('Anos Iniciais');
    expect(casj.querySelector('.us-fora-titulo')).toBeNull();
  });

  it('unidade e série gravadas fora da consulta aparecem à parte e dá para tirar', () => {
    abrir([
      { codFilial: 2, series: [{ codCurso: '2', codHabilitacao: '1' }, { codCurso: '11', codHabilitacao: null, curso: 'Educação Infantil' }] },
      { codFilial: 9, series: [] },
    ]);
    expect([...el().querySelectorAll('.us-filial-linha saea-checkbox')].map(texto)).toEqual(['CASJ - UNIDADE I', 'LICEU', 'Filial 9']);
    expect(texto(el().querySelector('.us-fora-titulo'))).toBe('Gravadas, mas fora da lista desta unidade no RM');
    expect([...el().querySelectorAll('.us-curso--fora saea-checkbox')].map(texto)).toEqual(['Educação Infantil (todas as séries)']);
    expect(texto(el().querySelector('.us-sem-series'))).toContain('vale para a unidade inteira');

    const [fora] = painel().foraDaLista(CASJ);
    painel().tirarForaDaLista(2, fora, false);
    painel().marcarFilial(9, false);
    fixture.detectChanges();
    expect(el().querySelector('.us-curso--fora')).toBeNull();
    expect(filiaisDo(painel().rascunho())).toEqual([{ codFilial: 2, series: [{ codCurso: '2', codHabilitacao: '1' }] }]);
  });

  it('quem não tem restrição começa sem nada marcado e grava a primeira', async () => {
    abrir(SEM_RESTRICAO, true, { codUsuario: 'maria', nome: 'MARIA SOUZA' });
    expect(painel().temRestricaoGravada()).toBe(false);
    expect(el().querySelector('.us-filial--marcada')).toBeNull();
    // Sem restrição gravada, não há o que tirar.
    expect(texto(el().querySelector('.us-acoes'))).toContain('Salvar unidades');
    expect(texto(el().querySelector('.us-acoes'))).not.toContain('Tirar a restrição');

    painel().marcarFilial(3, true);
    const salvando = painel().salvar();
    const pedido = http.expectOne(`${API}/colaboradores/maria`);
    expect(pedido.request.body).toEqual({ filiais: [{ codFilial: 3, series: [] }] });
    pedido.flush({ codUsuario: 'maria', nome: 'MARIA SOUZA', filiais: [{ codFilial: 3, series: [] }] });
    await salvando;

    expect(salvos.map((s) => s.colaborador?.codUsuario)).toEqual(['maria']);
  });

  it('trocar de usuário volta ao gravado do novo; o gravado de outro igual não apaga o que está marcado', () => {
    abrir(SEM_RESTRICAO);
    painel().marcarFilial(3, true);
    // A tela Permissões releu o usuário (mesmo login, outro objeto): o rascunho fica.
    fixture.componentRef.setInput('usuario', { ...JOAO });
    fixture.detectChanges();
    expect(painel().marcada(3)).toBe(true);

    fixture.componentRef.setInput('usuario', { codUsuario: 'maria', nome: 'MARIA' });
    fixture.detectChanges();
    expect(painel().marcada(3)).toBe(false);
  });

  it('antes de trocar de usuário com mudanças, pergunta; descartando, volta ao gravado', async () => {
    abrir();
    expect(await painel().podeSair()).toBe(true);
    expect(confirmar).not.toHaveBeenCalled();

    painel().marcarFilial(3, true);
    confirmar.mockResolvedValueOnce(false);
    expect(await painel().podeSair()).toBe(false);
    expect(painel().marcada(3)).toBe(true);

    expect(await painel().podeSair()).toBe(true);
    expect(painel().mudou()).toBe(false);
  });

  it('tirar a restrição apaga e ele volta a ver tudo', async () => {
    abrir();

    const tirando = painel().tirarRestricao();
    // Depois da confirmação (assíncrona), sai o DELETE.
    const pedido = await vi.waitFor(() => http.expectOne(`${API}/colaboradores/joao`));
    expect(pedido.request.method).toBe('DELETE');
    pedido.flush(null, { status: 204, statusText: 'No Content' });
    await tirando;

    expect(salvos).toEqual([{ codUsuario: 'joao', colaborador: null }]);
    expect(escopoDoUsuario.aposGravar).toHaveBeenCalledWith('joao');
  });

  it('desmarcar tudo e salvar também tira a restrição', async () => {
    abrir();
    painel().marcarFilial(2, false);

    const salvando = painel().salvar();
    const pedido = await vi.waitFor(() => http.expectOne(`${API}/colaboradores/joao`));
    expect(pedido.request.method).toBe('DELETE');
    pedido.flush(null, { status: 204, statusText: 'No Content' });
    await salvando;

    expect(salvos).toEqual([{ codUsuario: 'joao', colaborador: null }]);
  });

  it('erro ao gravar avisa e pede para a tela reler do RM', async () => {
    abrir();
    painel().marcarFilial(3, true);

    const salvando = painel().salvar();
    http.expectOne(`${API}/colaboradores/joao`).flush({ message: 'O RM não respondeu.' }, { status: 502, statusText: 'Bad Gateway' });
    await salvando;

    expect(toast.danger).toHaveBeenCalledWith('Não foi possível salvar', 'O RM não respondeu.');
    expect(falhas).toEqual(['joao']);
    expect(salvos).toEqual([]);
  });

  it('só com Ver: sem os botões de gravar, e as caixas travadas', () => {
    abrir(DO_JOAO, false);

    expect(el().querySelector('.us-acoes')).toBeNull();
    expect(el().querySelector('.us-dica--leitura')).not.toBeNull();
    const caixas = [...el().querySelectorAll<HTMLInputElement>('.us-filiais input[type="checkbox"]')];
    expect(caixas.length).toBeGreaterThan(0);
    expect(caixas.every((c) => c.disabled)).toBe(true);
  });
});
