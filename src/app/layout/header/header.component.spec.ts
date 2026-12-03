import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../core/auth/auth.service';
import { LayoutService } from '../../core/services/layout.service';
import { StatusUsuario, UsuarioService } from '../../core/services/usuario.service';
import { HeaderComponent } from './header.component';

describe('HeaderComponent', () => {
  const nome = signal<string | null>(null);
  const primeiroNome = signal<string | null>(null);
  const status = signal<StatusUsuario>('carregando');

  function render(): HTMLElement {
    const fixture = TestBed.createComponent(HeaderComponent);
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  beforeEach(() => {
    nome.set(null);
    primeiroNome.set(null);
    status.set('carregando');
    TestBed.configureTestingModule({
      imports: [HeaderComponent],
      providers: [
        { provide: UsuarioService, useValue: { nome, primeiroNome, status, foto: signal(null) } },
        { provide: AuthService, useValue: { currentUser: signal(null), logout: vi.fn() } },
      ],
    });
  });

  it('saúda pelo primeiro nome, com o nome completo no title', () => {
    nome.set('BRUNO HENRIQUE SANTOS');
    primeiroNome.set('Bruno');
    status.set('ok');
    const saudacao = render().querySelector<HTMLElement>('.saea-header-title')!;

    expect(saudacao.textContent?.trim()).toMatch(/^(Bom dia|Boa tarde|Boa noite), Bruno$/);
    expect(saudacao.title).toBe('BRUNO HENRIQUE SANTOS');
  });

  it('sem o nome fica só a saudação, sem vírgula sobrando', () => {
    const saudacao = render().querySelector<HTMLElement>('.saea-header-title')!;
    expect(saudacao.textContent?.trim()).toMatch(/^(Bom dia|Boa tarde|Boa noite)$/);
    expect(saudacao.hasAttribute('title')).toBe(false);
  });

  it('no layout "Barra lateral" fica "Sistema / Bem-vindo de volta, Nome" depois do selo', () => {
    TestBed.overrideProvider(LayoutService, { useValue: { layout: signal('lateral') } });
    nome.set('BRUNO HENRIQUE SANTOS');
    primeiroNome.set('Bruno');
    status.set('ok');
    const header = render();
    const linha = header.querySelector<HTMLElement>('.saea-header-left .saea-header-line')!;
    const texto = (e: Element) => e.textContent?.replace(/\s+/g, ' ').trim();

    expect(Array.from(linha.children).map(texto)).toEqual(['Gestão de Salas', '/', 'Bem-vindo de volta, Bruno']);
    const boasVindas = linha.querySelector<HTMLElement>('.saea-header-welcome')!;
    expect(boasVindas.querySelector('strong')?.textContent).toBe('Bruno');
    expect(boasVindas.title).toBe('BRUNO HENRIQUE SANTOS');
    expect(linha.querySelector('.saea-header-sep')?.getAttribute('aria-hidden')).toBe('true');
    // À direita só o switch, o sino e a foto: o nome não fica mais ao lado do avatar.
    expect(header.querySelector('.saea-header-actions .saea-header-title')).toBeNull();
    const acoes = Array.from(header.querySelector('.saea-header-actions')!.children).map((e) => e.tagName);
    expect(acoes).toEqual(['SAEA-THEME-TOGGLE', 'SAEA-NEWS-BELL', 'APP-USER-AVATAR']);
    expect(header.querySelector('.saea-header-titles')).toBeNull();
    // Sobre a superfície da página o switch e o sino ficam na aparência ghost.
    expect(header.querySelector('saea-theme-toggle')!.classList).toContain('saea-theme-toggle--ghost');
    expect(header.querySelector('saea-news-bell')!.classList).toContain('saea-news-bell--ghost');
  });

  it('switch de tema, sino de novidades e avatar, nessa ordem', () => {
    const toggle = render().querySelector('saea-theme-toggle')!;
    expect(toggle.querySelector('[role="switch"]')).toBeTruthy();
    expect(toggle.nextElementSibling?.tagName).toBe('SAEA-NEWS-BELL');
    expect(toggle.nextElementSibling?.nextElementSibling?.tagName).toBe('APP-USER-AVATAR');
    // Clássico: cabeçalho teal, anel de foco branco.
    expect(toggle.classList).toContain('saea-theme-toggle--on-primary');
    expect(toggle.nextElementSibling!.classList).not.toContain('saea-news-bell--ghost');
  });
});
