import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  SaeaBadgeComponent,
  SaeaButtonComponent,
  SaeaCheckboxComponent,
  SaeaInputComponent,
} from '@sistemas-saea/saea-design-system';
import { firstValueFrom, forkJoin } from 'rxjs';
import {
  ColaboradorEscopo,
  EscopoService,
  FilialEscopo,
  FilialOpcao,
  OpcoesEscopo,
  SegmentoOpcao,
  SerieEscopo,
  SerieOpcao,
  mensagemDoErro,
} from '../../core/services/escopo.service';
import { EscopoDoUsuarioService } from '../../core/services/escopo-do-usuario.service';
import { MinhasPermissoesService, ROTA_PERMISSOES } from '../../core/services/minhas-permissoes.service';
import { ToastService } from '../../core/services/toast.service';
import { AlertComponent } from '../../shared/ui/alert/alert.component';
import { CardComponent } from '../../shared/ui/card/card.component';
import { CarregandoComponent } from '../../shared/ui/carregando/carregando.component';
import { ConfirmDialogService } from '../../shared/ui/confirm-dialog/confirm-dialog.service';
import { EmptyStateComponent } from '../../shared/ui/empty-state/empty-state.component';

/** As séries marcadas de um curso: 'todas' = o curso inteiro. */
export type SeriesDoCurso = 'todas' | ReadonlySet<string>;

/** O que está na tela: unidade → cursos marcados nela (nenhum = todas as séries da unidade). */
export type Rascunho = ReadonlyMap<number, ReadonlyMap<string, SeriesDoCurso>>;

/** A primeira leitura (os colaboradores e as séries vêm de consultas do RM): barra, não spinner. */
const ESTIMATIVA_LEITURA_MS = 4_000;
/** Cada linha gravada no RM (MD) leva perto disto. */
const MS_POR_GRAVACAO = 700;

/** O que a API devolve vira o rascunho da tela. */
export function rascunhoDe(filiais: readonly FilialEscopo[]): Rascunho {
  const rascunho = new Map<number, Map<string, SeriesDoCurso>>();
  for (const filial of filiais) {
    const cursos = rascunho.get(filial.codFilial) ?? new Map<string, SeriesDoCurso>();
    for (const serie of filial.series) {
      const atual = cursos.get(serie.codCurso);
      if (!serie.codHabilitacao || atual === 'todas') cursos.set(serie.codCurso, 'todas');
      else cursos.set(serie.codCurso, new Set([...(atual ?? []), serie.codHabilitacao]));
    }
    rascunho.set(filial.codFilial, cursos);
  }
  return rascunho;
}

/** O rascunho no formato do PUT, em ordem (para comparar e para gravar). */
export function filiaisDo(rascunho: Rascunho): FilialEscopo[] {
  return [...rascunho.entries()]
    .sort(([a], [b]) => a - b)
    .map(([codFilial, cursos]) => ({
      codFilial,
      series: [...cursos.entries()]
        .sort(([a], [b]) => a.localeCompare(b, 'pt-BR', { numeric: true }))
        .flatMap(([codCurso, series]): SerieEscopo[] =>
          series === 'todas'
            ? [{ codCurso, codHabilitacao: null }]
            : [...series].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })).map((codHabilitacao) => ({ codCurso, codHabilitacao })),
        ),
    }));
}

/**
 * Filiais e séries: o que cada colaborador vê no Distribuição. Quem não está na lista vê tudo, como antes.
 * Escolhe-se o colaborador, as unidades que ele vê e, em cada uma, as séries (nenhuma marcada = todas as da
 * unidade). O backend corta os dados por isso em todas as telas.
 *
 * As unidades e séries para marcar vêm da consulta API.PERM.SERIES: cada unidade só com as séries que tem,
 * agrupadas por segmento (Educação Infantil, Anos Iniciais, Anos Finais, Ensino Médio). O que se grava continua
 * sendo curso + série; a série gravada que não está na consulta aparece à parte, para dar para tirar.
 *
 * Fica no menu do avatar, ao lado de Permissões, para quem tem Ver nela; gravar pede Alterar. Por enquanto só
 * neste app (sem mudar a lib nem o RM): as regras ficam nas MDs de permissão, numa tela própria.
 */
