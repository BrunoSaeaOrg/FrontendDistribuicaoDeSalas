import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthUser } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { MinhasPermissoesService } from '../../core/services/minhas-permissoes.service';
import { StatusUsuario, UsuarioService } from '../../core/services/usuario.service';
import { UserAvatarComponent } from './user-avatar.component';

describe('UserAvatarComponent', () => {
  const status = signal<StatusUsuario>('ok');
  const nome = signal<string | null>('BRUNO OLIVEIRA SANTOS');
  const foto = signal<string | null>(null);
  const currentUser = signal<AuthUser | null>({
    id: 'bruno.oliveira',
    nome: 'bruno.oliveira',
    email: '',
    username: 'bruno.oliveira',
  });
  const logout = vi.fn();
  const podeVerPermissoes = signal(false);

  let fixture: ComponentFixture<UserAvatarComponent>;
  let el: HTMLElement;

  const avatar = () => el.querySelector<HTMLButtonElement>('.saea-header-avatar')!;
  const menu = () => el.querySelector<HTMLElement>('.saea-header-menu');

  function render(): void {
    fixture.detectChanges();
  }

  beforeEach(() => {
    // A novidade das permissões guarda no navegador o que a pessoa já viu.
    localStorage.clear();
    status.set('ok');
    nome.set('BRUNO OLIVEIRA SANTOS');
    foto.set(null);
    logout.mockClear();
    podeVerPermissoes.set(false);

    TestBed.configureTestingModule({
      imports: [UserAvatarComponent],
      providers: [
        { provide: UsuarioService, useValue: { status, nome, foto } },
        { provide: AuthService, useValue: { currentUser, logout } },
        { provide: MinhasPermissoesService, useValue: { podeVerPermissoes } },
        provideRouter([]),
      ],
    });
    fixture = TestBed.createComponent(UserAvatarComponent);
    el = fixture.nativeElement;
    document.body.appendChild(el);
    render();
  });

  afterEach(() => el.remove());

  it('sem foto mostra as iniciais da primeira e da última palavra', () => {
    expect(avatar().textContent?.trim()).toBe('BS');
    expect(avatar().title).toBe('BRUNO OLIVEIRA SANTOS');
    expect(avatar().getAttribute('aria-label')).toBe('Menu de BRUNO OLIVEIRA SANTOS');
  });

  it('com uma palavra só usa as duas primeiras letras', () => {
    nome.set('BRUNO');
    render();
    expect(avatar().textContent?.trim()).toBe('BR');
  });

  it('enquanto a consulta não respondeu o círculo fica vazio', () => {
    status.set('carregando');
    nome.set(null);
    render();
    expect(avatar().textContent?.trim()).toBe('');
    expect(avatar().querySelector('img')).toBeNull();
  });

  it('se a consulta falhou as iniciais saem do login formatado', () => {
    status.set('indisponivel');
    nome.set(null);
    render();
    expect(avatar().textContent?.trim()).toBe('BO');
    expect(avatar().title).toBe('Bruno Oliveira');
  });

  it('com foto mostra a imagem e volta para as iniciais se ela não abrir', () => {
    foto.set('data:image/jpeg;base64,/9j/4AAQ');
    render();
    const img = avatar().querySelector('img')!;
    expect(img.getAttribute('src')).toBe('data:image/jpeg;base64,/9j/4AAQ');

    img.dispatchEvent(new Event('error'));
    render();
    expect(avatar().querySelector('img')).toBeNull();
    expect(avatar().textContent?.trim()).toBe('BS');
  });

  it('clicar na foto abre o menu só com o Sair', () => {
    expect(menu()).toBeNull();
    avatar().click();
    render();

    expect(avatar().getAttribute('aria-expanded')).toBe('true');
    const itens = menu()!.querySelectorAll('[role="menuitem"]');
    expect(itens.length).toBe(1);
    expect(itens[0].textContent).toContain('Sair');
  });

  it('com Ver na tela Permissões, o menu tem "Permissões" e "Filiais e séries" antes do Sair e abre as telas', () => {
    podeVerPermissoes.set(true);
    const navegar = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const itens = () => Array.from(menu()!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    avatar().click();
    render();

    expect(itens().map((i) => i.textContent?.replace(/\s+/g, ' ').replace(/^\S+ /, '').trim())).toEqual([
      'Permissões',
      'Filiais e séries',
      'Sair',
    ]);

    itens()[0].click();
    render();
    expect(navegar).toHaveBeenCalledWith('/permissoes');
    expect(menu()).toBeNull();

    avatar().click();
    render();
    itens()[1].click();
    render();
    expect(navegar).toHaveBeenCalledWith('/filiais-series');
    expect(menu()).toBeNull();
  });

  describe('novidade das permissões', () => {
    const ponto = () => el.querySelector('.saea-header-avatar-novidade');
    const cartao = () => el.querySelector<HTMLElement>('.saea-header-novidade');
    const botao = (rotulo: string) =>
      Array.from(cartao()!.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes(rotulo))!;

    it('sem acesso a Permissões, nem ponto nem cartão', () => {
      expect(ponto()).toBeNull();
      avatar().click();
      render();
      expect(cartao()).toBeNull();
    });

    it('com acesso, o ponto pulsa no avatar e o cartão abre no topo do menu com os dias que faltam', () => {
      podeVerPermissoes.set(true);
      render();
      expect(ponto()).not.toBeNull();
      expect(avatar().getAttribute('aria-label')).toBe('Menu de BRUNO OLIVEIRA SANTOS (tem novidade)');

      avatar().click();
      render();
      const texto = cartao()!.textContent!.replace(/\s+/g, ' ');
      expect(texto).toContain('Novidade');
      expect(texto).toContain('Você tem acesso às Permissões');
      expect(texto).toContain('Este aviso fica aqui por mais 7 dias.');
      expect(menu()!.firstElementChild).toBe(cartao());
      // Ver o cartão não encerra: ele volta na próxima abertura do menu.
      document.body.click();
      render();
      avatar().click();
      render();
      expect(cartao()).not.toBeNull();
    });

    it('"Agora não" tira o cartão e o ponto, e o menu continua aberto', () => {
      podeVerPermissoes.set(true);
      avatar().click();
      render();
      botao('Agora não').click();
      render();
      expect(cartao()).toBeNull();
      expect(ponto()).toBeNull();
      expect(menu()).not.toBeNull();
      expect(avatar().getAttribute('aria-label')).toBe('Menu de BRUNO OLIVEIRA SANTOS');
    });

    it('"Abrir Permissões" abre a tela e encerra a novidade', () => {
      podeVerPermissoes.set(true);
      const navegar = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      avatar().click();
      render();
      botao('Abrir Permissões').click();
      render();
      expect(navegar).toHaveBeenCalledWith('/permissoes');
      expect(menu()).toBeNull();
      expect(ponto()).toBeNull();
      expect(localStorage.getItem('distribuicao.novidadePermissoes.encerrada.bruno.oliveira')).toBe('1');
    });

    it('abrir Filiais e séries pelo item do menu também encerra', () => {
      podeVerPermissoes.set(true);
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      avatar().click();
      render();
      Array.from(menu()!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
        .find((b) => b.textContent?.includes('Filiais e séries'))!
        .click();
      render();
      expect(ponto()).toBeNull();
    });
  });

  it('o menu fecha ao clicar fora e com Esc', () => {
    avatar().click();
    render();
    document.body.click();
    render();
    expect(menu()).toBeNull();

    avatar().click();
    render();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    render();
    expect(menu()).toBeNull();
  });

  it('Sair fecha o menu e desloga', () => {
    avatar().click();
    render();
    menu()!.querySelector<HTMLButtonElement>('[role="menuitem"]')!.click();
    render();

    expect(logout).toHaveBeenCalledTimes(1);
    expect(menu()).toBeNull();
  });
});
