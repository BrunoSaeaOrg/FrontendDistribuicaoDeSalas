import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SaeaNewsBellComponent } from './news-bell.component';
import { SaeaNewsItem, provideSaeaNews, saeaNewsKey } from './news.service';

// O comportamento completo é testado na lib (saea-news-bell); aqui, só o essencial da cópia.
describe('SaeaNewsBellComponent (cópia da lib)', () => {
  const ITEM: SaeaNewsItem = {
    id: 'permissoes',
    publishedAt: '2026-12-03',
    icon: 'admin_panel_settings',
    title: 'Você tem acesso às Permissões',
    text: '...',
    where: 'No menu da sua foto.',
    target: '/permissoes',
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 3, 10, 0));
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideSaeaNews({ app: 'distribuicao-salas', user: () => signal('bruno'), items: () => [ITEM] })],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('conta, abre, zera o contador e emite showWhere no "Mostrar onde fica"', async () => {
    const fixture = TestBed.createComponent(SaeaNewsBellComponent);
    const mostrados: SaeaNewsItem[] = [];
    fixture.componentInstance.showWhere.subscribe((n) => mostrados.push(n));
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.saea-news-bell__count')?.textContent?.trim()).toBe('1');

    (el.querySelector('.saea-news-bell__button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(el.querySelector('.saea-news-bell__count')).toBeNull();
    expect(el.querySelector('.saea-news-bell__new')).not.toBeNull();
    expect(localStorage.getItem(saeaNewsKey('distribuicao-salas', 'bruno'))).toBe('["permissoes"]');

    (el.querySelector('.saea-news-bell__panel button[saea-button]') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(mostrados.map((n) => n.target)).toEqual(['/permissoes']);
    expect(el.querySelector('.saea-news-bell__panel')).toBeNull();
  });
});
