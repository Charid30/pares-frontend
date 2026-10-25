import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject } from 'rxjs';
import { AgentStage } from './agent-stage';
import { AuthService } from '../../../../../core/services/auth.service';

export const DIRECTIONS_EXEMPLE = [
  { iddirection: 1, nom: 'Direction des Systèmes d\'Information', accronyme: 'DSI' },
  { iddirection: 2, nom: 'Direction Qualité, Hygiène, Sécurité et Environnement', accronyme: 'DQHSE' },
  { iddirection: 3, nom: 'Direction des Ressources Humaines', accronyme: 'DRH' },
  { iddirection: 4, nom: 'Direction du Transport et de la Logistique', accronyme: 'DTL' },
];
export const STAGE_EXEMPLE = {
  idstage: 7, typeStage: 'SOUTENANCE', domaineStage: 'Informatique', statusStage: 'EN_COURS_DE_TRAITEMENT',
  direction: DIRECTIONS_EXEMPLE[0], candidat: { idcandidats: 3, nom: 'Dabiré', prenom: 'Martinien', email: 'm@exemple.bf' },
} as any;

export const creerEcranStages = () => {
  const route = { data: new BehaviorSubject({ module: 'STAGE' }), snapshot: { data: { module: 'STAGE' }, queryParamMap: new Map() }, queryParamMap: new BehaviorSubject(new Map()) };
  TestBed.configureTestingModule({
    imports: [AgentStage],
    providers: [
      provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
      { provide: ActivatedRoute, useValue: route },
      { provide: AuthService, useValue: {
        hasPermission: () => true, hasRole: () => false, isLoggedIn: () => true,
        getCurrentUser: () => ({ roles: [], directions: [DIRECTIONS_EXEMPLE[0]], permissions: [] }),
        getUserDirections: () => [DIRECTIONS_EXEMPLE[0]], hasLectureGlobale: () => false,
        hasGlobalActionPermission: () => false, getAgentDirections: () => [DIRECTIONS_EXEMPLE[0]],
      } },
    ],
  });
  const fixture = TestBed.createComponent(AgentStage);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  // Réponses vides aux chargements de l'écran (liste, profil…), puis ouverture du transfert
  http.match(() => true).forEach(r => r.flush({ success: true, data: [] }));
  fixture.componentInstance.ouvrirTransfertModal(STAGE_EXEMPLE);
  http.match(r => r.url.endsWith('/users/directions')).forEach(r => r.flush({ success: true, data: DIRECTIONS_EXEMPLE }));
  http.match(() => true).forEach(r => r.flush({ success: true, data: [] }));
  fixture.detectChanges();
  return fixture;
};

describe('AgentStage — fenêtre de transfert', () => {
  it('affiche la direction actuelle en entier et propose les autres directions', () => {
    const f = creerEcranStages();
    const texte: string = f.nativeElement.querySelector('[aria-labelledby="titre-transfert"]').textContent;
    expect(texte).toContain('Direction des Systèmes d\'Information');
    expect(texte).toContain('En traitement');
    const options = f.nativeElement.querySelectorAll('[role="radio"]');
    expect(options.length).toBe(3); // la direction actuelle est exclue
  });

  it('recherche sans accents puis choisit une direction', () => {
    const f = creerEcranStages();
    const c = f.componentInstance;
    const champ: HTMLInputElement = f.nativeElement.querySelector('input[type="search"][aria-label="Rechercher une direction"]');
    champ.value = 'hygiene'; // saisie sans accent
    champ.dispatchEvent(new Event('input'));
    f.detectChanges();
    const options = f.nativeElement.querySelectorAll('[role="radio"]');
    expect(options.length).toBe(1);
    (options[0] as HTMLButtonElement).click();
    f.detectChanges();
    expect(c.directionCibleId).toBe(2);
    expect(options[0].getAttribute('aria-checked')).toBe('true');
    expect(f.nativeElement.textContent).toContain('Transférer');
  });
});
