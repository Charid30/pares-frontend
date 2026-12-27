import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { UtilisateursList } from './utilisateurs-list';
import { ServicesList } from '../services/services-list';
import { AuthService } from '../../../../core/services/auth.service';

const ADMIN = { idrole: 1, accronyme: 'ADMIN', description: 'Administrateur' };
const APPRO = { idrole: 2, accronyme: 'APPRO', description: 'Approbateur' };
const agent = (id: number, prenom: string, role: any) => ({
  idagents: id, nom: 'Test', prenom, matricule: `M${id}`, email: 'a@exemple.bf', del: 0, actif: true, service_idservice: null,
  directions: [{ iddirection: 1, nom: 'Informatique', accronyme: 'DSI' }, { iddirection: 2, nom: 'Juridique', accronyme: 'DJC' }],
  users: [{ idusers: id, username: prenom, role_idrole: role.idrole, role, del: 0 }],
});

describe('Écrans Agents et Services partagés admin / agent', () => {
  const creer = (composant: any, actions: string[], admin = false) => {
    TestBed.configureTestingModule({
      imports: [composant],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: AuthService, useValue: { hasRole: () => admin, hasPermission: (_: string, a: string) => admin || actions.includes(a) } }],
    });
    const f = TestBed.createComponent<any>(composant);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.match(r => r.url.endsWith('/users/roles')).forEach(r => r.flush({ success: true, data: [ADMIN, APPRO] }));
    http.match(r => r.url.endsWith('/users/agents')).forEach(r => r.flush({ success: true,
      data: { items: [agent(1, 'Chef', ADMIN), agent(2, 'Awa', APPRO)], total: 2, totalPages: 1, page: 1 } }));
    http.match(r => r.url.endsWith('/admin/services')).forEach(r => r.flush({ success: true,
      data: { items: [{ idservice: 1, accronyme: 'SAD', description: 'Archives' }], total: 103, totalPages: 11, page: 1 } }));
    f.detectChanges();
    return f;
  };
  const nb = (f: any, titre: string) => f.nativeElement.querySelectorAll(`table button[title="${titre}"]`).length;

  it('agent en consultation : liste, directions, aucune action', () => {
    const f = creer(UtilisateursList, ['CONSULTER']);
    expect(f.nativeElement.querySelector('h1').textContent).toBe('Agents');
    expect(f.nativeElement.textContent).toContain('DSI, DJC');
    expect(f.nativeElement.textContent).not.toContain('Nouvel agent');
    expect(['Voir', 'Modifier', 'Changer mot de passe', 'Désactiver', 'Supprimer'].map(t => nb(f, t))).toEqual([2, 0, 0, 0, 0]);
  });

  it('agent gestionnaire : actions sauf sur un administrateur, rôle ADMIN non proposé', () => {
    const f = creer(UtilisateursList, ['CONSULTER', 'CREER', 'MODIFIER', 'SUPPRIMER']);
    expect(f.nativeElement.textContent).toContain('Nouvel agent');
    expect(['Modifier', 'Changer mot de passe', 'Désactiver', 'Supprimer'].map(t => nb(f, t))).toEqual([1, 1, 1, 1]);
    expect(f.componentInstance.rolesAttribuables).toEqual([APPRO]);
  });

  it('admin : tout, comme avant', () => {
    const f = creer(UtilisateursList, [], true);
    expect(f.nativeElement.querySelector('h1').textContent).toBe('Utilisateurs & Rôles');
    expect(nb(f, 'Modifier')).toBe(2);
    expect(f.componentInstance.rolesAttribuables.length).toBe(2);
  });

  it('rattachement par service : la direction suit, et la liste des directions est recherchable sans accents', () => {
    const f = creer(UtilisateursList, [], true);
    const page = f.componentInstance;
    page.services = [
      { idservice: 7, accronyme: 'SAD', description: 'Archives', directions: [{ iddirection: 3, nom: 'Financière', accronyme: 'DFC' }] },
      { idservice: 8, accronyme: 'SEUL', description: 'Sans direction', directions: [] },
    ];
    page.directions = [{ iddirection: 3, nom: 'Financière', accronyme: 'DFC' }, { iddirection: 4, nom: 'Juridique', accronyme: 'DJC' }];

    page.openEditModal(page.agents[1]); // rattaché à DSI et DJC
    page.choisirRattachement('service');
    page.rechercheRattachement = 'financiere';
    expect(page.servicesProposes.map((s: any) => s.idservice)).toEqual([7]);
    page.choisirService(7);
    f.changeDetectorRef.markForCheck();
    f.detectChanges();
    const texte = f.nativeElement.textContent.replace(/\s+/g, ' ');
    expect(texte).toContain('Direction appliquée : DFC');
    expect(texte).toContain('(DSI, DJC) : remplacées');
    expect(page.validateStep(1)).toBe(true);
    page.choisirService(8);
    expect(page.validateStep(1)).toBe(false);

    page.choisirRattachement('direction');
    page.agentInfo.direction_ids = [];
    page.toggleDirection(3);
    page.toggleDirection(4);
    expect(page.agentInfo.direction_ids).toEqual([3, 4]);
    expect(page.listeOuverte).toBe(true);
  });

  it('services : actions selon les permissions', () => {
    const lecture = creer(ServicesList, ['CONSULTER']);
    expect(lecture.nativeElement.textContent).toContain('103');
    expect(lecture.nativeElement.textContent).not.toContain('Nouveau service');
    expect(nb(lecture, 'Modifier')).toBe(0);
    TestBed.resetTestingModule();
    const gestion = creer(ServicesList, ['CONSULTER', 'CREER', 'MODIFIER']);
    expect(gestion.nativeElement.textContent).toContain('Nouveau service');
    expect([nb(gestion, 'Modifier'), nb(gestion, 'Supprimer')]).toEqual([1, 0]);
  });
});
