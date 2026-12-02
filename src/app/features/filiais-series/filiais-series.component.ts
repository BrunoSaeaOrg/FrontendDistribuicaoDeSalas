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
  OpcoesEscopo,
  SerieEscopo,
  mensagemDoErro,
} from '../../core/services/escopo.service';
import { MinhasPermissoesService, ROTA_PERMISSOES } from '../../core/services/minhas-permissoes.service';
import { ToastService } from '../../core/services/toast.service';
import { AlertComponent } from '../../shared/ui/alert/alert.component';
import { CardComponent } from '../../shared/ui/card/card.component';
import { CarregandoComponent } from '../../shared/ui/carregando/carregando.component';
import { ConfirmDialogService } from '../../shared/ui/confirm-dialog/confirm-dialog.service';
import { EmptyStateComponent } from '../../shared/ui/empty-state/empty-state.component';

type Curso = OpcoesEscopo['cursos'][number];

/** As séries marcadas de um curso: 'todas' = o curso inteiro. */
export type SeriesDoCurso = 'todas' | ReadonlySet<string>;

/** O que está na tela: unidade → cursos marcados nela (nenhum = todas as séries da unidade). */
export type Rascunho = ReadonlyMap<number, ReadonlyMap<string, SeriesDoCurso>>;

/** A primeira leitura (as opções vêm de dois DataServers do RM): barra, não spinner. */
const ESTIMATIVA_LEITURA_MS = 6_000;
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

  /** Gravar pede Alterar na tela de Permissões (o backend confere do mesmo jeito). */
  protected readonly podeEditar = computed(() => this.permissoes.pode(ROTA_PERMISSOES, 3));

  protected readonly lendo = signal(true);
  protected readonly erroLeitura = signal<string | null>(null);
  protected readonly opcoes = signal<OpcoesEscopo>({ filiais: [], cursos: [] });
  /** Os colaboradores com a restrição gravada no RM. */
  protected readonly colaboradores = signal<ColaboradorEscopo[]>([]);
  /** Achado pela busca e ainda sem restrição (some da lista se sair sem gravar). */
  protected readonly novo = signal<ColaboradorEscopo | null>(null);
  protected readonly selecionado = signal<string | null>(null);
  protected readonly rascunho = signal<Rascunho>(new Map());
  /** Os cursos abertos (unidade|curso), para ver as séries. */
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

  protected cursoInteiro(codFilial: number, curso: Curso): boolean {
    return this.rascunho().get(codFilial)?.get(curso.codCurso) === 'todas';
  }

  protected cursoEmParte(codFilial: number, curso: Curso): boolean {
    const series = this.rascunho().get(codFilial)?.get(curso.codCurso);
    return !!series && series !== 'todas' && series.size > 0;
  }

  protected marcarCurso(codFilial: number, curso: Curso, marcar: boolean): void {
    this.mudarCursos(codFilial, (cursos) => (marcar ? cursos.set(curso.codCurso, 'todas') : cursos.delete(curso.codCurso)));
  }

  protected serieMarcada(codFilial: number, curso: Curso, codHabilitacao: string): boolean {
    const series = this.rascunho().get(codFilial)?.get(curso.codCurso);
    return series === 'todas' || !!series?.has(codHabilitacao);
  }

  /** Desmarcar uma série de um curso inteiro deixa as outras; marcar todas volta a ser o curso inteiro. */
  protected marcarSerie(codFilial: number, curso: Curso, codHabilitacao: string, marcar: boolean): void {
    this.mudarCursos(codFilial, (cursos) => {
      const atual = cursos.get(curso.codCurso);
      const todas = curso.series.map((s) => s.codHabilitacao);
      const series = new Set(atual === 'todas' ? todas : (atual ?? []));
      if (marcar) series.add(codHabilitacao);
      else series.delete(codHabilitacao);
      if (series.size === 0) cursos.delete(curso.codCurso);
      else if (todas.length > 0 && todas.every((s) => series.has(s))) cursos.set(curso.codCurso, 'todas');
      else cursos.set(curso.codCurso, series);
    });
  }

  protected aberto(codFilial: number, curso: Curso): boolean {
    return this.abertos().has(`${codFilial}|${curso.codCurso}`) || this.cursoEmParte(codFilial, curso);
  }

  protected abrirCurso(codFilial: number, curso: Curso): void {
    const chave = `${codFilial}|${curso.codCurso}`;
    const abertos = new Set(this.abertos());
    if (this.aberto(codFilial, curso)) abertos.delete(chave);
    else abertos.add(chave);
    this.abertos.set(abertos);
  }

  /** "Todas as séries", "3 séries" ou "Ensino Médio e 2 séries". */
  protected resumoDaFilial(codFilial: number): string {
    const cursos = this.rascunho().get(codFilial);
    if (!cursos || cursos.size === 0) return 'Todas as séries';
    return resumoDasSeries([...cursos.entries()], this.opcoes().cursos);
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

/** "Ensino Médio", "3 séries", "Ensino Médio e 2 séries". */
export function resumoDasSeries(cursos: [string, SeriesDoCurso][], opcoes: readonly Curso[]): string {
  const inteiros = cursos.filter(([, s]) => s === 'todas').map(([cod]) => opcoes.find((c) => c.codCurso === cod)?.nome ?? `Curso ${cod}`);
  const series = cursos.reduce((total, [, s]) => total + (s === 'todas' ? 0 : s.size), 0);
  const partes = [...inteiros];
  if (series > 0) partes.push(series === 1 ? '1 série' : `${series} séries`);
  return partes.length <= 1 ? (partes[0] ?? '') : `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`;
}

/** Quanto a gravação deve levar: uma chamada ao RM por linha que muda (com folga para as leituras). */
function estimativaDaGravacao(antes: readonly FilialEscopo[], depois: readonly FilialEscopo[]): number {
  const linhas = (lista: readonly FilialEscopo[]) => lista.reduce((total, f) => total + 2 + f.series.length, 0);
  return Math.max(3_000, (linhas(antes) + linhas(depois) + 4) * MS_POR_GRAVACAO);
}
