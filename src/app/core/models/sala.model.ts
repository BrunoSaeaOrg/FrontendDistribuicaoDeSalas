import type { MotivosPorTurno } from './indisponibilidade';

export type Turno = 'manha' | 'tarde';

export interface TurmaVinculada {
  nome: string;
  nomeProprio: string;
  alunos: number;
  codTurma: string;
  idPerlet: number;
  segmento: string;
  /**
   * Turma de uma série que o colaborador não acessa (restrição "Filiais e séries"): fica na sala, porque
   * ocupa a sala (e a capacidade conta os alunos dela), mas vem do back sem nome nem código de verdade; a tela
   * mostra só "Ocupada por outra série" (turmasParaMostrar), não deixa liberar nem mover, e o Mapa de Ocupação
   * não a conta.
   */
  foraDoEscopo?: boolean;
}

/** O que a tela mostra no lugar das turmas de outra série: a sala está ocupada, não por quem. */
export const NOME_OUTRA_SERIE = 'Ocupada por outra série';

/**
 * As turmas de um turno como a tela mostra: as que o colaborador vê, uma a uma, e as de outra série juntas num
 * item só, "Ocupada por outra série". Os alunos delas ficam somados nele, só para a conta (a tela não os mostra).
 */
export function turmasParaMostrar(turmas: readonly TurmaVinculada[]): TurmaVinculada[] {
  const fora = turmas.filter((t) => t.foraDoEscopo);
  if (fora.length === 0) return [...turmas];
  return [
    ...turmas.filter((t) => !t.foraDoEscopo),
    {
      nome: NOME_OUTRA_SERIE,
      nomeProprio: NOME_OUTRA_SERIE,
      alunos: fora.reduce((total, t) => total + t.alunos, 0),
      codTurma: 'outra-serie',
      idPerlet: fora[0].idPerlet,
      segmento: '',
      foraDoEscopo: true,
    },
  ];
}

/**
 * Turmas de cada turno. Uma sala pode ter mais de uma turma no mesmo turno: o vínculo é da turma
 * (OC_SAL_TURMASXSALAS), então nada no RM impede duas turmas na mesma sala. Sem turma = livre.
 */
export type Turnos = Partial<Record<Turno, TurmaVinculada[]>>;

export interface Sala {
  id: string;
  unidadeId: string;
  nome: string;
  tipo: string;
  /** Andar como vem do RM (API: ANDAR): "T" = térreo, os demais só o número. */
  andar: string;
  area: number;
  /** Quantidade fisica de carteiras na sala (API: CARTEIRAS). Usado no drag-and-drop de carteiras. */
  carteiras: number;
  /** Capacidade normativa da sala, ex. area / 1,5m2 (API: CAPACIDADE). Usado em solicitacoes, painel e ocupacao. */
  capacidade: number;
  turnos: Turnos;
  codFilial: number;
  codBloco: string;
  codPredio: string;
  codSala: string;
  /**
   * Turnos em que a sala está indisponível no ano em uso, com o motivo de cada um (lido do MOTIVO
   * do PRJ4087040, uma linha por turno); turno ausente = disponível.
   */
  indisponivel?: MotivosPorTurno;
}

/** ANDAR do RM por extenso: "T" é o térreo e os outros vêm só com o número ("1" → "1º andar"). */
export function nomeDoAndar(andar: string): string {
  if (!andar) return '—';
  if (/^t$/i.test(andar)) return 'Térreo';
  return /^\d+$/.test(andar) ? `${andar}º andar` : andar;
}

/** Turma cadastrada (OC_SAL_TURMAS) sem sala vinculada em OC_SAL_TURMASXSALAS. */
export interface TurmaLivre {
  codTurma: string;
  idPerlet: number;
  codFilial: number;
  unidadeId: string;
  nome: string;
  turno: Turno;
  alunos: number;
  segmento: string;
}

/** Turma já vinculada a outra sala da mesma filial e turno: vinculá-la em outra sala a move. */
export interface TurmaEmOutraSala {
  codTurma: string;
  idPerlet: number;
  nome: string;
  alunos: number;
  /** Nome da sala em que a turma está hoje. */
  salaAtual: string;
}

export type StatusOcupacao = 'disponivel' | 'quase' | 'excedida';

export interface StatusInfo {
  label: string;
  tone: 'success' | 'warning' | 'danger';
  key: StatusOcupacao;
}
