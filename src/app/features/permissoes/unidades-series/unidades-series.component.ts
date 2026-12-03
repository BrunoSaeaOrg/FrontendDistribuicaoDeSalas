import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { SaeaButtonComponent, SaeaCheckboxComponent } from '@sistemas-saea/saea-design-system';
import { firstValueFrom } from 'rxjs';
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
} from '../../../core/services/escopo.service';
import { EscopoDoUsuarioService } from '../../../core/services/escopo-do-usuario.service';
import { ToastService } from '../../../core/services/toast.service';
import { AlertComponent } from '../../../shared/ui/alert/alert.component';
import { CarregandoComponent } from '../../../shared/ui/carregando/carregando.component';
import { ConfirmDialogService } from '../../../shared/ui/confirm-dialog/confirm-dialog.service';

/** As séries marcadas de um curso: 'todas' = o curso inteiro. */
export type SeriesDoCurso = 'todas' | ReadonlySet<string>;

/** O que está na tela: unidade → cursos marcados nela (nenhum = todas as séries da unidade). */
export type Rascunho = ReadonlyMap<number, ReadonlyMap<string, SeriesDoCurso>>;

/** De quem são as unidades e séries do painel. */
export interface UsuarioDoPainel {
  codUsuario: string;
  nome: string;
}

/** O que o RM gravou: `colaborador` null = sem restrição (vê tudo). */
export interface UnidadesSalvas {
  codUsuario: string;
  colaborador: ColaboradorEscopo | null;
}

/**
 * Sem restrição: sempre a mesma lista vazia. O rascunho volta ao gravado quando o gravado muda; uma lista
 * vazia nova a cada leitura apagaria o que está sendo marcado.
 */
export const SEM_RESTRICAO: readonly FilialEscopo[] = Object.freeze([]);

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
 * Aba "Unidades e séries" da tela Permissões (antes, a tela Filiais e séries): o que o usuário escolhido vê
 * no Distribuição. Marca-se as unidades e, em cada uma, as séries (nenhuma marcada = todas as da unidade);
 * nenhuma unidade marcada = vê tudo, como antes. O backend corta os dados por isso em todas as telas.
 *
 * Quem escolhe o usuário é a tela Permissões, que passa o que está gravado (`gravado`) e as unidades e
 * séries para marcar (`opcoes`, da consulta API.PERM.SERIES, agrupadas por segmento). Ao contrário das
 * telas, aqui nada grava sozinho: as caixas mudam um rascunho e "Salvar unidades" grava tudo de uma vez
 * (cada unidade e série é uma linha nas MDs do RM). O que se grava continua sendo curso + série; a série
 * gravada que não está na consulta aparece à parte, para dar para tirar. Só para usuário: perfil do RM não
 * tem unidades.
 */
