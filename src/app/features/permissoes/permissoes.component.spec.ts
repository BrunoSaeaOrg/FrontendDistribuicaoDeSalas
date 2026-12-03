import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { By } from '@angular/platform-browser';
import { Routes, provideRouter } from '@angular/router';
import { Subject, of, switchMap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ColaboradorEscopo, OpcoesEscopo } from '../../core/services/escopo.service';
import { EscopoDoUsuarioService } from '../../core/services/escopo-do-usuario.service';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmDialogService } from '../../shared/ui/confirm-dialog/confirm-dialog.service';
import { PermissoesComponent, TEMPO_DO_RETORNO_ERRO_MS, TEMPO_DO_RETORNO_MS, nivelPadrao } from './permissoes.component';
import { rotaPermissoes } from './permissoes.routes';
import { UnidadesSeriesComponent } from './unidades-series/unidades-series.component';
import {
  SAEA_PERMISSIONS_MENU_ITEM,
  SaeaAccessType,
  SaeaPermissionRule,
  SaeaPermissionsConfig,
  SaeaPermissionsStore,
  SaeaScreen,
  SaeaScreensSyncResult,
  provideSaeaPermissions,
  saeaDemoPermissionsStore,
} from '@sistemas-saea/saea-design-system/permissions';

@Component({ selector: 'app-fake', standalone: true, template: '' })
class FakeComponent {}

const ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'painel' },
  { path: 'login', component: FakeComponent },
  { path: 'painel', component: FakeComponent, data: { breadcrumb: 'Painel', saeaMenu: { group: 'Salas' } } },
  {
    path: 'planta',
    component: FakeComponent,
    data: { saeaMenu: { label: 'Planta da sala', icon: 'chair', description: 'Disposição das carteiras.', group: 'Salas' } },
  },
  { path: 'relatorio', component: FakeComponent, data: { breadcrumb: 'Relatório' } },
  rotaPermissoes(),
  { path: '**', redirectTo: 'painel' },
];

const JOAO = { kind: 'user', codUsuario: 'joao.silva', nome: 'João da Silva' } as const;
const COORDENACAO = { kind: 'profile', codSistema: 'S', codPerfil: 'COORDENACAO', nome: 'Coordenação' } as const;

/** Uma regra que permite, para montar o store de demonstração. */
const permite = (subject: SaeaPermissionRule['subject'], screenId: string, type: SaeaAccessType): SaeaPermissionRule => ({
  subject,
  screenId,
  type,
  allowed: true,
  filiais: [],
  cursos: [],
});

const API_ESCOPO = `${environment.apiUrl}/escopo`;

/** As unidades e séries para marcar (API.PERM.SERIES) e as unidades do select (API.PERM.FILIAIS). */
const OPCOES_ESCOPO: OpcoesEscopo = {
  filiais: [
    { codFilial: 2, nome: 'CASJ - UNIDADE I', segmentos: [{ nome: 'Anos Iniciais', series: [{ codCurso: '2', codHabilitacao: '1', nome: '1º Ano' }] }] },
    { codFilial: 3, nome: 'LICEU', segmentos: [{ nome: 'Ensino Médio', series: [{ codCurso: '3', codHabilitacao: '1', nome: '1ª Série' }] }] },
  ],
  unidades: [
    { codFilial: 1, nome: 'SAEA' },
    { codFilial: 2, nome: 'CASJ - UNIDADE I' },
    { codFilial: 3, nome: 'LICEU' },
  ],
};

