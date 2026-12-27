import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withInMemoryScrolling, withNavigationErrorHandler } from '@angular/router';
import { routes } from './app.routes';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { authInterceptor } from '../core/interceptors/auth-interceptor';
import { errorInterceptor } from '../core/interceptors/error-interceptor';
import { gererErreurNavigation } from '../core/utils/nouvelle-version';
import localeFr from '@angular/common/locales/fr';
import { registerLocaleData } from '@angular/common';

registerLocaleData(localeFr);

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withInMemoryScrolling({ scrollPositionRestoration: 'top' }),
      withNavigationErrorHandler(gererErreurNavigation)),
    provideHttpClient(
      withInterceptors([authInterceptor, errorInterceptor])
    )
  ]
};