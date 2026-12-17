import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { provideSaeaBiometrics } from '@sistemas-saea/saea-design-system/biometrics';
import {
  SaeaPermissionsStore,
  provideSaeaPermissions,
  saeaHttpPermissionsStore,
  saeaSameScreen,
} from '@sistemas-saea/saea-design-system/permissions';
import { map, tap } from 'rxjs';
import { ROTA_DO_ESCOPO } from './core/services/escopo.service';
import { environment } from '../environments/environment';
import { authInterceptor } from './core/auth/auth.interceptor';
import { AlunosEnturmacaoService } from './core/services/alunos-enturmacao.service';
import { EscopoDoUsuarioService } from './core/services/escopo-do-usuario.service';
import { API_PERMISSOES, MinhasPermissoesService } from './core/services/minhas-permissoes.service';
import { PreferenciasService } from './core/services/preferencias.service';
import { provideNovidades } from './layout/novidades/novidades';
import { routes } from './app.routes';

/**
 * O store HTTP da lib, que relê o que quem está logado pode depois de cada gravação: a pessoa pode ter
 * mudado as próprias regras, e o menu e as telas mudam na hora, sem recarregar.
 *
 * As linhas da restrição "Filiais e séries" (rota escopo-colaborador) ficam nas mesmas tabelas, mas não são
 * de uma tela: saem da lista de regras (senão o colaborador apareceria com "1 tela") e do aviso de "telas que
 * este app não tem mais". Quem cuida delas é a aba Unidades e séries da própria tela Permissões.
 */
function storeDasPermissoes(): SaeaPermissionsStore {
  const http = saeaHttpPermissionsStore(API_PERMISSOES);
  const minhas = inject(MinhasPermissoesService);
  const daRestricao = (rota: string) => saeaSameScreen(rota, ROTA_DO_ESCOPO);
  return {
    ...http,
    rules: () => http.rules().pipe(map((regras) => regras.filter((r) => !daRestricao(r.screenId)))),
    save: (sujeito, tela, tipo, mudanca) => http.save(sujeito, tela, tipo, mudanca).pipe(tap(() => minhas.atualizar())),
    syncScreens: (telas) =>
      http.syncScreens!(telas).pipe(map((r) => ({ ...r, notInApp: r.notInApp.filter((rota) => !daRestricao(rota)) }))),
  };
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideNoopAnimations(),
    provideHttpClient(withInterceptors([authInterceptor])),
    // Tela de Permissões (cópia da lib em features/permissoes): lê e grava nos MDs de permissão do RM pelo
    // backend (/permissoes), com os perfis do RM no select (permissão por perfil além de por usuário).
    // Sem o botão "Onde vale" (restrição de cada tela por filial e curso): quem limita o que cada colaborador
    // vê por filial e série é a aba Unidades e séries da tela.
    provideSaeaPermissions({ store: storeDasPermissoes, profiles: true, restrictions: false }),
    // Sino de novidades do cabeçalho (lista em layout/novidades/novidades.ts).
    provideNovidades(),
    // "Entrar com biometria" (lib SAEA + pacote Saea.Biometria no back), só no celular. O apiUrl já termina em /api,
    // então a rota é auth/biometria. A chave do localStorage é deste app: os sistemas SAEA ficam todos no mesmo
    // endereço e o localStorage é dele, então com a chave padrão um app apagaria o registro do outro.
    provideSaeaBiometrics({
      apiUrl: environment.apiUrl,
      route: 'auth/biometria',
      storageKey: 'gestao-salas.biometria',
      appLabel: 'a Gestão de Salas',
      profileLabel: 'Meu perfil, no menu da sua foto',
    }),
    // Layout e tema do colaborador (e o login sempre claro) já na primeira tela.
    provideAppInitializer(() => {
      inject(PreferenciasService);
      // Restrição "Filiais e séries" mudou: a próxima tela aberta carrega do zero (sem precisar de F5).
      inject(EscopoDoUsuarioService);
      // Os alunos da última unidade aberta na enturmação começam a ser lidos ao entrar: a tela já os encontra prontos.
      if (environment.telaVincularAlunos) inject(AlunosEnturmacaoService);
    }),
  ],
};
