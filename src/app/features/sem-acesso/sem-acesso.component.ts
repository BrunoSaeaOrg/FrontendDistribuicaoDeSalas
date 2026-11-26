import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CardComponent } from '../../shared/ui/card/card.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state/empty-state.component';

/** Para quem as permissões não deixam ver nenhuma tela. Sai daqui sozinho quando alguma é liberada (App). */
@Component({
  selector: 'app-sem-acesso',
  standalone: true,
  imports: [CardComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-card>
      <app-empty-state
        icon="lock"
        title="Você não tem acesso a nenhuma tela"
        description="Peça a um administrador deste sistema para liberar as telas de que você precisa."
      />
    </app-card>
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class SemAcessoComponent {}
