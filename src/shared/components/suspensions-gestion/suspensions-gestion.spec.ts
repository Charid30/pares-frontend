import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DemandeModif, SuspensionsGestion } from './suspensions-gestion';

describe('SuspensionsGestion — fin du stage reportée', () => {
  const demande = (surcharge: Partial<DemandeModif> = {}): DemandeModif => ({
    id: 1, stage_idstage: 1, type: 'SUSPENSION', motif: 'Santé', dateDebut: '2027-01-01', dateReprise: null,
    dateDebutRetenue: '2027-01-01', dateRepriseRetenue: '2027-02-28', justification_filename: null, lettreManuscrite_filename: null,
    status: 'APPROUVEE', reponse_drh: null, createdDate: '2026-12-24', processedDate: '2026-12-27', processedBy: 'Admin',
    appliqueeLe: null, repriseLe: null, dateFinAvantSuspension: null,
    stage: { idstage: 1, statusStage: 'EN_COURS', dateDebutEffective: '2026-12-01', dateFinEffective: '2027-02-28' }, ...surcharge,
  });

  const afficher = (d: DemandeModif) => {
    TestBed.configureTestingModule({ imports: [SuspensionsGestion], providers: [provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(SuspensionsGestion);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne((r) => r.url.includes('demandes-modification')).flush({ data: [d] });
    fixture.componentInstance.ouvrir(d);
    fixture.detectChanges();
    return { page: fixture.componentInstance, texte: (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ') };
  };

  it('affiche la nouvelle fin, et dit quand le stagiaire n\'a pas précisé la reprise', () => {
    const { texte } = afficher(demande());
    expect(texte).toContain('fin reportée au 27/04/2027');
    expect(texte).toContain('27/04/2027 au lieu du 28/02/2027');
    expect(texte).toContain('reprise non précisée');
    expect(texte).toContain('Date de reprise fixée par la DRH');
    expect(texte).not.toContain('0 jours');
  });

  it('après la reprise, ne reporte pas une seconde fois', () => {
    const { page } = afficher(demande({
      appliqueeLe: '2027-01-01', repriseLe: '2027-02-28', dateFinAvantSuspension: '2027-02-28',
      stage: { idstage: 1, statusStage: 'EN_COURS', dateDebutEffective: '2026-12-01', dateFinEffective: '2027-04-27' },
    }));
    expect(page.finApresSuspension(page.selection()!)).toBe('2027-04-27');
  });

  it('rien pour une annulation ou un stage annulé', () => {
    const { page } = afficher(demande());
    expect(page.finApresSuspension(demande({ type: 'ANNULATION', dateRepriseRetenue: null }))).toBeNull();
    expect(page.finApresSuspension(demande({ stage: { idstage: 1, statusStage: 'ANNULE', dateFinEffective: '2027-02-28' } }))).toBeNull();
  });
});
