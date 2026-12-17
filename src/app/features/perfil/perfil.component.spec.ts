import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Location } from '@angular/common';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideSaeaBiometrics } from '@sistemas-saea/saea-design-system/biometrics';
import { AuthUser } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { MinhasPermissoesService } from '../../core/services/minhas-permissoes.service';
import { ToastService } from '../../core/services/toast.service';
import { PerfilUsuario, StatusUsuario, UsuarioService } from '../../core/services/usuario.service';
import { PerfilComponent, formatarChapa } from './perfil.component';

describe('PerfilComponent (Meu perfil)', () => {
  const status = signal<StatusUsuario>('ok');
  const nome = signal<string | null>('FULANO DE TAL SILVA');
  const foto = signal<string | null>(null);
  const PERFIL: PerfilUsuario = {
    chapa: '12345',
    funcao: 'Coordenador pedagógico',
    unidade: 'Sede',
    secao: 'Coordenação · Fundamental II',
    email: 'fulano@exemplo.org',
  };
  const perfil = signal<PerfilUsuario>(PERFIL);
  const currentUser = signal<AuthUser | null>({ id: 'fulano.silva', nome: 'fulano.silva', email: '', username: '123.456.789-00' });
  const toast = { success: vi.fn(), warning: vi.fn() };

  let fixture: ComponentFixture<PerfilComponent>;
  let el: HTMLElement;

  const texto = () => el.textContent?.replace(/\s+/g, ' ') ?? '';
  const valor = (rotulo: string) =>
    Array.from(el.querySelectorAll('.perfil-linha'))
      .find((linha) => linha.querySelector('dt')?.textContent?.trim() === rotulo)
      ?.querySelector('dd')
      ?.textContent?.replace(/\s+/g, ' ')
      .trim();

  function render(): void {
    fixture.detectChanges();
  }

  beforeEach(() => {
    status.set('ok');
    nome.set('FULANO DE TAL SILVA');
    foto.set(null);
    perfil.set(PERFIL);
    toast.success.mockClear();
    toast.warning.mockClear();

    TestBed.configureTestingModule({
      imports: [PerfilComponent],
      providers: [
        { provide: UsuarioService, useValue: { status, nome, foto, perfil } },
        { provide: AuthService, useValue: { currentUser } },
        { provide: MinhasPermissoesService, useValue: { podeVerTela: () => true } },
        { provide: ToastService, useValue: toast },
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideSaeaBiometrics({ apiUrl: 'https://api.teste/api', route: 'auth/biometria', storageKey: 'teste.biometria' }),
      ],
    });
    fixture = TestBed.createComponent(PerfilComponent);
    el = fixture.nativeElement;
    render();
  });

  it('mostra o nome, a função, a unidade e os dados do cadastro', () => {
    expect(el.querySelector('h1')?.textContent).toBe('Meu perfil');
    expect(el.querySelector('.perfil-nome')?.textContent?.trim()).toBe('FULANO DE TAL SILVA');
    expect(el.querySelector('.perfil-funcao')?.textContent?.trim()).toBe('Coordenador pedagógico');
    expect(el.querySelector('.perfil-chip')?.textContent?.trim()).toBe('Sede');
    expect(el.querySelector('.perfil-chapa .perfil-mono')?.textContent).toBe('00012345');
    expect(el.querySelector('.perfil-copiar')?.getAttribute('aria-label')).toBe('Copiar chapa');
    expect(valor('Unidade')).toBe('Sede');
    expect(valor('Seção')).toBe('Coordenação · Fundamental II');
    expect(valor('E-mail')).toBe('fulano@exemplo.org');
  });

  it('o Usuário é o CODUSUARIO, e não o que foi digitado no login (um CPF, por exemplo)', () => {
    expect(valor('Usuário')).toBe('fulano.silva');
    expect(texto()).not.toContain('123.456.789-00');
  });

  it('sem foto mostra as iniciais; com foto, a imagem', () => {
    expect(el.querySelector('.perfil-foto')?.textContent?.trim()).toBe('FS');
    foto.set('data:image/jpeg;base64,/9j/4AAQ');
    render();
    expect(el.querySelector('.perfil-foto img')?.getAttribute('src')).toBe('data:image/jpeg;base64,/9j/4AAQ');
  });

  it('campo vazio no cadastro aparece como "—", sem botão de copiar', () => {
    perfil.set({ chapa: null, funcao: null, unidade: null, secao: null, email: null });
    render();
    expect(valor('Chapa')).toBe('—');
    expect(valor('Seção')).toBe('—');
    expect(el.querySelector('.perfil-copiar')).toBeNull();
    expect(el.querySelector('.perfil-chip')).toBeNull();
  });

  it('copiar a chapa põe os 8 dígitos na área de transferência e avisa', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    el.querySelector<HTMLButtonElement>('.perfil-copiar')!.click();
    await Promise.resolve();

    expect(writeText).toHaveBeenCalledWith('00012345');
    expect(toast.success).toHaveBeenCalledWith('Chapa copiada.');
  });

  it('enquanto carrega, avisa no lugar dos dados', () => {
    status.set('carregando');
    render();
    expect(texto()).toContain('Carregando os seus dados');
    expect(el.querySelector('.perfil-dados')).toBeNull();
  });

  it('se a consulta falhou, usa o nome do login e avisa, sem esconder a tela', () => {
    status.set('indisponivel');
    nome.set(null);
    render();
    expect(el.querySelector('.perfil-nome')?.textContent?.trim()).toBe('Fulano Silva');
    expect(texto()).toContain('Não foi possível carregar os seus dados agora.');
    expect(el.querySelector('saea-biometric-devices')).not.toBeNull();
  });

  it('a biometria da lib fica ao lado, para quem está logado', () => {
    expect(el.querySelector('saea-biometric-devices')).not.toBeNull();
  });

  it('Voltar sem tela anterior no app vai para a primeira tela liberada', () => {
    const router = TestBed.inject(Router);
    const navegar = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const back = vi.spyOn(TestBed.inject(Location), 'back');

    el.querySelector<HTMLButtonElement>('.perfil-voltar')!.click();

    expect(back).not.toHaveBeenCalled();
    expect(navegar).toHaveBeenCalledTimes(1);
  });
});

describe('formatarChapa', () => {
  it.each([
    ['12345', '00012345'],
    ['00012345', '00012345'],
    ['A-12', 'A-12'],
    [null, null],
  ])('%s vira %s', (chapa, esperado) => {
    expect(formatarChapa(chapa)).toBe(esperado);
  });
});

describe('rota do perfil', () => {
  it('fica nas rotas do app, fora do menu e das Permissões, e abre sem o menu lateral', async () => {
    const { routes } = await import('../../app.routes');
    const rota = routes.find((r) => r.path === 'perfil');
    expect(rota?.data).toEqual({ breadcrumb: 'Meu perfil', saeaMenu: false, semMenuLateral: true });
  });
});
