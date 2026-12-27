import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { errorInterceptor } from '../interceptors/error-interceptor';
import { GestionErreurs } from './alerte.service';
import { ToastService } from './toast.service';

describe('Quand quelque chose bloque', () => {
  let http: HttpClient;
  let serveur: HttpTestingController;
  let toast: ToastService;
  let erreurs: ErrorHandler;
  let journal: { error: any; warn: any };
  const titres = () => toast.toasts().map((t) => t.titre);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(withInterceptors([errorInterceptor])), provideHttpClientTesting(),
        { provide: ErrorHandler, useClass: GestionErreurs },
      ],
    });
    http = TestBed.inject(HttpClient);
    serveur = TestBed.inject(HttpTestingController);
    toast = TestBed.inject(ToastService);
    erreurs = TestBed.inject(ErrorHandler);
    journal = {
      error: vi.spyOn(console, 'error').mockImplementation(() => {}),
      warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
    };
  });
  afterEach(() => vi.restoreAllMocks());

  it('serveur injoignable : un seul message même si plusieurs requêtes échouent, chacune tracée', () => {
    for (const url of ['/api/a', '/api/b']) {
      http.get(url).subscribe({ error: () => {} });
      serveur.expectOne(url).error(new ProgressEvent('error'), { status: 0 });
    }
    expect(titres()).toEqual(['Connexion au serveur']);
    expect(journal.error).toHaveBeenCalledTimes(2);
  });

  it('erreur ignorée par l\'écran : tracée sans paramètres ni jeton, sans message', () => {
    http.get(`/api/x/${'a'.repeat(40)}?secret=1`).subscribe({ error: () => {} });
    serveur.expectOne(() => true).flush({ message: 'Accès refusé' }, { status: 403, statusText: 'Forbidden' });
    const ligne = journal.warn.mock.calls[0][0];
    expect(ligne).toContain('GET /api/x/… → 403 Accès refusé');
    expect(ligne).not.toContain('secret');
    expect(titres()).toEqual([]);
  });

  it('connexion : la page affiche elle-même la panne, pas de second message', () => {
    http.post('/api/auth/login', {}).subscribe({ error: () => {} });
    serveur.expectOne('/api/auth/login').flush('', { status: 503, statusText: 'Indisponible' });
    expect(titres()).toEqual([]);
  });

  it('erreurs non traitées : message pour le code et le serveur, console seule pour un refus du navigateur', () => {
    erreurs.handleError(new DOMException('refusé', 'NotAllowedError'));
    expect(titres()).toEqual([]);
    erreurs.handleError(new TypeError('x is undefined'));
    erreurs.handleError(new HttpErrorResponse({ status: 500, error: { message: 'Boum' } }));
    expect(titres()).toEqual(['Un problème est survenu', 'Action impossible']);
  });
});
