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
  const itens = () => Array.from(menu()!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
  /** O texto do item sem o nome do ícone ("logout Sair" vira "Sair"). */
  const nomes = () => itens().map((i) => i.textContent?.replace(/\s+/g, ' ').replace(/^\S+ /, '').trim());
  const item = (nome: string) => itens().find((i) => i.textContent?.includes(nome))!;

  function render(): void {
    fixture.detectChanges();
  }

  beforeEach(() => {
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

  it('clicar na foto abre o menu com Meu perfil e Sair', () => {
    expect(menu()).toBeNull();
    avatar().click();
    render();

    expect(avatar().getAttribute('aria-expanded')).toBe('true');
    expect(nomes()).toEqual(['Meu perfil', 'Sair']);
  });

  it('com Ver na tela Permissões, o menu tem "Permissões" entre Meu perfil e Sair e abre a tela (as unidades e séries são uma aba dela)', () => {
    podeVerPermissoes.set(true);
    const navegar = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    avatar().click();
    render();

    expect(nomes()).toEqual(['Meu perfil', 'Permissões', 'Sair']);

    item('Permissões').click();
    render();
    expect(navegar).toHaveBeenCalledWith('/permissoes');
    expect(menu()).toBeNull();
  });

  it('o avatar não tem mais o aviso de novidade (ele foi para o sino do cabeçalho)', () => {
    podeVerPermissoes.set(true);
    render();
    expect(el.querySelector('.saea-header-avatar-novidade')).toBeNull();
    expect(avatar().getAttribute('aria-label')).toBe('Menu de BRUNO OLIVEIRA SANTOS');
    avatar().click();
    render();
    expect(el.querySelector('.saea-header-novidade')).toBeNull();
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
    item('Sair').click();
    render();

    expect(logout).toHaveBeenCalledTimes(1);
    expect(menu()).toBeNull();
  });

  it('Meu perfil fecha o menu e abre a tela do perfil', () => {
    const navegar = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    avatar().click();
    render();
    item('Meu perfil').click();
    render();

    expect(navegar).toHaveBeenCalledWith('/perfil');
    expect(menu()).toBeNull();
    expect(logout).not.toHaveBeenCalled();
  });
});
