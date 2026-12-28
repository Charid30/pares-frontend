import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DecorationService } from '../../../core/services/decoration.service';
import { estPagePublique } from './decoration-fete';

describe('Décorations de fêtes', () => {
  let service: DecorationService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(DecorationService);
    http = TestBed.inject(HttpTestingController);
  });
  const repondre = (data: unknown) => http.expectOne((r) => r.url.endsWith('/decorations/du-jour')).flush({ data });

  it('distingue les pages publiques des espaces de travail', () => {
    for (const u of ['/', '/accueil', '/auth/login', '/services#stages']) expect(estPagePublique(u)).toBe(true);
    for (const u of ['/admin/services', '/dashboard/candidat', '/dashboard/agent/stage']) expect(estPagePublique(u)).toBe(false);
  });

  it('ne relit pas la fête du jour à chaque page, sauf si on le demande', () => {
    service.actualiser();
    repondre({ code: 'NOEL', portee: 'PARTOUT', message: null });
    expect(service.fete()?.code).toBe('NOEL');
    service.actualiser();
    http.expectNone(() => true);
    service.actualiser(true);
    repondre(null);
    expect(service.fete()).toBeNull();
  });

  it('l\'aperçu de l\'admin passe avant la fête du jour, puis elle revient', () => {
    service.actualiser();
    repondre({ code: 'NOEL', portee: 'PARTOUT', message: null });
    service.apercu.set({ code: 'TABASKI', portee: 'PARTOUT', message: null });
    expect(service.fete()?.code).toBe('TABASKI');
    service.apercu.set(null);
    expect(service.fete()?.code).toBe('NOEL');
  });

  it('serveur en erreur : pas de décoration, pas d\'exception', () => {
    service.actualiser();
    http.expectOne((r) => r.url.endsWith('/decorations/du-jour')).flush('', { status: 500, statusText: 'Erreur' });
    expect(service.fete()).toBeNull();
  });
});
