import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRouteSnapshot, RouterStateSnapshot, provideRouter } from '@angular/router';
import { conventionsGuard } from './conventions-guard';
import { AuthService } from '../services/auth.service';

describe('conventionsGuard — page réservée aux agents RH', () => {
  const executer = (utilisateur: any) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient()] });
    vi.spyOn(TestBed.inject(AuthService), 'getCurrentUser').mockReturnValue(utilisateur);
    const r = TestBed.runInInjectionContext(() => conventionsGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot));
    return r === true ? 'ouvre' : String(r);
  };
  const VALIDER = [{ module: 'STAGE', action: 'VALIDER' }];

  it('approbateur ayant VALIDER sur un rôle ordinaire : refusé', () => {
    expect(executer({ role: 'APPROBATION_STG', permissions: VALIDER, globalActionPermissions: [] })).toBe('/access-denied');
  });

  it('agent RH (rôle à lecture globale) et admin : ouvrent la page', () => {
    expect(executer({ role: 'SOUS_ADMIN RH', permissions: VALIDER, globalActionPermissions: VALIDER })).toBe('ouvre');
    expect(executer({ role: 'ADMIN', permissions: [] })).toBe('ouvre');
  });
});
