import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CandidatDashboard } from './candidat-dashboard';
import { AuthService } from '../../../../core/services/auth.service';

describe('CandidatDashboard — tableau de bord épuré', () => {
  let fixture: ComponentFixture<CandidatDashboard>;
  let component: CandidatDashboard;
  let http: HttpTestingController;

  const stage = (id: number, statusStage: string, extra: Record<string, unknown> = {}) => ({
    idstage: id, typeStage: 'SOUTENANCE', niveau: 'LICENCE', domaineStage: 'Informatique', dureeStage: 3,
    statusStage, dateDebutEffective: null, dateFinEffective: null, documentsRejetes: null,
    createdDate: `2026-0${id}-01`, stage_parent_idstage: null, ...extra,
  });

  const repondre = (stages: unknown[], renouvellements: unknown[] = [], aides: unknown[] = []) => {
    http.expectOne(r => r.url.endsWith('/candidat/mes-demandes-stage')).flush({ data: stages });
    http.expectOne(r => r.url.endsWith('/candidat/renouvellements')).flush({ data: renouvellements });
    http.expectOne(r => r.url.endsWith('/aides/mes-aides')).flush({ data: aides });
    http.expectOne(r => r.url.endsWith('/offres/mes-offres')).flush({ data: [] });
    http.expectOne(r => r.url.endsWith('/demandes-audience/mes-demandes')).flush({ data: [] });
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CandidatDashboard],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { getCurrentUser: () => ({ prenom: 'Awa', username: 'awa' }) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(CandidatDashboard);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('met en avant la demande la plus active et son étape', () => {
    repondre([stage(1, 'TERMINE'), stage(2, 'PROGRAMMATION_EN_COURS')]);
    expect(component.stage?.idstage).toBe(2);
    expect(component.etapeCourante).toBe(2); // Approuvée
    expect(component.prochaineEtape).toContain('DRH prépare votre convention');
    expect(component.peutDemander).toBe(false);
    expect(component.historique.map(h => h.statut)).toEqual(['Terminé']);
  });

  it('sans demande : invite à déposer la première demande', () => {
    repondre([]);
    expect(component.stage).toBeNull();
    expect(component.peutDemander).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Déposez votre première demande de stage');
  });

  it('liste ce qui attend le candidat (documents à remplacer, renouvellement rejeté)', () => {
    repondre([stage(1, 'REJETE', { documentsRejetes: '["cv"]' })], [{ statusRenouvellement: 'REJETE' }]);
    expect(component.aFaire.length).toBe(2);
    expect(component.estRefusee).toBe(true);
  });

  it('ignore une source en erreur sans bloquer le tableau de bord', () => {
    http.expectOne(r => r.url.endsWith('/candidat/mes-demandes-stage')).flush({ data: [stage(1, 'EN_ATTENTE')] });
    http.expectOne(r => r.url.endsWith('/candidat/renouvellements')).flush({}, { status: 500, statusText: 'Erreur' });
    http.expectOne(r => r.url.endsWith('/aides/mes-aides')).flush({ data: [] });
    http.expectOne(r => r.url.endsWith('/offres/mes-offres')).flush({ data: [] });
    http.expectOne(r => r.url.endsWith('/demandes-audience/mes-demandes')).flush({ data: [] });
    expect(component.chargement).toBe(false);
    expect(component.stage?.statusStage).toBe('EN_ATTENTE');
  });
});