@Component({
  selector: 'app-unidades-series',
  standalone: true,
  imports: [AlertComponent, CarregandoComponent, SaeaButtonComponent, SaeaCheckboxComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './unidades-series.component.html',
  styleUrl: './unidades-series.component.css',
})
export class UnidadesSeriesComponent {
  private readonly escopoService = inject(EscopoService);
  private readonly toast = inject(ToastService);
  private readonly confirmar = inject(ConfirmDialogService);
  private readonly escopoDoUsuario = inject(EscopoDoUsuarioService);

  readonly usuario = input.required<UsuarioDoPainel>();
  readonly opcoes = input.required<OpcoesEscopo>();
  /** O que está gravado para ele (`SEM_RESTRICAO` = vê tudo). */
  readonly gravado = input<readonly FilialEscopo[]>(SEM_RESTRICAO);
  /** Gravar pede Editar na tela de Permissões (o backend confere do mesmo jeito). */
  readonly podeEditar = input(false);

  /** Gravou: a tela Permissões põe o que o RM devolveu na lista dela. */
  readonly salvo = output<UnidadesSalvas>();
  /** A gravação falhou (uma parte pode ter sido gravada): a tela Permissões relê do RM. */
  readonly falhou = output<string>();

  /** O usuário, sem diferença de maiúsculas: trocar de usuário volta ao gravado dele. */
  private readonly cod = computed(() => this.usuario().codUsuario.trim().toLocaleLowerCase('pt-BR'));

  /** O rascunho volta ao gravado quando muda o usuário ou o que está gravado para ele. */
  protected readonly rascunho = linkedSignal<Rascunho>(() => {
    this.cod();
    return rascunhoDe(this.gravado());
  });
  /** Os segmentos abertos (unidade|segmento), para ver as séries; fecham ao trocar de usuário. */
  protected readonly abertos = linkedSignal<ReadonlySet<string>>(() => {
    this.cod();
    return new Set<string>();
  });

  readonly gravando = signal<'salvar' | 'remover' | null>(null);
  protected readonly estimativaGravacao = signal(3_000);

  readonly temRestricaoGravada = computed(() => this.gravado().length > 0);

  /** Mudou alguma coisa desde o que está gravado. */
  readonly mudou = computed(
    () => JSON.stringify(filiaisDo(this.rascunho())) !== JSON.stringify(filiaisDo(rascunhoDe(this.gravado()))),
  );

  /**
   * As unidades da tela: as da consulta e, depois, as gravadas (ou marcadas) que a consulta não traz (sem
   * séries para marcar; dá para ver e tirar).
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

  /**
   * Antes de a tela Permissões trocar de usuário: com mudanças não salvas, pergunta (e descarta se sim).
   * Gravando, não deixa trocar.
   */
  async podeSair(): Promise<boolean> {
    if (this.gravando()) return false;
    if (!this.mudou()) return true;
    const ok = await this.confirmar.confirm({
      title: 'Descartar as mudanças?',
      description: `As unidades e séries de ${this.usuario().nome} ainda não foram salvas.`,
      confirmLabel: 'Descartar',
      cancelLabel: 'Continuar editando',
      danger: true,
    });
    if (ok) this.descartar();
    return ok;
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

  descartar(): void {
    this.rascunho.set(rascunhoDe(this.gravado()));
  }

  async salvar(): Promise<void> {
    const usuario = this.usuario();
    if (!this.mudou() || this.gravando() || !this.podeEditar()) return;
    const filiais = filiaisDo(this.rascunho());
    if (filiais.length === 0) {
      await this.tirarRestricao();
      return;
    }
    this.gravando.set('salvar');
    this.estimativaGravacao.set(estimativaDaGravacao(this.gravado(), filiais));
    try {
      const salvo = await firstValueFrom(this.escopoService.salvar(usuario.codUsuario, filiais));
      this.salvo.emit({ codUsuario: usuario.codUsuario, colaborador: salvo });
      this.toast.success('Unidades e séries salvas', `${usuario.nome} passa a ver só o que foi marcado.`);
    } catch (e) {
      this.toast.danger('Não foi possível salvar', mensagemDoErro(e, 'Tente de novo em instantes.'));
      // Uma parte pode ter sido gravada: a tela relê do RM para mostrar o que vale.
      this.falhou.emit(usuario.codUsuario);
    } finally {
      this.gravando.set(null);
      // Gravou (mesmo que em parte) a de quem está logado: as outras telas passam a valer a nova.
      void this.escopoDoUsuario.aposGravar(usuario.codUsuario);
    }
  }

  async tirarRestricao(): Promise<void> {
    const usuario = this.usuario();
    if (this.gravando() || !this.podeEditar()) return;
    if (!this.temRestricaoGravada()) {
      this.descartar();
      return;
    }
    const ok = await this.confirmar.confirm({
      title: 'Tirar a restrição?',
      description: `${usuario.nome} volta a ver todas as unidades e séries do Distribuição.`,
      confirmLabel: 'Tirar a restrição',
      danger: true,
    });
    if (!ok) return;
    this.gravando.set('remover');
    this.estimativaGravacao.set(estimativaDaGravacao(this.gravado(), []));
    try {
      await firstValueFrom(this.escopoService.remover(usuario.codUsuario));
      this.salvo.emit({ codUsuario: usuario.codUsuario, colaborador: null });
      this.toast.success('Restrição tirada', `${usuario.nome} volta a ver tudo.`);
    } catch (e) {
      this.toast.danger('Não foi possível tirar a restrição', mensagemDoErro(e, 'Tente de novo em instantes.'));
      this.falhou.emit(usuario.codUsuario);
    } finally {
      this.gravando.set(null);
      void this.escopoDoUsuario.aposGravar(usuario.codUsuario);
    }
  }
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
