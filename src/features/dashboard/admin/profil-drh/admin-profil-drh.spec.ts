import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AdminProfilDrh } from './admin-profil-drh';
import { DrhService } from '../../../../core/services/drh.service';
import { ConfirmService } from '../../../../core/services/confirm.service';

describe('AdminProfilDrh', () => {
  const vueVide = { titulaire: null, nommePar: null, nommeLe: null, signatureDeposeeLe: null, cachetDeposeLe: null, signataireActif: null, interims: [] };
  const titulaire = { nom: 'SAWADOGO', prenom: 'Zoé', email: 'z@exemple.invalid', titre: null, username: 'zoe.s', compteAgent: true };
  const comptes = [
    { idagents: 1, nom: 'KABORÉ', prenom: 'Léa', matricule: 'M1', username: 'lea.k', email: 'l@exemple.invalid', direction: 'DRH' },
    { idagents: 2, nom: 'OUEDRAOGO', prenom: 'Ali', matricule: 'M2', username: 'ali.o', email: 'a@exemple.invalid', direction: 'DSI' },
  ];

  it('désigne un agent existant, trouvé sans accents, et précise que le titulaire remplacé garde son compte', async () => {
    const nommes: unknown[] = [];
    const messages: string[] = [];
    TestBed.configureTestingModule({
      imports: [AdminProfilDrh],
      providers: [
        { provide: DrhService, useValue: {
          getVueAdmin: () => of({ data: { ...vueVide, titulaire } }), getAgents: () => of({ data: [] }), getComptes: () => of({ data: comptes }),
          nommerExistant: (d: unknown) => { nommes.push(d); return of({ data: vueVide }); },
        } },
        { provide: ConfirmService, useValue: { demander: (o: { message: string }) => { messages.push(o.message); return Promise.resolve(true); } } },
      ],
    });
    const f = TestBed.createComponent(AdminProfilDrh);
    f.detectChanges();
    const page = f.componentInstance;
    page.ouvrirCompte();
    expect(f.nativeElement.textContent).toContain('Compte existant');
    page.recherche = 'kabore lea';
    expect(page.comptesProposes.map(c => c.idagents)).toEqual([1]);
    page.choisi = page.comptesProposes[0];
    page.titreExistant = 'Officier';
    page.nommerExistant();
    await Promise.resolve();
    expect(messages[0]).toContain('Zoé SAWADOGO garde son compte');
    expect(nommes).toEqual([{ agentId: 1, titre: 'Officier' }]);
  });

  it('supprime le cachet après confirmation, sans jamais afficher l\'image', async () => {
    const supprimes: string[] = [];
    TestBed.configureTestingModule({
      imports: [AdminProfilDrh],
      providers: [
        { provide: DrhService, useValue: {
          getVueAdmin: () => of({ data: { ...vueVide, titulaire, cachetDeposeLe: '2026-12-01' } }), getAgents: () => of({ data: [] }),
          supprimerImageAdmin: (t: string) => { supprimes.push(t); return of({ data: { ...vueVide, titulaire } }); },
        } },
        { provide: ConfirmService, useValue: { demander: () => Promise.resolve(true) } },
      ],
    });
    const f = TestBed.createComponent(AdminProfilDrh);
    f.detectChanges();
    const boutons = () => (Array.from(f.nativeElement.querySelectorAll('button')) as HTMLButtonElement[]).filter(b => b.textContent!.trim() === 'Supprimer');
    expect(boutons().length).toBe(1); // aucune signature déposée : seul le cachet se supprime
    boutons()[0].click();
    await Promise.resolve();
    expect(supprimes).toEqual(['cachet']);
    f.detectChanges();
    expect(boutons().length).toBe(0);
  });
});
