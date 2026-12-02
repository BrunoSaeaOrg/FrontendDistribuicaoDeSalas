import { NOME_OUTRA_SERIE, TurmaVinculada, turmasParaMostrar } from './sala.model';

const turma = (codTurma: string, alunos: number, foraDoEscopo = false): TurmaVinculada => ({
  nome: codTurma,
  nomeProprio: codTurma,
  alunos,
  codTurma,
  idPerlet: 222,
  segmento: 'Anos Iniciais',
  ...(foraDoEscopo ? { foraDoEscopo: true } : {}),
});

describe('turmasParaMostrar (restrição "Filiais e séries")', () => {
  it('sem turma de outra série, mostra as turmas como estão', () => {
    const turmas = [turma('EF1A-M', 20), turma('EF1B-M', 18)];
    expect(turmasParaMostrar(turmas)).toEqual(turmas);
  });

  it('as de outra série viram um item só, "Ocupada por outra série", depois das que ele vê, com os alunos somados', () => {
    const mostradas = turmasParaMostrar([turma('OS1-M', 10, true), turma('EF1A-M', 20), turma('OS2-M', 5, true)]);

    expect(mostradas.map((t) => t.nome)).toEqual(['EF1A-M', NOME_OUTRA_SERIE]);
    expect(mostradas[1]).toMatchObject({ foraDoEscopo: true, alunos: 15, segmento: '' });
    // A conta da sala continua a mesma: os alunos das outras séries ocupam as carteiras.
    expect(mostradas.reduce((total, t) => total + t.alunos, 0)).toBe(35);
  });
});
