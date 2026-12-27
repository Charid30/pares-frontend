import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AgentSuiviStage } from './agent-suivi-stage';
import { AuthService } from '../../../../../core/services/auth.service';

const jour = (decalage: number) => new Date(Date.now() + decalage * 86400000).toISOString().slice(0, 10);
const stage = (id: number, prenom: string, nom: string, typeStage: string, joursRestants: number, debut: number, fin: number) => ({
  idstage: id, typeStage, domaineStage: 'Informatique', dureeStage: 3, dateDebutEffective: jour(debut), dateFinEffective: jour(fin),
  joursRestants, moisConsommes: 3, renouvellementPossible: true,
  candidat: { idcandidats: id, nom, prenom, email: `${prenom.toLowerCase()}@exemple.bf` },
});
export const STAGES_EXEMPLE = [
  stage(1, 'Awa', 'Kaboré', 'SOUTENANCE', 40, -50, 40),
  stage(2, 'Issa', 'Ouédraogo', 'PERFECTIONNEMENT', 5, -85, 5),
  stage(3, 'Mariam', 'Sawadogo', 'SOUTENANCE', 20, -70, 20),
];

describe('AgentSuiviStage — suivi épuré', () => {
  let http: HttpTestingController;
  const creer = (permis = true) => {
    TestBed.configureTestingModule({
      imports: [AgentSuiviStage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: AuthService, useValue: { hasPermission: () => permis } }],
    });
    const fixture = TestBed.createComponent(AgentSuiviStage);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    return fixture;
  };

  it('affiche les chiffres et trie par fin la plus proche', () => {
    const f = creer();
    http.expectOne(r => r.url.endsWith('/stages/suivi')).flush({ data: { items: STAGES_EXEMPLE } });
    f.detectChanges();
    const c = f.componentInstance;
    expect(c.stages.length).toBe(3);
    expect(c.finSous30Jours).toBe(2);
    expect(c.finSous7Jours).toBe(1);
    expect(c.stagesFiltres.map(s => s.idstage)).toEqual([2, 3, 1]);
    expect(f.nativeElement.textContent).toContain('5 jours restants');
  });

  it('stage suspendu : décompte arrêté, avancement figé, hors des fins proches et en fin de liste', () => {
    const f = creer();
    const suspendu = { ...stage(4, 'Paul', 'Zongo', 'SOUTENANCE', 5, -95, -5), suspendu: true,
      suspension: { dateDebut: jour(-10), dateReprise: jour(20) }, dateFinPrevue: jour(25), joursSuspendus: 0 };
    http.expectOne(r => r.url.endsWith('/stages/suivi')).flush({ data: { items: [suspendu, ...STAGES_EXEMPLE] } });
    f.detectChanges();
    const c = f.componentInstance;
    expect(c.finSous7Jours).toBe(1);
    expect(c.stagesFiltres.map(s => s.idstage)).toEqual([2, 3, 1, 4]);
    expect(c.getAvancement(c.stagesFiltres[3])).toBe(94); // 85 jours faits sur 90
    expect(f.nativeElement.textContent).toContain('5 jours à la reprise');
    expect(f.nativeElement.textContent).toContain('Suspendu · reprise le');
  });

  it('filtre par type et trie par nom', () => {
    const f = creer();
    http.expectOne(r => r.url.endsWith('/stages/suivi')).flush({ data: { items: STAGES_EXEMPLE } });
    const c = f.componentInstance;
    c.choisirType('SOUTENANCE');
    expect(c.stagesFiltres.map(s => s.idstage)).toEqual([3, 1]);
    c.tri = 'nom';
    c.filtrer();
    expect(c.stagesFiltres.map(s => s.candidat?.nom)).toEqual(['Kaboré', 'Sawadogo']);
  });

  it('ouvre et ferme le détail (Échap)', () => {
    const f = creer();
    http.expectOne(r => r.url.endsWith('/stages/suivi')).flush({ data: { items: STAGES_EXEMPLE } });
    f.detectChanges();
    f.componentInstance.voirDetail(f.componentInstance.stagesFiltres[0]);
    f.detectChanges();
    expect(f.nativeElement.querySelector('[role="dialog"]')).toBeTruthy();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    f.detectChanges();
    expect(f.nativeElement.querySelector('[role="dialog"]')).toBeNull();
  });

  it('sans permission : message, aucun appel', () => {
    const f = creer(false);
    http.expectNone(r => r.url.endsWith('/stages/suivi'));
    expect(f.nativeElement.textContent).toContain('Accès non autorisé');
  });
});