describe('PermissoesComponent', () => {
  let fixture: ComponentFixture<PermissoesComponent>;
  let el: HTMLElement;
  let store: SaeaPermissionsStore;
  let http: HttpTestingController;
  let confirmar: ReturnType<typeof vi.fn<(dados: unknown) => Promise<boolean>>>;

  function iniciar(s: SaeaPermissionsStore = saeaDemoPermissionsStore(), config: SaeaPermissionsConfig = {}): void {
    store = s;
    confirmar = vi.fn(async (_dados: unknown) => true);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(ROUTES),
        provideSaeaPermissions({ ...config, store: () => s }),
        // As unidades e séries (/api/escopo): ficam sem resposta, a não ser nos testes delas.
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ConfirmDialogService, useValue: { confirm: (dados: unknown) => confirmar(dados) } },
        { provide: EscopoDoUsuarioService, useValue: { aposGravar: vi.fn(async () => undefined) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PermissoesComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  }

  /** Responde a leitura das unidades e séries: quem tem a restrição e o que dá para marcar. */
  function responderEscopo(colaboradores: ColaboradorEscopo[] = [], opcoes: OpcoesEscopo = OPCOES_ESCOPO): void {
    http.expectOne(`${API_ESCOPO}/colaboradores`).flush(colaboradores);
    http.expectOne(`${API_ESCOPO}/opcoes`).flush(opcoes);
    fixture.detectChanges();
  }

  const texto = (node: { textContent: string | null } | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const grupos = () => Array.from(el.querySelectorAll('.saea-permissions__group'));
  const grupo = (nome: string) => grupos().find((g) => texto(g.querySelector('.saea-permissions__group-name')) === nome)!;
  const linhas = () => Array.from(el.querySelectorAll('.saea-permissions__row'));
  const linha = (tela: string) => linhas().find((r) => texto(r.querySelector('.saea-permissions__label')) === tela)!;
  /**
   * O nível marcado na tela: Ocultar, Ver ou Editar gravados; o padrão (sem regra), com " (padrão)":
   * "Editar (padrão)"; ou "Nenhum", quando as regras não formam um nível.
   */
  const nivel = (tela: string) => {
    const marcado = linha(tela).querySelector('.saea-permissions__level[aria-pressed="true"]');
    if (!marcado) return 'Nenhum';
    return texto(marcado) + (linha(tela).hasAttribute('data-padrao') ? ' (padrão)' : '');
  };
  const botaoNivel = (tela: string, rotulo: string) =>
    Array.from(linha(tela).querySelectorAll<HTMLButtonElement>('.saea-permissions__level')).find((b) => texto(b) === rotulo)!;
  const escolherNivel = (tela: string, rotulo: string) => {
    botaoNivel(tela, rotulo).click();
    fixture.detectChanges();
  };
  /**
   * O saea-search-select lido como um <select>: as opções (todas no HTML com a lista fechada), o valor
   * escolhido (aria-selected), o placeholder e se está travado. Escolher = abrir o campo e clicar na opção.
   */
  const combo = (host: Element | null) => {
    const campo = () => host!.querySelector<HTMLInputElement>('input')!;
    const opcoes = () => Array.from(host!.querySelectorAll<HTMLElement>('[role="option"]'));
    const rotulo = (o: HTMLElement) => ({
      value: o.dataset['value'] ?? '',
      textContent: o.querySelector('.saea-search-select__option-label')?.textContent ?? '',
    });
    return {
      get options() {
        return opcoes().map(rotulo);
      },
      get selectedOptions() {
        return opcoes().filter((o) => o.getAttribute('aria-selected') === 'true').map(rotulo);
      },
      get value() {
        return this.selectedOptions[0]?.value ?? '';
      },
      get disabled() {
        return campo().disabled;
      },
      get placeholder() {
        return campo().placeholder;
      },
      escolher(valor: string) {
        campo().click();
        fixture.detectChanges();
        const opcao = opcoes().find((o) => o.dataset['value'] === valor);
        if (!opcao) throw new Error(`opção ${valor} não está na lista`);
        opcao.click();
        fixture.detectChanges();
      },
    };
  };
  type Combo = ReturnType<typeof combo>;
  const select = () => combo(el.querySelector('saea-search-select:not(.saea-permissions__unit)'));
  const escolher = (valor: string) => select().escolher(valor);
  const buscar = (login: string) => {
    const campo = el.querySelector('.saea-permissions__find input') as HTMLInputElement;
    campo.value = login;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (el.querySelector('.saea-permissions__find') as HTMLFormElement).dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  };
  /** As regras guardadas para o joao.silva numa tela, tipo → permite. */
  const regras = (tela: string) => {
    let lidas: SaeaPermissionRule[] = [];
    store.rules().subscribe((r) => (lidas = r));
    return Object.fromEntries(
      lidas
        .filter((r) => r.subject.kind === 'user' && r.subject.codUsuario === 'joao.silva' && r.screenId === tela)
        .map((r) => [r.type, r.allowed]),
    ) as Partial<Record<SaeaAccessType, boolean>>;
  };

  it('só por usuário: sem regras, pede para escolher um usuário e nem lê os perfis', () => {
    const demo = saeaDemoPermissionsStore();
    let leuPerfis = false;
    iniciar({
      ...demo,
      profiles: () => {
        leuPerfis = true;
        return demo.profiles();
      },
    });
    expect(leuPerfis).toBe(false);
    expect(texto(el.querySelector('saea-search-select:not(.saea-permissions__unit) label'))).toContain('Usuário');
    expect(texto(el.querySelector('saea-search-select:not(.saea-permissions__unit) label'))).not.toContain('perfil');
    expect(select().options.filter((o) => o.value.startsWith('profile:'))).toEqual([]);
    expect(texto(el)).toContain('Escolha um usuário');
    expect(texto(el)).toContain('busque outro pelo login ou CPF');
    expect(grupos().length).toBe(0);
  });

  it('regras de perfil que existirem não aparecem na lista', () => {
    iniciar(saeaDemoPermissionsStore({ rules: [permite(COORDENACAO, '/painel', 'view')] }));
    expect(select().options.filter((o) => o.value.startsWith('profile:'))).toEqual([]);
    expect(texto(el)).toContain('Escolha um usuário');
  });

  it('com profiles: true e um store sem sistemas, lê todos os perfis de uma vez e o primeiro abre', () => {
    iniciar({ ...saeaDemoPermissionsStore(), systems: undefined }, { profiles: true });
    expect(el.querySelector('.saea-permissions__system')).toBeNull();
    expect(texto(el.querySelector('saea-search-select:not(.saea-permissions__unit) label'))).toContain('Perfil');
    expect(select().value).toBe('profile:p:analista_dp');
    expect(nivel('Painel')).toBe('Editar (padrão)');
  });

  describe('com o select de sistema (GSISTEMA)', () => {
    const sistema = () => combo(el.querySelector('.saea-permissions__system'));
    const quem = () => combo(el.querySelector('.saea-permissions__subject'));
    const perfil = () => combo(el.querySelector('.saea-permissions__profile'));
    const valores = (s: Combo) => s.options.map((o) => o.value).filter((v) => !!v);
    const escolherEm = (s: Combo, valor: string) => s.escolher(valor);

    it('começa sem sistema e só com usuários; escolher o sistema traz só os perfis dele', () => {
      const demo = saeaDemoPermissionsStore();
      const pedidos: (string | undefined)[] = [];
      iniciar(
        {
          ...demo,
          profiles: (codSistema) => {
            pedidos.push(codSistema);
            return demo.profiles(codSistema);
          },
        },
        { profiles: true },
      );
      expect(texto(el.querySelector('.saea-permissions__system'))).toContain('Sistema do RM');
      expect(valores(sistema())).toEqual(['S', 'P', 'F']);
      expect(sistema().options.map((o) => o.textContent?.trim())).toContain('TOTVS Folha de Pagamento (P)');
      expect(valores(perfil()).filter((v) => v.startsWith('profile:'))).toEqual([]);
      expect(pedidos).toEqual([]);

      escolherEm(sistema(), 'P');
      expect(pedidos).toEqual(['P']);
      expect(valores(perfil()).filter((v) => v.startsWith('profile:'))).toEqual(['profile:p:analista_dp']);

      escolherEm(sistema(), 'S');
      expect(valores(perfil()).filter((v) => v.startsWith('profile:'))).toEqual([
        'profile:s:coordenacao',
        'profile:s:professor',
        'profile:s:secretaria',
      ]);
    });

    it('abre no sistema do perfil que já tem regra; trocar de sistema tira o perfil escolhido', () => {
      iniciar(saeaDemoPermissionsStore({ rules: [permite(COORDENACAO, '/painel', 'view')] }), { profiles: true });
      expect(sistema().value).toBe('S');
      expect(perfil().value).toBe('profile:s:coordenacao');
      expect(grupos().length).toBeGreaterThan(0);

      escolherEm(sistema(), 'F');
      expect(valores(perfil())).toContain('profile:f:tesouraria');
      expect(valores(perfil())).not.toContain('profile:s:coordenacao');
      expect(grupos().length).toBe(0);
    });

    it('backend sem sistemas: some o select e os perfis vêm todos de uma vez', () => {
      iniciar({ ...saeaDemoPermissionsStore(), systems: () => throwError(() => new HttpErrorResponse({ status: 404 })) }, { profiles: true });
      expect(el.querySelector('.saea-permissions__system')).toBeNull();
      expect(texto(el)).not.toContain('Não foi possível carregar');
      expect(valores(perfil()).filter((v) => v.startsWith('profile:')).length).toBe(5);
    });

    it('um usuário escolhido continua escolhido ao trocar de sistema', () => {
      iniciar(saeaDemoPermissionsStore(), { profiles: true });
      buscar('joao.silva');
      escolherEm(sistema(), 'P');
      expect(quem().value).toBe('user:joao.silva');
      expect(grupos().length).toBeGreaterThan(0);
    });

    it('Sistema, Perfil, Unidade, Usuário e login ou CPF, nessa ordem; perfil e usuário, um de cada vez', () => {
      iniciar(saeaDemoPermissionsStore(), { profiles: true });
      const rotulos = Array.from(el.querySelectorAll('.saea-permissions__bar saea-search-select, .saea-permissions__bar saea-input')).map(
        (c) => texto(c.querySelector('label')),
      );
      expect(rotulos).toEqual(['Sistema do RM', 'Perfil', 'Unidade', 'Usuário', 'Ou pelo login ou CPF']);
      // Dois cartões, "Perfil do RM" e "Usuário", com "ou" no meio.
      expect(Array.from(el.querySelectorAll('.saea-permissions__picker-title')).map(texto)).toEqual(['badge Perfil do RM', 'person Usuário']);
      expect(texto(el.querySelector('.saea-permissions__or'))).toBe('ou');
      // Sem sistema, o Perfil fica travado e o Usuário só tem quem tem regra ou foi achado.
      expect(perfil().disabled).toBe(true);
      expect(valores(quem()).every((v) => v.startsWith('user:'))).toBe(true);

      buscar('joao.silva');
      escolherEm(sistema(), 'S');
      expect(perfil().disabled).toBe(false);
      escolherEm(perfil(), 'profile:s:professor');
      expect(perfil().value).toBe('profile:s:professor');
      expect(quem().value).toBe('');
      expect(texto(el.querySelector('.saea-permissions__access'))).toBeTruthy();

      escolherEm(quem(), 'user:joao.silva');
      expect(quem().value).toBe('user:joao.silva');
      expect(perfil().value).toBe('');
    });

    it('destaca o cartão em uso e mostra de quem é o acesso, com o sistema do perfil ou o login', () => {
      iniciar(saeaDemoPermissionsStore({ rules: [permite(COORDENACAO, '/painel', 'view')] }), { profiles: true });
      const ativos = () => Array.from(el.querySelectorAll('.saea-permissions__picker--active')).map((c) => texto(c.querySelector('h4')));
      expect(ativos()).toEqual(['badge Perfil do RM']);
      expect(texto(el.querySelector('.saea-permissions__who'))).toBe('Perfil do RM Coordenação TOTVS Educacional');

      buscar('joao.silva');
      expect(ativos()).toEqual(['person Usuário']);
      expect(texto(el.querySelector('.saea-permissions__who'))).toBe('Usuário João da Silva joao.silva');
    });
  });

  it('o cabeçalho do grupo conta as telas e resume os níveis', () => {
    iniciar(saeaDemoPermissionsStore({ rules: [permite(JOAO, '/painel', 'view'), permite(JOAO, '/painel', 'update')] }));
    expect(texto(grupo('Salas').querySelector('.saea-permissions__group-count'))).toBe('· 2 telas');
    expect(Array.from(grupo('Salas').querySelectorAll('.saea-permissions__pill')).map(texto)).toEqual(['1 Editar', '1 Editar (padrão)']);
    escolherNivel('Planta da sala', 'Ver');
    expect(Array.from(grupo('Salas').querySelectorAll('.saea-permissions__pill')).map(texto)).toEqual(['1 Editar', '1 Ver']);
  });

  describe('sem perfis', () => {
    it('só o cartão do usuário, sem "ou"', () => {
      iniciar();
      expect(Array.from(el.querySelectorAll('.saea-permissions__picker-title')).map(texto)).toEqual(['person Usuário']);
      expect(el.querySelector('.saea-permissions__or')).toBeNull();
      expect(el.querySelector('.saea-permissions__picker--active')).toBeNull();
    });
  });

  it('agrupa as telas das rotas do usuário achado e começa no padrão (Editar, sem regra)', () => {
    iniciar();
    buscar('joao.silva');
    expect(grupos().map((g) => texto(g.querySelector('.saea-permissions__group-name')))).toEqual(['Salas', 'Telas', 'Configurações']);
    expect(Array.from(grupo('Salas').querySelectorAll('.saea-permissions__label')).map(texto)).toEqual(['Painel', 'Planta da sala']);
    expect(texto(grupo('Configurações'))).toContain(SAEA_PERMISSIONS_MENU_ITEM.label);
    expect(texto(linha('Planta da sala'))).toContain('Disposição das carteiras.');
    expect(select().value).toBe('user:joao.silva');
    expect(nivel('Painel')).toBe('Editar (padrão)');
    expect(texto(el)).toContain('Ver consulta sem alterar · Editar consulta e altera · Ocultar não aparece no menu');
    expect(texto(el.querySelector('saea-alert'))).toContain('Demonstração');
  });

  it('cada nível grava os quatro tipos; clicar no marcado não muda nada', () => {
    iniciar();
    buscar('joao.silva');
    escolherNivel('Planta da sala', 'Ver');
    expect(nivel('Planta da sala')).toBe('Ver');
    expect(regras('/planta')).toEqual({ view: true, create: false, update: false, delete: false });

    escolherNivel('Planta da sala', 'Editar');
    expect(nivel('Planta da sala')).toBe('Editar');
    expect(regras('/planta')).toEqual({ view: true, create: true, update: true, delete: true });

    escolherNivel('Planta da sala', 'Ocultar');
    expect(nivel('Planta da sala')).toBe('Ocultar');
    expect(regras('/planta')).toEqual({ view: false, create: false, update: false, delete: false });
    expect(select().selectedOptions[0].textContent).toContain('1 tela');

    escolherNivel('Planta da sala', 'Ocultar');
    expect(nivel('Planta da sala')).toBe('Ocultar');
    expect(regras('/planta')).toEqual({ view: false, create: false, update: false, delete: false });
  });

  it('cada usuário guarda a sua escolha', () => {
    iniciar();
    buscar('joao.silva');
    escolherNivel('Painel', 'Ver');
    buscar('ana.costa');
    expect(select().value).toBe('user:ana.costa');
    expect(nivel('Painel')).toBe('Editar (padrão)');
    escolher('user:joao.silva');
    expect(nivel('Painel')).toBe('Ver');
  });

  it('Ver + Alterar já conta como Editar (as regras de antes)', () => {
    iniciar(saeaDemoPermissionsStore({ rules: [permite(JOAO, '/permissoes', 'view'), permite(JOAO, '/permissoes', 'update')] }));
    expect(select().value).toBe('user:joao.silva');
    expect(nivel(SAEA_PERMISSIONS_MENU_ITEM.label)).toBe('Editar');
  });

  describe('padrão (tela sem regra gravada)', () => {
    it('toda tela vem em Editar, com o visual de uma regra gravada; Permissões vem em Ocultar', () => {
      iniciar();
      buscar('joao.silva');
      expect(['Painel', 'Planta da sala', 'Relatório'].map(nivel)).toEqual(['Editar (padrão)', 'Editar (padrão)', 'Editar (padrão)']);
      expect(nivel(SAEA_PERMISSIONS_MENU_ITEM.label)).toBe('Ocultar (padrão)');
      // Marcado (aria-pressed) igual a um gravado: sem classe nem dica de padrão, e só ele na linha.
      const editar = botaoNivel('Painel', 'Editar');
      expect(Array.from(editar.classList)).toEqual(['saea-permissions__level', 'saea-permissions__level--active']);
      expect(editar.hasAttribute('title')).toBe(false);
      expect(botaoNivel('Painel', 'Ver').getAttribute('aria-pressed')).toBe('false');
      expect(texto(el)).not.toContain('Marcado mais claro');
      expect(Array.from(grupo('Configurações').querySelectorAll('.saea-permissions__pill')).map(texto)).toEqual(['1 Ocultar (padrão)']);
    });

    it('clicar no marcado, padrão ou gravado, não grava nem tira a regra (não há "voltar ao padrão")', () => {
      const demo = saeaDemoPermissionsStore();
      const save = vi.fn(demo.save);
      iniciar({ ...demo, save });
      buscar('joao.silva');
      escolherNivel('Painel', 'Editar');
      expect(nivel('Painel')).toBe('Editar (padrão)');
      expect(regras('/painel')).toEqual({});
      expect(save).not.toHaveBeenCalled();
      expect(linha('Painel').querySelector('.saea-permissions__saved')).toBeNull();

      escolherNivel('Painel', 'Ver');
      const gravacoes = save.mock.calls.length;
      expect(gravacoes).toBeGreaterThan(0);
      escolherNivel('Painel', 'Ver');
      expect(save.mock.calls.length).toBe(gravacoes);
      expect(nivel('Painel')).toBe('Ver');
      expect(regras('/painel')).toEqual({ view: true, create: false, update: false, delete: false });
    });

    it('com regras que não formam um nível, nenhum botão fica marcado', () => {
      // Só o Alterar negado, sem o Ver: não é Ocultar, Ver nem Editar, e também não é o padrão.
      iniciar(saeaDemoPermissionsStore({ rules: [{ ...permite(JOAO, '/painel', 'update'), allowed: false }] }));
      expect(nivel('Painel')).toBe('Nenhum');
      expect(nivel('Planta da sala')).toBe('Editar (padrão)');
      expect(Array.from(grupo('Salas').querySelectorAll('.saea-permissions__pill')).map(texto)).toEqual([
        '1 Editar (padrão)',
        '1 outras regras',
      ]);
    });

    it('nivelPadrao: Editar em toda tela, Ocultar só em Permissões', () => {
      expect(['/painel', 'turmas', 'Permissoes/', '/permissoes'].map((id) => nivelPadrao({ id }))).toEqual([
        'edit',
        'edit',
        'hide',
        'hide',
      ]);
    });
  });

  describe('retorno da gravação', () => {
    afterEach(() => vi.useRealTimers());

    /** O selo ao lado dos botões, como "ícone texto" ("check_circle Salvo"); vazio = sem selo. */
    const selo = (tela: string) => {
      const s = linha(tela).querySelector('.saea-permissions__saved');
      if (!s) return '';
      const icone = texto(s.querySelector('.material-icons'));
      return `${icone} ${texto(s).slice(icone.length).trim()}`;
    };
    /** A cor do destaque da linha (o nível gravado ou 'error'); null = sem destaque. */
    const destaque = (tela: string) => linha(tela).querySelector('.saea-permissions__flash')?.getAttribute('data-tone') ?? null;
    const aviso = () => texto(el.querySelector('[role="status"]'));
    const todas = (nome: string, rotulo: string) => {
      Array.from(grupo(nome).querySelectorAll<HTMLButtonElement>('.saea-permissions__all-option'))
        .find((b) => texto(b) === rotulo)!
        .click();
      fixture.detectChanges();
    };
    const passar = (ms: number) => {
      vi.advanceTimersByTime(ms);
      fixture.detectChanges();
    };

    it('gravar acende a linha na cor do nível e mostra "Salvo"; os dois somem sozinhos', () => {
      vi.useFakeTimers();
      iniciar();
      buscar('joao.silva');
      expect(selo('Painel')).toBe('');
      escolherNivel('Painel', 'Ver');
      expect(selo('Painel')).toBe('check_circle Salvo');
      expect(destaque('Painel')).toBe('view');
      expect(aviso()).toBe('Painel: Ver salvo.');
      expect(selo('Planta da sala')).toBe('');

      passar(TEMPO_DO_RETORNO_MS - 1);
      expect(selo('Painel')).toBe('check_circle Salvo');
      passar(1);
      expect(selo('Painel')).toBe('');
      expect(destaque('Painel')).toBeNull();
    });

    it('clicar de novo no gravado não dá um retorno novo', () => {
      iniciar();
      buscar('joao.silva');
      escolherNivel('Painel', 'Ocultar');
      expect(destaque('Painel')).toBe('hide');
      const primeiro = linha('Painel').querySelector('.saea-permissions__saved');
      escolherNivel('Painel', 'Ocultar');
      expect(linha('Painel').querySelector('.saea-permissions__saved')).toBe(primeiro);
      expect(selo('Painel')).toBe('check_circle Salvo');
      expect(aviso()).toBe('Painel: Ocultar salvo.');
    });

    it('cada gravação recomeça o retorno: o selo é um elemento novo (a animação volta do início)', () => {
      vi.useFakeTimers();
      iniciar();
      buscar('joao.silva');
      escolherNivel('Painel', 'Ver');
      const primeiro = linha('Painel').querySelector('.saea-permissions__saved');
      passar(TEMPO_DO_RETORNO_MS - 100);
      escolherNivel('Painel', 'Editar');
      const segundo = linha('Painel').querySelector('.saea-permissions__saved');
      expect(segundo).not.toBeNull();
      expect(segundo).not.toBe(primeiro);
      expect(destaque('Painel')).toBe('edit');
      // O tempo do primeiro acabar não apaga o retorno do segundo.
      passar(100);
      expect(selo('Painel')).toBe('check_circle Salvo');
    });

    it('se falhar, a linha acende em vermelho com "Não salvou", que fica mais tempo', () => {
      vi.useFakeTimers();
      const demo = saeaDemoPermissionsStore();
      iniciar({ ...demo, demo: false, save: () => throwError(() => new HttpErrorResponse({ status: 500 })) });
      buscar('joao.silva');
      escolherNivel('Painel', 'Ver');
      expect(selo('Painel')).toBe('error Não salvou');
      expect(destaque('Painel')).toBe('error');
      expect(aviso()).toBe('Painel: não foi possível salvar.');
      passar(TEMPO_DO_RETORNO_MS);
      expect(selo('Painel')).toBe('error Não salvou');
      passar(TEMPO_DO_RETORNO_ERRO_MS - TEMPO_DO_RETORNO_MS);
      expect(selo('Painel')).toBe('');
    });

    it('trocar de usuário não mostra o retorno do outro', () => {
      iniciar();
      buscar('joao.silva');
      escolherNivel('Painel', 'Ver');
      buscar('ana.costa');
      expect(selo('Painel')).toBe('');
      escolher('user:joao.silva');
      expect(selo('Painel')).toBe('check_circle Salvo');
    });

    it('"Todas:" acende só as telas que mudaram e resume o grupo num toast', () => {
      iniciar();
      buscar('joao.silva');
      const toast = TestBed.inject(ToastService);
      const sucesso = vi.spyOn(toast, 'success');
      const nada = vi.spyOn(toast, 'info');
      todas('Telas', 'Ver');
      expect(selo('Relatório')).toBe('check_circle Salvo');
      expect(selo('Painel')).toBe('');
      expect(sucesso).toHaveBeenCalledWith('Permissões salvas', 'Telas: 1 tela em Ver para João da Silva.');
      expect(aviso()).toBe('Telas: 1 tela em Ver, salvo.');

      todas('Telas', 'Ver');
      expect(nada).toHaveBeenCalledWith('Nada mudou', 'As telas de Telas já estavam em Ver.');
    });

    it('"Todas:" com falha avisa quantas telas não salvaram (todas ou só algumas)', () => {
      const demo = saeaDemoPermissionsStore();
      // A Planta da sala falha; o resto grava.
      iniciar({
        ...demo,
        demo: false,
        save: (sujeito, tela, tipo, mudanca) =>
          tela === '/planta' ? throwError(() => new HttpErrorResponse({ status: 500 })) : demo.save(sujeito, tela, tipo, mudanca),
      });
      buscar('joao.silva');
      const toast = TestBed.inject(ToastService);
      const alerta = vi.spyOn(toast, 'warning');
      const erro = vi.spyOn(toast, 'danger');
      todas('Salas', 'Ocultar');
      expect(alerta).toHaveBeenCalledWith('Algumas telas não salvaram', 'Salas: 1 tela em Ocultar; 1 tela não. Tente de novo.');
      expect([selo('Painel'), selo('Planta da sala')]).toEqual(['check_circle Salvo', 'error Não salvou']);

      todas('Salas', 'Ver');
      // O Painel muda para Ver e grava; a Planta falha de novo.
      expect(alerta).toHaveBeenLastCalledWith('Algumas telas não salvaram', 'Salas: 1 tela em Ver; 1 tela não. Tente de novo.');
      buscar('ana.costa');
      todas('Salas', 'Ver');
      expect(erro).not.toHaveBeenCalled();
    });

    it('"Todas:" em que nada salvou é um erro', () => {
      const demo = saeaDemoPermissionsStore();
      iniciar({ ...demo, demo: false, save: () => throwError(() => new HttpErrorResponse({ status: 500 })) });
      buscar('joao.silva');
      const erro = vi.spyOn(TestBed.inject(ToastService), 'danger');
      todas('Salas', 'Ocultar');
      expect(erro).toHaveBeenCalledWith('Não foi possível salvar', 'Salas: 2 telas não salvaram. Tente de novo.');
      expect([selo('Painel'), selo('Planta da sala')]).toEqual(['error Não salvou', 'error Não salvou']);
    });
  });

  it('"Todas:" do grupo põe o mesmo nível em todas as telas dele', () => {
    iniciar();
    buscar('joao.silva');
    const todas = (nome: string, rotulo: string) => {
      const botao = Array.from(grupo(nome).querySelectorAll<HTMLButtonElement>('.saea-permissions__all-option')).find(
        (b) => texto(b) === rotulo,
      )!;
      botao.click();
      fixture.detectChanges();
    };
    todas('Salas', 'Ver');
    expect([nivel('Painel'), nivel('Planta da sala'), nivel('Relatório')]).toEqual(['Ver', 'Ver', 'Editar (padrão)']);
    todas('Salas', 'Ocultar');
    expect([nivel('Painel'), nivel('Planta da sala')]).toEqual(['Ocultar', 'Ocultar']);
  });

  /** Store em que cada gravação fica pendente até o teste responder (`responder`), na ordem. */
  function storeComGravacaoPendente() {
    const demo = saeaDemoPermissionsStore();
    const pendentes: Subject<SaeaPermissionRule | null>[] = [];
    const s: SaeaPermissionsStore = {
      ...demo,
      save: (...args) => {
        const pendente = new Subject<SaeaPermissionRule | null>();
        pendentes.push(pendente);
        return pendente.pipe(switchMap(() => demo.save(...args)));
      },
    };
    const responder = () => {
      for (const p of pendentes.splice(0)) {
        p.next(null);
        p.complete();
      }
      fixture.detectChanges();
    };
    return { s, responder, pendentes };
  }

  const contarRulesChange = () => {
    let vezes = 0;
    fixture.componentInstance.rulesChange.subscribe(() => vezes++);
    return () => vezes;
  };

  it('enquanto grava, a linha mostra um spinner e, no fim, avisa com rulesChange', () => {
    const { s, responder } = storeComGravacaoPendente();
    iniciar(s);
    const avisos = contarRulesChange();
    buscar('joao.silva');
    escolherNivel('Painel', 'Ver');
    expect(linha('Painel').querySelector('saea-spinner')).not.toBeNull();
    expect(linha('Planta da sala').querySelector('saea-spinner')).toBeNull();
    expect(avisos()).toBe(0);

    responder();
    expect(linha('Painel').querySelector('saea-spinner')).toBeNull();
    expect(nivel('Painel')).toBe('Ver');
    expect(avisos()).toBe(1);
  });

  it('"Todas:" mostra um spinner só, no cabeçalho do grupo, e avisa uma vez no fim', () => {
    const { s, responder } = storeComGravacaoPendente();
    iniciar(s);
    const avisos = contarRulesChange();
    buscar('joao.silva');
    const verTodas = Array.from(grupo('Salas').querySelectorAll<HTMLButtonElement>('.saea-permissions__all-option')).find(
      (b) => texto(b) === 'Ver',
    )!;
    verTodas.click();
    fixture.detectChanges();

    expect(grupo('Salas').querySelectorAll('.saea-permissions__group-head saea-spinner').length).toBe(1);
    expect(grupo('Salas').querySelectorAll('.saea-permissions__row saea-spinner').length).toBe(0);
    expect(verTodas.disabled).toBe(true);

    responder();
    expect(grupo('Salas').querySelector('saea-spinner')).toBeNull();
    expect([nivel('Painel'), nivel('Planta da sala')]).toEqual(['Ver', 'Ver']);
    expect(avisos()).toBe(1);
  });

  it('a gravação que falha também avisa com rulesChange', () => {
    const demo = saeaDemoPermissionsStore();
    iniciar({ ...demo, demo: false, save: () => throwError(() => new Error('offline')) });
    const avisos = contarRulesChange();
    buscar('joao.silva');
    escolherNivel('Painel', 'Ver');
    expect(linha('Painel').querySelector('saea-spinner')).toBeNull();
    expect(avisos()).toBe(1);
  });

  it('as restrições limitam o acesso da tela a filiais e cursos', () => {
    iniciar();
    buscar('joao.silva');
    expect(linha('Painel').querySelector('.saea-permissions__scope')).toBeNull();
    escolherNivel('Painel', 'Ver');
    (linha('Painel').querySelector('.saea-permissions__scope') as HTMLButtonElement).click();
    fixture.detectChanges();

    const dialogo = el.querySelector('saea-dialog')!;
    expect(texto(dialogo)).toContain('Painel');
    const marcar = (rotulo: string) => {
      const caixa = Array.from(dialogo.querySelectorAll('saea-checkbox')).find((c) => texto(c) === rotulo)!;
      (caixa.querySelector('input') as HTMLInputElement).click();
      fixture.detectChanges();
    };
    marcar('CASJ I');
    marcar('3º ano');
    const salvar = Array.from(dialogo.querySelectorAll('button')).find((b) => texto(b).includes('Salvar'))!;
    salvar.click();
    fixture.detectChanges();

    expect(el.querySelector('.saea-dialog__panel')).toBeNull();
    expect(texto(linha('Painel').querySelector('.saea-permissions__scope-text'))).toBe('Só em: Filial 2 · 1 curso');
    expect(nivel('Painel')).toBe('Ver');
    let lidas: SaeaPermissionRule[] = [];
    store.rules().subscribe((r) => (lidas = r));
    // A restrição vai nas regras que permitem (com Ver, só a de Ver; as negadas não têm onde valer).
    const permitidas = lidas.filter((r) => r.screenId === '/painel' && r.allowed);
    expect(permitidas.map((r) => r.type)).toEqual(['view']);
    expect(permitidas.every((r) => r.filiais.join() === '2')).toBe(true);
  });

  it('sem restrições na configuração, não há o botão de onde vale', () => {
    iniciar(saeaDemoPermissionsStore(), { restrictions: false });
    buscar('joao.silva');
    escolherNivel('Painel', 'Ver');
    expect(linha('Painel').querySelector('.saea-permissions__scope')).toBeNull();
  });

  it('quem só pode ver não muda nada nem busca usuário, e não aparece aviso disso', () => {
    iniciar(saeaDemoPermissionsStore({ access: { canView: true, canEdit: false }, rules: [permite(JOAO, '/painel', 'view')] }));
    expect(texto(el)).not.toContain('mas não alterá-las');
    expect(nivel('Painel')).toBe('Ver');
    expect(botaoNivel('Painel', 'Ver').disabled).toBe(true);
    expect(el.querySelector('.saea-permissions__all')).toBeNull();
    expect(el.querySelector('.saea-permissions__find')).toBeNull();
  });

  it('quem não tem acesso vê o aviso e nenhuma regra', () => {
    iniciar(saeaDemoPermissionsStore({ access: { canView: false, canEdit: false } }));
    expect(texto(el)).toContain('Você não tem acesso às permissões');
    expect(linhas().length).toBe(0);
  });

  it('se a gravação falhar, a tela volta e aparece a mensagem do backend', () => {
    const demo = saeaDemoPermissionsStore();
    const erro = new HttpErrorResponse({ status: 400, error: { message: 'Você não pode tirar o seu próprio acesso.' } });
    iniciar({ ...demo, demo: false, save: () => throwError(() => erro) });
    buscar('joao.silva');
    escolherNivel('Painel', 'Ver');
    expect(nivel('Painel')).toBe('Editar (padrão)');
    expect(botaoNivel('Painel', 'Ver').disabled).toBe(false);
    expect(texto(el)).toContain('Você não pode tirar o seu próprio acesso.');
    expect(texto(el)).not.toContain('Demonstração');
  });

  it('a busca acha o usuário pelo login e já o escolhe', () => {
    iniciar();
    buscar('joao.silva');
    expect(select().value).toBe('user:joao.silva');
    expect(select().selectedOptions[0].textContent).toContain('João da Silva (joao.silva)');

    buscar('ninguem');
    expect(texto(el)).toContain('Nenhum usuário "ninguem" no RM.');
  });

  it('quem pode alterar sincroniza as telas ao abrir e é avisado das que sumiram do app', () => {
    let enviadas: readonly SaeaScreen[] = [];
    const sync = (screens: readonly SaeaScreen[]) => {
      enviadas = screens;
      return of<SaeaScreensSyncResult>({ added: ['painel'], updated: [], notInApp: ['copiar-ano'] });
    };
    iniciar({ ...saeaDemoPermissionsStore(), syncScreens: sync });
    expect(enviadas.map((s) => s.id)).toEqual(['/painel', '/planta', '/relatorio', '/permissoes']);
    expect(texto(el)).toContain('telas guardadas que este app não tem mais: copiar-ano');
  });

  it('se as regras não carregarem, mostra o erro com "Tentar de novo"', () => {
    iniciar({ ...saeaDemoPermissionsStore(), rules: () => throwError(() => new Error('offline')) });
    expect(texto(el)).toContain('Não foi possível carregar as permissões');
    expect(texto(el.querySelector('saea-empty-state button'))).toContain('Tentar de novo');
  });

  describe('Unidade, abas e unidades e séries (Modelo A)', () => {
    const unidade = () => combo(el.querySelector('.saea-permissions__unit'));
    const quem = () => combo(el.querySelector('.saea-permissions__subject'));
    const opcoes = (s: Combo) => s.options.filter((o) => !!o.value).map((o) => texto(o));
    const escolherEm = (s: Combo, valor: string) => s.escolher(valor);
    const abas = () => Array.from(el.querySelectorAll<HTMLButtonElement>('saea-tabs [role="tab"]'));
    const abrirAba = (rotulo: string) => {
      abas().find((a) => texto(a).endsWith(rotulo))!.click();
      fixture.detectChanges();
    };
    const painelTelas = () => el.querySelector('#saea-permissions-panel-telas') as HTMLElement;
    const painelUnidades = () => el.querySelector('#saea-permissions-panel-unidades') as HTMLElement;
    const painel = () => fixture.debugElement.query(By.directive(UnidadesSeriesComponent))?.componentInstance as UnidadesSeriesComponent | undefined;
    /** O confirmar responde numa promise: deixa ela andar e redesenha. */
    const esperar = async () => {
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    const marcarUnidade = (nome: string) => {
      const caixa = Array.from(el.querySelectorAll('.us-filial-linha saea-checkbox')).find((c) => texto(c) === nome)!;
      (caixa.querySelector('input') as HTMLInputElement).click();
      fixture.detectChanges();
    };

    it('o usuário tem as abas Telas e Unidades e séries; os dois painéis ficam montados', () => {
      iniciar();
      responderEscopo();
      buscar('joao.silva');
      expect(abas().map(texto)).toEqual(['dashboard Telas', 'apartment Unidades e séries']);
      expect(abas()[0].getAttribute('aria-selected')).toBe('true');
      expect(painelTelas().hidden).toBe(false);
      expect(painelUnidades().hidden).toBe(true);
      expect(painel()).toBeDefined();

      abrirAba('Unidades e séries');
      expect(painelTelas().hidden).toBe(true);
      expect(painelUnidades().hidden).toBe(false);
      expect(painelUnidades().getAttribute('aria-labelledby')).toBe('saea-permissions-tab-unidades');

      // A aba continua a mesma ao passar para outro usuário.
      buscar('ana.costa');
      expect(texto(el.querySelector('.saea-permissions__who'))).toBe('Usuário Ana Costa ana.costa');
      expect(painelUnidades().hidden).toBe(false);
    });

    it('perfil do RM não tem abas nem o resumo das unidades', () => {
      iniciar(saeaDemoPermissionsStore({ rules: [permite(COORDENACAO, '/painel', 'view')] }), { profiles: true });
      responderEscopo();
      expect(texto(el.querySelector('.saea-permissions__who'))).toContain('Coordenação');
      expect(el.querySelector('saea-tabs')).toBeNull();
      expect(el.querySelector('app-unidades-series')).toBeNull();
      // Um painel só, as telas, sem papel de aba.
      const paineis = Array.from(el.querySelectorAll<HTMLElement>('.saea-permissions__panel'));
      expect(paineis.map((p) => [p.hidden, p.getAttribute('role')])).toEqual([[false, null]]);
    });

    it('de quem é o acesso fica no cabeçalho do primeiro grupo, sem a faixa de antes', () => {
      iniciar();
      responderEscopo();
      buscar('joao.silva');
      expect(el.querySelector('.saea-permissions__who-bar')).toBeNull();
      expect(el.querySelector('saea-badge')).toBeNull();
      expect(el.querySelectorAll('.saea-permissions__who').length).toBe(1);
      const primeiro = grupos()[0];
      expect(texto(primeiro.querySelector('.saea-permissions__group-name'))).toBe('Salas');
      const quemE = primeiro.querySelector('.saea-permissions__summary .saea-permissions__who')!;
      expect(texto(quemE)).toBe('Usuário João da Silva joao.silva');
      expect(quemE.getAttribute('title')).toBe('João da Silva (joao.silva)');
    });

    it('quem só tem a restrição de unidades entra na lista, com "· N unidades", e a aba mostra o gravado', () => {
      const gravado = [
        { codFilial: 2, series: [] },
        { codFilial: 3, series: [{ codCurso: '3', codHabilitacao: '1' }] },
      ];
      iniciar();
      responderEscopo([{ codUsuario: 'MARIA.LIMA', nome: 'Maria Lima', filiais: gravado }]);
      expect(opcoes(quem())).toEqual(['Maria Lima (MARIA.LIMA) · 2 unidades']);

      escolher('user:maria.lima');
      expect(texto(el.querySelector('.saea-permissions__who'))).toBe('Usuário Maria Lima MARIA.LIMA');
      abrirAba('Unidades e séries');
      expect(painel()!.gravado()).toEqual(gravado);
      expect(painel()!.temRestricaoGravada()).toBe(true);
    });

    it('a Unidade lista as do RM; escolhida, o Usuário traz todos dela, com o cargo, lidos uma vez só', () => {
      iniciar();
      expect(unidade().disabled).toBe(true);
      expect(unidade().placeholder).toBe('Carregando as unidades…');
      responderEscopo();
      expect(unidade().disabled).toBe(false);
      expect(opcoes(unidade())).toEqual(['SAEA', 'CASJ - UNIDADE I', 'LICEU']);
      expect(texto(el.querySelector('.saea-permissions__subject .saea-search-select__message'))).toBe(
        'Quem já tem regra. Escolha a unidade para ver todos dela.',
      );

      escolherEm(unidade(), '2');
      const pedido = http.expectOne(`${API_ESCOPO}/usuarios?filial=2`);
      expect(quem().disabled).toBe(true);
      expect(quem().placeholder).toBe('Carregando os usuários…');
      pedido.flush([
        { codUsuario: 'maria.lima', nome: 'Maria Lima', funcao: 'Professora' },
        { codUsuario: 'joao.silva', nome: 'João da Silva', funcao: null },
      ]);
      fixture.detectChanges();
      expect(quem().disabled).toBe(false);
      expect(opcoes(quem())).toEqual(['Maria Lima · Professora', 'João da Silva']);
      expect(el.querySelector('.saea-permissions__subject .saea-search-select__message')).toBeNull();

      // Escolher na lista da unidade abre o usuário, como achar pela busca.
      escolherEm(quem(), 'user:maria.lima');
      expect(texto(el.querySelector('.saea-permissions__who'))).toBe('Usuário Maria Lima maria.lima');
      expect(quem().value).toBe('user:maria.lima');
      expect(grupos().length).toBeGreaterThan(0);

      escolherEm(unidade(), '3');
      http.expectOne(`${API_ESCOPO}/usuarios?filial=3`).flush([]);
      fixture.detectChanges();
      expect(quem().placeholder).toBe('Ninguém desta unidade no RM');

      // Voltar a uma unidade já lida não vai ao RM de novo.
      escolherEm(unidade(), '2');
      http.expectNone(`${API_ESCOPO}/usuarios?filial=2`);
      expect(opcoes(quem())).toEqual(['Maria Lima · Professora', 'João da Silva']);
    });

    it('se a consulta dos usuários da unidade falhar, o erro aparece no Usuário e a busca volta para quem tem regra', () => {
      iniciar();
      responderEscopo();
      escolherEm(unidade(), '2');
      http
        .expectOne(`${API_ESCOPO}/usuarios?filial=2`)
        .flush({ message: 'Não foi possível ler os usuários da unidade no RM (consulta API.PERM.USUFIL).' }, { status: 502, statusText: 'Bad Gateway' });
      fixture.detectChanges();
      expect(quem().disabled).toBe(false);
      expect(quem().placeholder).toBe('Não foi possível ler');
      expect(texto(el.querySelector('.saea-permissions__subject .saea-search-select__message--error'))).toContain('API.PERM.USUFIL');

      buscar('joao.silva');
      expect(unidade().value).toBe('');
      expect(quem().value).toBe('user:joao.silva');
      expect(el.querySelector('.saea-permissions__subject .saea-search-select__message--error')).toBeNull();
    });

    it('com unidades e séries não salvas, trocar de usuário pergunta; "Continuar editando" fica nele', async () => {
      iniciar();
      responderEscopo();
      buscar('joao.silva');
      buscar('ana.costa');
      escolher('user:joao.silva');
      abrirAba('Unidades e séries');
      marcarUnidade('CASJ - UNIDADE I');
      expect(texto(el)).toContain('Mudanças não salvas');

      confirmar.mockResolvedValueOnce(false);
      escolher('user:ana.costa');
      await esperar();
      expect(confirmar).toHaveBeenCalledWith(expect.objectContaining({ title: 'Descartar as mudanças?' }));
      expect(texto(el.querySelector('.saea-permissions__who'))).toBe('Usuário João da Silva joao.silva');
      expect(quem().value).toBe('user:joao.silva');
      expect(texto(el)).toContain('Mudanças não salvas');

      // Descartar: passa para a outra, sem o rascunho de antes.
      escolher('user:ana.costa');
      await esperar();
      expect(texto(el.querySelector('.saea-permissions__who'))).toBe('Usuário Ana Costa ana.costa');
      expect(texto(el)).not.toContain('Mudanças não salvas');
    });

    it('sem mudanças, troca de usuário sem perguntar', () => {
      iniciar();
      responderEscopo();
      buscar('joao.silva');
      buscar('ana.costa');
      abrirAba('Unidades e séries');
      escolher('user:joao.silva');
      expect(confirmar).not.toHaveBeenCalled();
      expect(texto(el.querySelector('.saea-permissions__who'))).toBe('Usuário João da Silva joao.silva');
    });

    it('salvar as unidades atualiza o resumo e a lista de quem tem regra', async () => {
      iniciar();
      responderEscopo();
      buscar('joao.silva');
      abrirAba('Unidades e séries');
      marcarUnidade('LICEU');
      Array.from(el.querySelectorAll<HTMLButtonElement>('.us-acoes button'))
        .find((b) => texto(b).includes('Salvar unidades'))!
        .click();
      fixture.detectChanges();

      const pedido = http.expectOne(`${API_ESCOPO}/colaboradores/joao.silva`);
      expect(pedido.request.method).toBe('PUT');
      expect(pedido.request.body).toEqual({ filiais: [{ codFilial: 3, series: [] }] });
      pedido.flush({ codUsuario: 'joao.silva', nome: 'João da Silva', filiais: [{ codFilial: 3, series: [] }] });
      await esperar();

      expect(texto(quem().selectedOptions[0])).toBe('João da Silva (joao.silva) · 1 unidade');
      expect(texto(el)).not.toContain('Mudanças não salvas');
    });

    it('se as unidades e séries não carregarem, a aba mostra o erro com "Tentar de novo", e as telas seguem', () => {
      iniciar();
      http.expectOne(`${API_ESCOPO}/opcoes`).flush(OPCOES_ESCOPO);
      http.expectOne(`${API_ESCOPO}/colaboradores`).flush({ message: 'O RM não respondeu.' }, { status: 502, statusText: 'Bad Gateway' });
      fixture.detectChanges();
      expect(unidade().disabled).toBe(true);
      expect(unidade().placeholder).toBe('Unidades indisponíveis');

      buscar('joao.silva');
      expect(nivel('Painel')).toBe('Editar (padrão)');
      abrirAba('Unidades e séries');
      expect(texto(painelUnidades().querySelector('saea-alert'))).toContain('O RM não respondeu.');
      expect(painel()).toBeUndefined();

      Array.from(painelUnidades().querySelectorAll('button'))
        .find((b) => texto(b).includes('Tentar de novo'))!
        .click();
      fixture.detectChanges();
      responderEscopo();
      expect(painel()).toBeDefined();
    });

    it('quem só pode ver Permissões vê as unidades e séries, mas não muda', () => {
      iniciar(saeaDemoPermissionsStore({ access: { canView: true, canEdit: false }, rules: [permite(JOAO, '/painel', 'view')] }));
      responderEscopo();
      abrirAba('Unidades e séries');
      expect(painel()!.podeEditar()).toBe(false);
      expect(el.querySelector('.us-dica--leitura')).not.toBeNull();
      expect(el.querySelector('.us-acoes')).toBeNull();
    });
  });
});
