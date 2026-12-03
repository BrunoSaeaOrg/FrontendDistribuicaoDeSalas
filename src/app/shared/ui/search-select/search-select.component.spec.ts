import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { SaeaSelectOption } from '@sistemas-saea/saea-design-system';
import { SaeaSearchSelectComponent, saeaSearchMatches, saeaSearchNormalize } from './search-select.component';

const USUARIOS: SaeaSelectOption[] = [
  { value: 'ana', label: 'Ana Paula Souza' },
  { value: 'joao', label: 'João da Silva' },
  { value: 'jose', label: 'José Augusto' },
  { value: 'maria', label: 'Maria José Lima' },
  { value: 'pedro', label: 'Pedro Henrique', disabled: true },
];

@Component({
  standalone: true,
  imports: [SaeaSearchSelectComponent, ReactiveFormsModule],
  template: `
    <saea-search-select
      id="usuario"
      label="Usuário"
      icon="person"
      placeholder="Escolha o usuário"
      helper="Quem recebe a permissão"
      required
      [options]="usuarios"
      [formControl]="ctrl"
      (blurred)="blurs = blurs + 1"
    />
    <saea-search-select ariaLabel="Perfil" [options]="usuarios" [error]="erro()" [(value)]="perfil" />
    <button type="button" class="fora">fora</button>
  `,
})
class HostComponent {
  usuarios = USUARIOS;
  ctrl = new FormControl<string | null>(null);
  perfil = signal<string | null>(null);
  erro = signal<string | null>(null);
  blurs = 0;
}

describe('saeaSearchMatches', () => {
  it('ignora acento e maiúscula', () => {
    expect(saeaSearchNormalize('  São JOSÉ ')).toBe('sao jose');
    expect(saeaSearchMatches('João da Silva', 'joao')).toBe(true);
    expect(saeaSearchMatches('José Augusto', 'JOSE')).toBe(true);
  });

  it('com várias palavras, todas precisam aparecer, em qualquer ordem', () => {
    expect(saeaSearchMatches('Maria José Lima', 'lima maria')).toBe(true);
    expect(saeaSearchMatches('Maria José Lima', 'maria souza')).toBe(false);
  });

  it('pesquisa vazia mostra tudo', () => {
    expect(saeaSearchMatches('Qualquer', '   ')).toBe(true);
  });
});

