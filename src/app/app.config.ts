import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import {
  SaeaPermissionsStore,
  provideSaeaPermissions,
  saeaHttpPermissionsStore,
} from '@sistemas-saea/saea-design-system/permissions';
import { tap } from 'rxjs';
import { environment } from '../environments/environment';
import { authInterceptor } from './core/auth/auth.interceptor';
import { AlunosEnturmacaoService } from './core/services/alunos-enturmacao.service';
import { API_PERMISSOES, MinhasPermissoesService } from './core/services/minhas-permissoes.service';
import { PreferenciasService } from './core/services/preferencias.service';
import { routes } from './app.routes';

/**
 * O store HTTP da lib, que relê o que quem está logado pode depois de cada gravação: a pessoa pode ter
 * mudado as próprias regras, e o menu e as telas mudam na hora, sem recarregar.
 */
function storeDasPermissoes(): SaeaPermissionsStore {
  const http = saeaHttpPermissionsStore(API_PERMISSOES);
  const minhas = inject(MinhasPermissoesService);
  return {
    ...http,
    save: (sujeito, tela, tipo, mudanca) => http.save(sujeito, tela, tipo, mudanca).pipe(tap(() => minhas.atualizar())),
  };
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideNoopAnimations(),
    provideHttpClient(withInterceptors([authInterceptor])),
    // Tela de Permissões da lib: lê e grava nos MDs de permissão do RM pelo backend (/permissoes), com
    // os perfis do RM no select (permissão por perfil além de por usuário) e restrição por filial e curso.
    provideSaeaPermissions({ store: storeDasPermissoes, profiles: true }),
    // Layout e tema do colaborador (e o login sempre claro) já na primeira tela.
    provideAppInitializer(() => {
      inject(PreferenciasService);
      // Os alunos da última unidade aberta na enturmação começam a ser lidos ao entrar: a tela já os encontra prontos.
      if (environment.telaVincularAlunos) inject(AlunosEnturmacaoService);
    }),
  ],
};
