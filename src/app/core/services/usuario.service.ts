import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { DadosUsuarioDto } from '../auth/auth.model';

/** "carregando" até a consulta responder; "indisponivel" sem sessão, se ela falhar ou vier sem nome. */
export type StatusUsuario = 'carregando' | 'ok' | 'indisponivel';

// O RM manda a FOTO sem o prefixo "data:<mime>;base64,", então o tipo sai do começo do Base64
// (a assinatura do arquivo). Sem assinatura conhecida, vai como JPEG, que é o caso comum.
const ASSINATURAS_IMAGEM: [inicio: string, mime: string][] = [
  ['/9j/', 'image/jpeg'],
  ['iVBORw0KGgo', 'image/png'],
  ['R0lGOD', 'image/gif'],
  ['UklGR', 'image/webp'],
  ['Qk', 'image/bmp'],
];

function fotoParaSrc(foto: unknown): string | null {
  const valor = typeof foto === 'string' ? foto.trim() : '';
  if (!valor) return null;
  if (/^(data:|https?:)/i.test(valor)) return valor;
  const mime = ASSINATURAS_IMAGEM.find(([inicio]) => valor.startsWith(inicio))?.[1] ?? 'image/jpeg';
  return `data:${mime};base64,${valor}`;
}

/** "BRUNO OLIVEIRA SANTOS" vira "BS"; com uma palavra só, as duas primeiras letras. */
export function iniciaisDoNome(nome: string): string {
  const partes = nome.split(/\s+/).filter(Boolean);
  if (!partes.length) return '';
  const letras = partes.length > 1 ? partes[0][0] + partes[partes.length - 1][0] : partes[0].slice(0, 2);
  return letras.toLocaleUpperCase('pt-BR');
}

/**
 * Reserva para quando a FV.APP.DESKUSER falha: o login devolve em "nome" o nome do token do RM ou o próprio login
 * (ex.: "bruno.oliveira"), que vira "Bruno Oliveira". Nome com espaços passa intacto.
 */
export function nomeDoLogin(user: { nome?: string; username?: string } | null | undefined): string {
  const nome = (user?.nome || user?.username || '').trim();
  if (!nome) return 'Usuário';
  if (/\s/.test(nome)) return nome;
  return nome
    .split(/[._-]+/)
    .filter(Boolean)
    .map((parte) => parte.charAt(0).toLocaleUpperCase('pt-BR') + parte.slice(1))
    .join(' ');
}

/** O que a tela Meu perfil mostra do cadastro (null = campo vazio). */
export interface PerfilUsuario {
  chapa: string | null;
  funcao: string | null;
  unidade: string | null;
  secao: string | null;
  email: string | null;
}

/** O primeiro dos nomes de coluna que vier preenchido. São os mesmos que o perfil do saeanet aceita. */
function coluna(linha: DadosUsuarioDto | null, ...nomes: string[]): string | null {
  for (const nome of nomes) {
    const valor = linha?.[nome];
    const texto = typeof valor === 'number' ? String(valor) : typeof valor === 'string' ? valor.trim() : '';
    if (texto) return texto;
  }
  return null;
}

@Injectable({ providedIn: 'root' })
export class UsuarioService {
  private readonly authService = inject(AuthService);

  private readonly _dados = signal<DadosUsuarioDto | null>(null);
  private readonly _status = signal<StatusUsuario>('indisponivel');
  readonly status = this._status.asReadonly();

  readonly nome = computed(() => {
    const nome = this._dados()?.['NOME'];
    return typeof nome === 'string' && nome.trim() ? nome.trim() : null;
  });

  readonly primeiroNome = computed(() => {
    const primeiro = this.nome()?.split(/\s+/)[0];
    if (!primeiro) return null;
    return (
      primeiro.charAt(0).toLocaleUpperCase('pt-BR') + primeiro.slice(1).toLocaleLowerCase('pt-BR')
    );
  });

  /** Foto do RM pronta para o src de um <img>, ou null se a pessoa não tem foto. */
  readonly foto = computed(() => fotoParaSrc(this._dados()?.['FOTO']));

  /** Os dados da tela Meu perfil, da mesma linha da FV.APP.DESKUSER que traz a foto e o nome. */
  readonly perfil = computed<PerfilUsuario>(() => {
    const linha = this._dados();
    return {
      chapa: coluna(linha, 'CHAPA'),
      funcao: coluna(linha, 'FUNCAO', 'NOMEFUNCAO', 'DESCFUNCAO', 'CARGO'),
      unidade: coluna(linha, 'FILIAL', 'NOMEFILIAL', 'NOMEFANTASIA', 'NOME_PBI'),
      secao: coluna(linha, 'SECAO', 'NOMESECAO', 'DESCSECAO', 'DESCRICAOSECAO'),
      email: coluna(linha, 'EMAIL', 'EMAILCORPORATIVO', 'EMAIL_CORPORATIVO'),
    };
  });

  constructor() {
    effect((onCleanup) => {
      const codUsuario = this.authService.currentUser()?.id;
      this._dados.set(null);
      if (!codUsuario) {
        this._status.set('indisponivel');
        return;
      }

      this._status.set('carregando');
      const sub = this.authService.dadosUsuario().subscribe({
        next: (rows) => {
          this._dados.set(Array.isArray(rows) ? (rows[0] ?? null) : null);
          this._status.set(this.nome() ? 'ok' : 'indisponivel');
        },
        error: (err) => {
          this._status.set('indisponivel');
          console.error('Auth/dados-usuario falhou', err);
        },
      });
      onCleanup(() => sub.unsubscribe());
    });
  }
}
