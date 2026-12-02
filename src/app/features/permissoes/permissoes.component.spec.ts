import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Routes, provideRouter } from '@angular/router';
import { Subject, of, switchMap, throwError } from 'rxjs';
import { ToastService } from '../../core/services/toast.service';
import { PermissoesComponent, TEMPO_DO_RETORNO_ERRO_MS, TEMPO_DO_RETORNO_MS, nivelPadrao } from './permissoes.component';
import { rotaPermissoes } from './permissoes.routes';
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

describe('PermissoesComponent', () => {
  let fixture: ComponentFixture<PermissoesComponent>;
  let el: HTMLElement;
  let store: SaeaPermissionsStore;

  function iniciar(s: SaeaPermissionsStore = saeaDemoPermissionsStore(), config: SaeaPermissionsConfig = {}): void {
    store = s;
    TestBed.configureTestingModule({
      providers: [provideRouter(ROUTES), provideSaeaPermissions({ ...config, store: () => s })],
    });
    fixture = TestBed.createComponent(PermissoesComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  }

  const texto = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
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
    return texto(marcado) + (marcado.classList.contains('saea-permissions__level--padrao') ? ' (padrão)' : '');
  };
  const botaoNivel = (tela: string, rotulo: string) =>
    Array.from(linha(tela).querySelectorAll<HTMLButtonElement>('.saea-permissions__level')).find((b) => texto(b) === rotulo)!;
  const escolherNivel = (tela: string, rotulo: string) => {
    botaoNivel(tela, rotulo).click();
    fixture.detectChanges();
  };
  const select = () => el.querySelector('saea-select select') as HTMLSelectElement;
  const escolher = (valor: string) => {
    select().value = valor;
    select().dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };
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
    expect(texto(el.querySelector('saea-select'))).toContain('Usuário');
    expect(texto(el.querySelector('saea-select'))).not.toContain('perfil');
    expect(Array.from(select().options).filter((o) => o.value.startsWith('profile:'))).toEqual([]);
    expect(texto(el)).toContain('Escolha um usuário');
    expect(texto(el)).toContain('busque outro pelo login ou CPF');
    expect(grupos().length).toBe(0);
  });

  it('regras de perfil que existirem não aparecem na lista', () => {
    iniciar(saeaDemoPermissionsStore({ rules: [permite(COORDENACAO, '/painel', 'view')] }));
    expect(Array.from(select().options).filter((o) => o.value.startsWith('profile:'))).toEqual([]);
    expect(texto(el)).toContain('Escolha um usuário');
  });

  it('com profiles: true e um store sem sistemas, lê todos os perfis de uma vez e o primeiro abre', () => {
    iniciar({ ...saeaDemoPermissionsStore(), systems: undefined }, { profiles: true });
    expect(el.querySelector('.saea-permissions__system')).toBeNull();
    expect(texto(el.querySelector('saea-select'))).toContain('Perfil');
    expect(select().value).toBe('profile:p:analista_dp');
    expect(nivel('Painel')).toBe('Editar (padrão)');
  });

  describe('com o select de sistema (GSISTEMA)', () => {
    const sistema = () => el.querySelector('.saea-permissions__system select') as HTMLSelectElement;
    const quem = () => el.querySelector('.saea-permissions__subject select') as HTMLSelectElement;
    const perfil = () => el.querySelector('.saea-permissions__profile select') as HTMLSelectElement;
    const valores = (s: HTMLSelectElement) => Array.from(s.options).map((o) => o.value).filter((v) => !!v);
    const escolherEm = (s: HTMLSelectElement, valor: string) => {
      s.value = valor;
      s.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };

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
      expect(Array.from(sistema().options).map((o) => o.textContent?.trim())).toContain('TOTVS Folha de Pagamento (P)');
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

    it('Sistema, Perfil, Usuário e Adicionar usuário, nessa ordem; perfil e usuário, um de cada vez', () => {
      iniciar(saeaDemoPermissionsStore(), { profiles: true });
      const rotulos = Array.from(el.querySelectorAll('.saea-permissions__bar saea-select, .saea-permissions__bar saea-input')).map(
        (c) => texto(c.querySelector('label')),
      );
      expect(rotulos).toEqual(['Sistema do RM', 'Perfil', 'Usuário', 'Adicionar']);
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

  it('cada nível grava os quatro tipos, e clicar de novo tira a regra e volta ao padrão', () => {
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
    expect(nivel('Planta da sala')).toBe('Editar (padrão)');
    expect(regras('/planta')).toEqual({});
  });

  it('cada usuário guarda a sua escolha', () => {
    iniciar();
    buscar('joao.silva');
    escolherNivel('Painel', 'Editar');
    buscar('ana.costa');
    expect(select().value).toBe('user:ana.costa');
    expect(nivel('Painel')).toBe('Editar (padrão)');
    escolher('user:joao.silva');
    expect(nivel('Painel')).toBe('Editar');
  });

  it('Ver + Alterar já conta como Editar (as regras de antes)', () => {
    iniciar(saeaDemoPermissionsStore({ rules: [permite(JOAO, '/permissoes', 'view'), permite(JOAO, '/permissoes', 'update')] }));
    expect(select().value).toBe('user:joao.silva');
    expect(nivel(SAEA_PERMISSIONS_MENU_ITEM.label)).toBe('Editar');
  });

  describe('padrão (tela sem regra gravada)', () => {
    it('toda tela vem em Editar, mais claro e com a dica; Permissões vem em Ocultar', () => {
      iniciar();
      buscar('joao.silva');
      expect(['Painel', 'Planta da sala', 'Relatório'].map(nivel)).toEqual(['Editar (padrão)', 'Editar (padrão)', 'Editar (padrão)']);
      expect(nivel(SAEA_PERMISSIONS_MENU_ITEM.label)).toBe('Ocultar (padrão)');
      // Marcado (aria-pressed), mas com a classe do padrão, e só ele na linha.
      const editar = botaoNivel('Painel', 'Editar');
      expect(editar.classList).toContain('saea-permissions__level--active');
      expect(editar.title).toBe('Padrão: sem regra gravada. Clique para gravar a regra.');
      expect(botaoNivel('Painel', 'Ver').getAttribute('aria-pressed')).toBe('false');
      expect(botaoNivel('Painel', 'Ver').title).toBe('');
      expect(texto(el)).toContain('Marcado mais claro é o padrão, sem regra gravada');
      expect(Array.from(grupo('Configurações').querySelectorAll('.saea-permissions__pill')).map(texto)).toEqual(['1 Ocultar (padrão)']);
    });

    it('clicar no padrão grava a regra (o botão fica cheio); clicar de novo tira e volta ao padrão', () => {
      iniciar();
      buscar('joao.silva');
      escolherNivel('Painel', 'Editar');
      expect(nivel('Painel')).toBe('Editar');
      expect(regras('/painel')).toEqual({ view: true, create: true, update: true, delete: true });
      expect(botaoNivel('Painel', 'Editar').title).toBe('Clique de novo para tirar a regra e voltar ao padrão');

      escolherNivel('Painel', 'Editar');
      expect(nivel('Painel')).toBe('Editar (padrão)');
      expect(regras('/painel')).toEqual({});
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

    it('clicar de novo no gravado tira a regra: "Voltou ao padrão", na cor do padrão', () => {
      iniciar();
      buscar('joao.silva');
      escolherNivel('Painel', 'Ocultar');
      expect(destaque('Painel')).toBe('hide');
      escolherNivel('Painel', 'Ocultar');
      expect(selo('Painel')).toBe('check_circle Voltou ao padrão');
      expect(destaque('Painel')).toBe('edit');
      expect(aviso()).toBe('Painel: regra tirada, voltou ao padrão (Editar).');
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
    escolherNivel('Painel', 'Editar');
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
    expect(nivel('Painel')).toBe('Editar');
    let lidas: SaeaPermissionRule[] = [];
    store.rules().subscribe((r) => (lidas = r));
    expect(lidas.filter((r) => r.screenId === '/painel').every((r) => r.filiais.join() === '2')).toBe(true);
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
});