describe('SaeaSearchSelectComponent', () => {
  async function setup() {
    const fixture = TestBed.createComponent(HostComponent);
    await fixture.whenStable();
    const [usuario, perfil] = Array.from(fixture.nativeElement.querySelectorAll('saea-search-select')) as HTMLElement[];
    return {
      fixture,
      host: fixture.componentInstance,
      usuario,
      perfil,
      campo: usuario.querySelector<HTMLInputElement>('input')!,
      campoPerfil: perfil.querySelector<HTMLInputElement>('input')!,
    };
  }

  async function digitar(fixture: { whenStable(): Promise<unknown> }, campo: HTMLInputElement, texto: string) {
    campo.value = texto;
    campo.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function tecla(fixture: { whenStable(): Promise<unknown> }, campo: HTMLInputElement, key: string) {
    const evento = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    campo.dispatchEvent(evento);
    await fixture.whenStable();
    return evento;
  }

  const visiveis = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('[role="option"]')).map((o) => o.textContent?.trim());
  const lista = (el: HTMLElement) => el.querySelector<HTMLElement>('[role="listbox"]')!;

  it('é um combobox ligado ao label e à lista, sem id duplicado no host', async () => {
    const { usuario, campo } = await setup();
    expect(usuario.getAttribute('id')).toBeNull();
    expect(campo.id).toBe('usuario');
    expect(usuario.querySelector('label')!.getAttribute('for')).toBe('usuario');
    expect(campo.getAttribute('role')).toBe('combobox');
    expect(campo.getAttribute('aria-expanded')).toBe('false');
    expect(campo.getAttribute('aria-controls')).toBe(lista(usuario).id);
    expect(campo.getAttribute('aria-required')).toBe('true');
    expect(campo.placeholder).toBe('Escolha o usuário');
    expect(lista(usuario).hidden).toBe(true);
  });

  it('ao digitar mostra só as opções parecidas; as outras somem', async () => {
    const { fixture, usuario, campo } = await setup();
    await digitar(fixture, campo, 'jose');

    expect(campo.getAttribute('aria-expanded')).toBe('true');
    expect(lista(usuario).hidden).toBe(false);
    expect(visiveis(usuario)).toEqual(['José Augusto', 'Maria José Lima']);

    await digitar(fixture, campo, 'joão');
    expect(visiveis(usuario)).toEqual(['João da Silva']);
  });

  it('sem nada parecido avisa que não achou', async () => {
    const { fixture, usuario, campo } = await setup();
    await digitar(fixture, campo, 'xyz');
    expect(visiveis(usuario)).toEqual([]);
    expect(lista(usuario).textContent).toContain('Nenhum resultado para "xyz"');
  });

  it('clicar numa opção escolhe, fecha e mostra o nome no campo (Reactive Forms)', async () => {
    const { fixture, host, usuario, campo } = await setup();
    await digitar(fixture, campo, 'silva');
    usuario.querySelector<HTMLElement>('[role="option"]')!.click();
    await fixture.whenStable();

    expect(host.ctrl.value).toBe('joao');
    expect(campo.value).toBe('João da Silva');
    expect(lista(usuario).hidden).toBe(true);
    expect(visiveis(usuario)).toHaveLength(USUARIOS.length);
  });

  it('setas andam pela lista pulando as desabilitadas e Enter escolhe', async () => {
    const { fixture, host, usuario, campo } = await setup();
    await digitar(fixture, campo, 'h'); // só "Pedro Henrique", que está desabilitada
    expect(visiveis(usuario)).toEqual(['Pedro Henrique']);

    await digitar(fixture, campo, 'a');
    // Ana, João, José e Maria: a primeira já vem destacada.
    const ativa = () => usuario.querySelector('.saea-search-select__option--active')?.textContent?.trim();
    expect(ativa()).toBe('Ana Paula Souza');
    await tecla(fixture, campo, 'ArrowDown');
    expect(ativa()).toBe('João da Silva');
    expect(campo.getAttribute('aria-activedescendant')).toBe(
      usuario.querySelector('.saea-search-select__option--active')!.id,
    );
    const enter = await tecla(fixture, campo, 'Enter');
    expect(enter.defaultPrevented).toBe(true);
    expect(host.ctrl.value).toBe('joao');
  });

  it('opção desabilitada não é escolhida', async () => {
    const { fixture, host, usuario, campo } = await setup();
    await digitar(fixture, campo, 'pedro');
    usuario.querySelector<HTMLElement>('[role="option"]')!.click();
    await fixture.whenStable();
    expect(host.ctrl.value).toBeNull();
  });

  it('Esc fecha sem mudar e volta a mostrar o escolhido', async () => {
    const { fixture, host, campo } = await setup();
    host.ctrl.setValue('maria');
    await fixture.whenStable();
    expect(campo.value).toBe('Maria José Lima');

    await digitar(fixture, campo, 'ana');
    expect(campo.value).toBe('ana');
    await tecla(fixture, campo, 'Escape');
    expect(campo.value).toBe('Maria José Lima');
    expect(host.ctrl.value).toBe('maria');
  });

  it('ao abrir sem digitar mostra todas, com a escolhida marcada', async () => {
    const { fixture, host, usuario, campo } = await setup();
    host.ctrl.setValue('jose');
    await fixture.whenStable();
    campo.click();
    await fixture.whenStable();

    expect(visiveis(usuario)).toHaveLength(USUARIOS.length);
    expect(campo.value).toBe('');
    expect(campo.placeholder).toBe('José Augusto');
    const marcada = usuario.querySelector('[aria-selected="true"]')!;
    expect(marcada.textContent).toContain('José Augusto');
    expect(marcada.classList).toContain('saea-search-select__option--active');
  });

  it('clicar fora fecha a lista', async () => {
    const { fixture, usuario, campo } = await setup();
    await digitar(fixture, campo, 'jo');
    fixture.nativeElement.querySelector('.fora').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await fixture.whenStable();
    expect(lista(usuario).hidden).toBe(true);
  });

  it('funciona com [(value)] e mostra o erro', async () => {
    const { fixture, host, perfil, campoPerfil } = await setup();
    expect(campoPerfil.getAttribute('aria-label')).toBe('Perfil');
    await digitar(fixture, campoPerfil, 'augusto');
    perfil.querySelector<HTMLElement>('[role="option"]')!.click();
    await fixture.whenStable();
    expect(host.perfil()).toBe('jose');

    host.erro.set('Escolha um perfil');
    await fixture.whenStable();
    const msg = perfil.querySelector('.saea-search-select__message')!;
    expect(msg.textContent?.trim()).toBe('Escolha um perfil');
    expect(msg.classList).toContain('saea-search-select__message--error');
    expect(campoPerfil.getAttribute('aria-invalid')).toBe('true');
  });

  it('desabilita pelo formulário e avisa o blur', async () => {
    const { fixture, host, campo } = await setup();
    campo.dispatchEvent(new FocusEvent('blur'));
    expect(host.blurs).toBe(1);
    expect(host.ctrl.touched).toBe(true);

    host.ctrl.disable();
    await fixture.whenStable();
    expect(campo.disabled).toBe(true);
  });
});
