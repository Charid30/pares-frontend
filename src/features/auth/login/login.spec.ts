import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { PushNotificationService } from '../../../core/services/push-notification.service';
import { Login } from './login';

describe('Connexion — toujours une explication', () => {
  const connecter = async (reponse: any, naviguer: () => Promise<boolean>) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [Login],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { isLoggedIn: () => false, login: () => reponse, getDashboardRoute: () => '/dashboard/agent' } },
        { provide: PushNotificationService, useValue: { isSupported: false } },
      ],
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockImplementation(naviguer);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/auth/login');
    const fixture = TestBed.createComponent(Login);
    fixture.detectChanges();
    fixture.componentInstance.loginForm.setValue({ username: 'agent', password: 'essai', rememberMe: false });
    fixture.componentInstance.onSubmit();
    await new Promise((r) => setTimeout(r));
    return fixture.componentInstance;
  };
  afterEach(() => vi.restoreAllMocks());

  it('connecté mais espace impossible à ouvrir : le dit et libère le bouton', async () => {
    const page = await connecter(of({ success: true }), () => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
    expect(page.errorMessage).toContain('votre espace ne s\'est pas ouvert');
    expect(page.isLoading).toBe(false);
  });

  it('portail en maintenance', async () => {
    const page = await connecter(throwError(() => ({ status: 503 })), () => Promise.resolve(true));
    expect(page.errorMessage).toContain('momentanément indisponible');
  });

  it('mauvais mot de passe : message inchangé', async () => {
    const page = await connecter(throwError(() => ({ status: 401, error: {} })), () => Promise.resolve(true));
    expect(page.errorMessage).toContain('incorrect');
  });
});