@Component({
  selector: 'app-filiais-series',
  standalone: true,
  imports: [
    AlertComponent,
    CardComponent,
    CarregandoComponent,
    EmptyStateComponent,
    SaeaBadgeComponent,
    SaeaButtonComponent,
    SaeaCheckboxComponent,
    SaeaInputComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './filiais-series.component.html',
  styleUrl: './filiais-series.component.css',
})
export class FiliaisSeriesComponent {
  private readonly escopoService = inject(EscopoService);
  private readonly permissoes = inject(MinhasPermissoesService);
  private readonly toast = inject(ToastService);
  private readonly confirmar = inject(ConfirmDialogService);
  private readonly escopoDoUsuario = inject(EscopoDoUsuarioService);

  /** Gravar pede Alterar na tela de Permissões (o backend confere do mesmo jeito). */
  protected readonly podeEditar = computed(() => this.permissoes.pode(ROTA_PERMISSOES, 3));

  protected readonly lendo = signal(true);
  protected readonly erroLeitura = signal<string | null>(null);
  protected readonly opcoes = signal<OpcoesEscopo>({ filiais: [] });
  /** Os colaboradores com a restrição gravada no RM. */
  protected readonly colaboradores = signal<ColaboradorEscopo[]>([]);
  /** Achado pela busca e ainda sem restrição (some da lista se sair sem gravar). */
  protected readonly novo = signal<ColaboradorEscopo | null>(null);
  protected readonly selecionado = signal<string | null>(null);
  protected readonly rascunho = signal<Rascunho>(new Map());
  /** Os segmentos abertos (unidade|segmento), para ver as séries. */
  protected readonly abertos = signal<ReadonlySet<string>>(new Set());

  protected readonly login = signal('');
  protected readonly buscando = signal(false);
  protected readonly erroBusca = signal<string | null>(null);

  protected readonly gravando = signal<'salvar' | 'remover' | null>(null);
  protected readonly estimativaGravacao = signal(3_000);

  protected readonly estimativaLeitura = ESTIMATIVA_LEITURA_MS;

  /** A lista da esquerda: os gravados e o achado pela busca, por nome. */
  protected readonly lista = computed(() => {
    const novo = this.novo();
    const todos = [...this.colaboradores(), ...(novo && !this.colaboradores().some((c) => mesmo(c.codUsuario, novo.codUsuario)) ? [novo] : [])];
    return todos.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  });

  protected readonly atual = computed(() => {
    const cod = this.selecionado();
    return cod ? (this.lista().find((c) => mesmo(c.codUsuario, cod)) ?? null) : null;
  });

  /** O que está gravado para o selecionado (o novo ainda não tem nada). */
  private readonly gravado = computed(() => {
    const cod = this.selecionado();
    return cod ? (this.colaboradores().find((c) => mesmo(c.codUsuario, cod))?.filiais ?? []) : [];
  });

  protected readonly temRestricaoGravada = computed(() => this.gravado().length > 0);

  /** Mudou alguma coisa desde o que está gravado. */
  protected readonly mudou = computed(
    () => JSON.stringify(filiaisDo(this.rascunho())) !== JSON.stringify(filiaisDo(rascunhoDe(this.gravado()))),
  );

  protected readonly nomeDaFilial = computed(() => new Map(this.opcoes().filiais.map((f) => [f.codFilial, f.nome])));

  /**
   * As unidades da tela: as da consulta e, depois, as gravadas para quem está aberto que a consulta não traz
   * (sem séries para marcar; dá para ver e tirar).
   */
  protected readonly filiaisDaTela = computed<FilialOpcao[]>(() => {
    const opcoes = this.opcoes().filiais;
    const conhecidas = new Set(opcoes.map((f) => f.codFilial));
    const outras = [...new Set([...this.gravado().map((f) => f.codFilial), ...this.rascunho().keys()])]
      .filter((cod) => !conhecidas.has(cod))
      .sort((a, b) => a - b)
      .map((cod): FilialOpcao => ({ codFilial: cod, nome: `Filial ${cod}`, segmentos: [] }));
    return [...opcoes, ...outras];
  });

  constructor() {
    void this.carregar();
  }

  async carregar(): Promise<void> {
    this.lendo.set(true);
    this.erroLeitura.set(null);
    try {
      const { colaboradores, opcoes } = await firstValueFrom(
        forkJoin({ colaboradores: this.escopoService.colaboradores(), opcoes: this.escopoService.opcoes() }),
      );
      this.colaboradores.set(colaboradores);
      this.opcoes.set(opcoes);
      // Continua no mesmo colaborador ao recarregar (se ele ainda está na lista).
      const cod = this.selecionado();
      if (cod && !this.lista().some((c) => mesmo(c.codUsuario, cod))) this.selecionado.set(null);
      this.rascunho.set(rascunhoDe(this.gravado()));
    } catch (e) {
      this.erroLeitura.set(mensagemDoErro(e, 'Não foi possível carregar as filiais e séries. Tente de novo.'));
    } finally {
      this.lendo.set(false);
    }
  }

  // ── Colaborador ─────────────────────────────────────────────────────────

  async escolher(codUsuario: string): Promise<void> {
    if (this.selecionado() && mesmo(this.selecionado()!, codUsuario)) return;
    if (!(await this.podeSair())) return;
    this.selecionar(codUsuario);
  }

  private selecionar(codUsuario: string): void {
    // O achado pela busca que não foi gravado sai da lista quando se escolhe outro.
    const novo = this.novo();
    if (novo && !mesmo(novo.codUsuario, codUsuario)) this.novo.set(null);
    this.selecionado.set(codUsuario);
    this.rascunho.set(rascunhoDe(this.gravado()));
    this.abertos.set(new Set());
  }

  /** Acha o colaborador pelo login ou CPF e abre a restrição dele (vazia, se ainda não tem). */
  async buscar(evento?: Event): Promise<void> {
    evento?.preventDefault();
    const login = this.login().trim();
    if (!login || this.buscando()) return;
    const existente = this.lista().find((c) => mesmo(c.codUsuario, login));
    if (existente) {
      await this.escolher(existente.codUsuario);
      this.login.set('');
      return;
    }
    if (!(await this.podeSair())) return;
    this.buscando.set(true);
    this.erroBusca.set(null);
    try {
      const usuario = await firstValueFrom(this.escopoService.buscarUsuario(login));
      if (!usuario) {
        this.erroBusca.set(`Não achei "${login}" no RM. Confira o login ou o CPF.`);
        return;
      }
      const jaTem = this.colaboradores().find((c) => mesmo(c.codUsuario, usuario.codUsuario));
      if (!jaTem) this.novo.set({ codUsuario: usuario.codUsuario, nome: usuario.nome || usuario.codUsuario, filiais: [] });
      this.selecionar(usuario.codUsuario);
      this.login.set('');
    } catch (e) {
      this.erroBusca.set(mensagemDoErro(e, 'Não foi possível buscar agora. Tente de novo.'));
    } finally {
      this.buscando.set(false);
    }
  }

  /** Com mudanças não gravadas, pergunta antes de trocar de colaborador. */
  private async podeSair(): Promise<boolean> {
    if (!this.mudou()) return true;
    return this.confirmar.confirm({
      title: 'Descartar as mudanças?',
      description: `As filiais e séries de ${this.atual()?.nome ?? 'quem está aberto'} ainda não foram salvas.`,
      confirmLabel: 'Descartar',
      cancelLabel: 'Continuar editando',
      danger: true,
    });
  }

  // ── Unidades e séries ───────────────────────────────────────────────────

  protected marcada(codFilial: number): boolean {
    return this.rascunho().has(codFilial);
  }

  protected marcarFilial(codFilial: number, marcar: boolean): void {
    this.mudar((r) => (marcar ? r.set(codFilial, r.get(codFilial) ?? new Map()) : r.delete(codFilial)));
  }

  protected serieMarcada(codFilial: number, serie: SerieOpcao): boolean {
    return serieMarcada(this.rascunho().get(codFilial), serie);
  }

  protected segmentoInteiro(filial: FilialOpcao, segmento: SegmentoOpcao): boolean {
    const cursos = this.rascunho().get(filial.codFilial);
    return segmento.series.length > 0 && segmento.series.every((s) => serieMarcada(cursos, s));
  }

  protected segmentoEmParte(filial: FilialOpcao, segmento: SegmentoOpcao): boolean {
    const cursos = this.rascunho().get(filial.codFilial);
    const marcadas = segmento.series.filter((s) => serieMarcada(cursos, s)).length;
    return marcadas > 0 && marcadas < segmento.series.length;
  }

  /** Marca ou desmarca todas as séries do segmento. */
  protected marcarSegmento(filial: FilialOpcao, segmento: SegmentoOpcao, marcar: boolean): void {
    this.mudarCursos(filial.codFilial, (cursos) => marcarSeries(cursos, filial, segmento.series, marcar));
  }

  /** Desmarcar uma série de um curso inteiro deixa as outras; marcar todas as da unidade volta a ser o curso inteiro. */
  protected marcarSerie(filial: FilialOpcao, serie: SerieOpcao, marcar: boolean): void {
    this.mudarCursos(filial.codFilial, (cursos) => marcarSeries(cursos, filial, [serie], marcar));
  }

  /** As séries gravadas (ou no rascunho) que a consulta não traz para a unidade. */
  protected foraDaLista(filial: FilialOpcao): SerieForaDaLista[] {
    const gravadas = this.gravado().find((f) => f.codFilial === filial.codFilial)?.series ?? [];
    return seriesForaDaLista(filial, this.rascunho().get(filial.codFilial), gravadas);
  }

  /** Desmarcar uma série fora da lista a tira do rascunho (some de vez ao salvar). */
  protected tirarForaDaLista(codFilial: number, serie: SerieForaDaLista, marcado: boolean): void {
    if (marcado) return;
    this.mudarCursos(codFilial, (cursos) => {
      const atual = cursos.get(serie.codCurso);
      if (serie.codHabilitacao === null || atual === 'todas' || !atual) {
        cursos.delete(serie.codCurso);
        return;
      }
      const resto = new Set(atual);
      resto.delete(serie.codHabilitacao);
      if (resto.size === 0) cursos.delete(serie.codCurso);
      else cursos.set(serie.codCurso, resto);
    });
  }

  protected aberto(filial: FilialOpcao, segmento: SegmentoOpcao): boolean {
    return this.abertos().has(`${filial.codFilial}|${segmento.nome}`) || this.segmentoEmParte(filial, segmento);
  }

  protected abrirSegmento(filial: FilialOpcao, segmento: SegmentoOpcao): void {
    const chave = `${filial.codFilial}|${segmento.nome}`;
    const abertos = new Set(this.abertos());
    if (this.aberto(filial, segmento)) abertos.delete(chave);
    else abertos.add(chave);
    this.abertos.set(abertos);
  }

  /** "Todas as séries", "3 séries" ou "Anos Iniciais e 2 séries". */
  protected resumoDaFilial(filial: FilialOpcao): string {
    const cursos = this.rascunho().get(filial.codFilial);
    if (!cursos || cursos.size === 0) return 'Todas as séries';
    return resumoDasSeries(filial, cursos, this.foraDaLista(filial).length);
  }

  /** "2 unidades · todas as séries" (na lista da esquerda). */
  protected resumoDoColaborador(colaborador: ColaboradorEscopo): string {
    const filiais = colaborador.filiais;
    if (filiais.length === 0) return 'Sem restrição: vê tudo';
    const unidades = filiais.length === 1 ? (this.nomeDaFilial().get(filiais[0].codFilial) ?? `Filial ${filiais[0].codFilial}`) : `${filiais.length} unidades`;
    const todas = filiais.every((f) => f.series.length === 0);
    return `${unidades} · ${todas ? 'todas as séries' : 'só algumas séries'}`;
  }

  private mudar(fn: (r: Map<number, Map<string, SeriesDoCurso>>) => unknown): void {
    const copia = new Map([...this.rascunho().entries()].map(([f, c]) => [f, new Map(c)]));
    fn(copia);
    this.rascunho.set(copia);
  }

  private mudarCursos(codFilial: number, fn: (cursos: Map<string, SeriesDoCurso>) => unknown): void {
    this.mudar((r) => {
      const cursos = r.get(codFilial);
      if (cursos) fn(cursos);
    });
  }

  // ── Gravar ──────────────────────────────────────────────────────────────

  protected descartar(): void {
    this.rascunho.set(rascunhoDe(this.gravado()));
  }

  async salvar(): Promise<void> {
    const atual = this.atual();
    if (!atual || !this.mudou() || this.gravando() || !this.podeEditar()) return;
    const filiais = filiaisDo(this.rascunho());
    if (filiais.length === 0) {
      await this.tirarRestricao();
      return;
    }
    this.gravando.set('salvar');
    this.estimativaGravacao.set(estimativaDaGravacao(this.gravado(), filiais));
    try {
      const salvo = await firstValueFrom(this.escopoService.salvar(atual.codUsuario, filiais));
      this.aplicarGravado(atual.codUsuario, salvo);
      this.toast.success('Filiais e séries salvas', `${atual.nome} passa a ver só o que foi marcado.`);
    } catch (e) {
      this.toast.danger('Não foi possível salvar', mensagemDoErro(e, 'Tente de novo em instantes.'));
      // Uma parte pode ter sido gravada: relê do RM para a tela mostrar o que vale.
      await this.recarregarColaboradores();
    } finally {
      this.gravando.set(null);
      // Gravou (mesmo que em parte) a de quem está logado: as outras telas passam a valer a nova.
      void this.escopoDoUsuario.aposGravar(atual.codUsuario);
    }
  }

  async tirarRestricao(): Promise<void> {
    const atual = this.atual();
    if (!atual || this.gravando() || !this.podeEditar()) return;
    if (!this.temRestricaoGravada()) {
      this.descartar();
      return;
    }
    const ok = await this.confirmar.confirm({
      title: 'Tirar a restrição?',
      description: `${atual.nome} volta a ver todas as unidades e séries do Distribuição.`,
      confirmLabel: 'Tirar a restrição',
      danger: true,
    });
    if (!ok) return;
    this.gravando.set('remover');
    this.estimativaGravacao.set(estimativaDaGravacao(this.gravado(), []));
    try {
      await firstValueFrom(this.escopoService.remover(atual.codUsuario));
      this.aplicarGravado(atual.codUsuario, null);
      this.toast.success('Restrição tirada', `${atual.nome} volta a ver tudo.`);
    } catch (e) {
      this.toast.danger('Não foi possível tirar a restrição', mensagemDoErro(e, 'Tente de novo em instantes.'));
      await this.recarregarColaboradores();
    } finally {
      this.gravando.set(null);
      // Gravou (mesmo que em parte) a de quem está logado: as outras telas passam a valer a nova.
      void this.escopoDoUsuario.aposGravar(atual.codUsuario);
    }
  }

  /** Põe na lista o que o RM gravou (null = sem restrição, sai da lista) e mantém o colaborador aberto. */
  private aplicarGravado(codUsuario: string, salvo: ColaboradorEscopo | null): void {
    const outros = this.colaboradores().filter((c) => !mesmo(c.codUsuario, codUsuario));
    const anterior = this.atual();
    this.colaboradores.set(salvo ? [...outros, salvo] : outros);
    // Sem restrição, ele continua aberto como "novo" (dá para marcar de novo sem buscar).
    this.novo.set(salvo ? null : anterior ? { ...anterior, filiais: [] } : null);
    this.rascunho.set(rascunhoDe(this.gravado()));
  }

  private async recarregarColaboradores(): Promise<void> {
    try {
      this.colaboradores.set(await firstValueFrom(this.escopoService.colaboradores()));
      this.rascunho.set(rascunhoDe(this.gravado()));
    } catch {
      // Fica como estava: o erro já foi mostrado.
    }
  }
}

function mesmo(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');
}

/** Uma série gravada que a consulta não traz para a unidade; `codHabilitacao` null = o curso inteiro. */
export interface SerieForaDaLista {
  codCurso: string;
  codHabilitacao: string | null;
  nome: string;
}

/** A série está marcada: o curso inteiro ou ela no conjunto do curso. */
export function serieMarcada(cursos: ReadonlyMap<string, SeriesDoCurso> | undefined, serie: SerieOpcao): boolean {
  const marcadas = cursos?.get(serie.codCurso);
  return marcadas === 'todas' || !!marcadas?.has(serie.codHabilitacao);
}

/**
 * Marca ou desmarca séries da unidade. Um curso com todas as séries que a unidade tem dele marcadas vira o
 * curso inteiro (uma linha só no RM, em vez de uma por série); desmarcar uma série de um curso inteiro deixa
 * as outras dele que a unidade tem.
 */
export function marcarSeries(
  cursos: Map<string, SeriesDoCurso>,
  filial: FilialOpcao,
  series: readonly SerieOpcao[],
  marcar: boolean,
): void {
  const daUnidade = filial.segmentos.flatMap((s) => s.series);
  for (const codCurso of new Set(series.map((s) => s.codCurso))) {
    const todas = daUnidade.filter((s) => s.codCurso === codCurso).map((s) => s.codHabilitacao);
    const atual = cursos.get(codCurso);
    const marcadas = new Set(atual === 'todas' ? todas : (atual ?? []));
    for (const serie of series.filter((s) => s.codCurso === codCurso)) {
      if (marcar) marcadas.add(serie.codHabilitacao);
      else marcadas.delete(serie.codHabilitacao);
    }
    if (marcadas.size === 0) cursos.delete(codCurso);
    else if (todas.length > 0 && todas.every((h) => marcadas.has(h))) cursos.set(codCurso, 'todas');
    else cursos.set(codCurso, marcadas);
  }
}

/** O que está marcado na unidade e a consulta não traz para ela (para mostrar à parte e dar para tirar). */
export function seriesForaDaLista(
  filial: FilialOpcao,
  cursos: ReadonlyMap<string, SeriesDoCurso> | undefined,
  gravadas: readonly SerieEscopo[] = [],
): SerieForaDaLista[] {
  if (!cursos) return [];
  const daUnidade = filial.segmentos.flatMap((s) => s.series);
  const nomeDe = (codCurso: string, codHabilitacao: string | null): string => {
    const gravada = gravadas.find((g) => g.codCurso === codCurso && (g.codHabilitacao ?? null) === codHabilitacao);
    const curso = gravada?.curso || `Curso ${codCurso}`;
    return codHabilitacao === null ? `${curso} (todas as séries)` : `${curso} · ${gravada?.serie || `série ${codHabilitacao}`}`;
  };
  const fora: SerieForaDaLista[] = [];
  for (const [codCurso, marcadas] of cursos) {
    if (marcadas === 'todas') {
      if (!daUnidade.some((s) => s.codCurso === codCurso)) fora.push({ codCurso, codHabilitacao: null, nome: nomeDe(codCurso, null) });
      continue;
    }
    for (const codHabilitacao of marcadas) {
      if (!daUnidade.some((s) => s.codCurso === codCurso && s.codHabilitacao === codHabilitacao))
        fora.push({ codCurso, codHabilitacao, nome: nomeDe(codCurso, codHabilitacao) });
    }
  }
  return fora;
}

/** "Anos Iniciais", "3 séries", "Educação Infantil, Ensino Médio e 2 séries": segmentos inteiros pelo nome, o resto pela quantidade. */
export function resumoDasSeries(filial: FilialOpcao, cursos: ReadonlyMap<string, SeriesDoCurso>, foraDaLista = 0): string {
  const partes: string[] = [];
  let soltas = foraDaLista;
  for (const segmento of filial.segmentos) {
    const marcadas = segmento.series.filter((s) => serieMarcada(cursos, s)).length;
    if (marcadas === 0) continue;
    if (marcadas === segmento.series.length) partes.push(segmento.nome);
    else soltas += marcadas;
  }
  if (soltas > 0) partes.push(soltas === 1 ? '1 série' : `${soltas} séries`);
  return partes.length <= 1 ? (partes[0] ?? '') : `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`;
}

/** Quanto a gravação deve levar: uma chamada ao RM por linha que muda (com folga para as leituras). */
function estimativaDaGravacao(antes: readonly FilialEscopo[], depois: readonly FilialEscopo[]): number {
  const linhas = (lista: readonly FilialEscopo[]) => lista.reduce((total, f) => total + 2 + f.series.length, 0);
  return Math.max(3_000, (linhas(antes) + linhas(depois) + 4) * MS_POR_GRAVACAO);
}
