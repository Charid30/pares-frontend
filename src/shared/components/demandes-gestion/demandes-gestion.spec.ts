import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { ConfirmService } from '../../../core/services/confirm.service';
import { DemandesGestion } from './demandes-gestion';
import { ModuleDemande, versDemande } from './demandes.modele';

const DIR = { iddirection: 1, nom: 'Direction 1', accronyme: 'D1' };
const offre = (id: number, statusOffre: string, plus = {}) => ({
  idoffres: id, creePar: 'CANDIDAT', typeOffre: 'VENTE', titre: `Offre ${id}`, statusOffre, direction_iddirection: 1, direction: DIR,
  createdDate: new Date().toISOString(), lastModifiedDate: new Date().toISOString(), candidatCreateur: { nom: 'SAWADOGO', prenom: 'Awa', email: 'a@b.bf' }, ...plus,
});
const audience = (id: number, status: string, dateAudience: string, plus = {}) => ({
  iddemande: id, modeSoumission: 'FORMULAIRE', pourM: 'le DG', dateAudience, heureAudience: '10:00:00', status, direction: DIR,
  createdDate: '2026-12-01T08:00:00Z', lastModifiedDate: '2026-12-01T08:00:00Z', candidat: { nom: 'KABORE', prenom: 'Issa', email: 'i@b.bf' }, ...plus,
});

describe('DemandesGestion — offres, aides, audiences', () => {
  let http: HttpTestingController;

  const ouvrir = (module: ModuleDemande, opts: { espace?: 'admin' | 'agent'; permissions?: string[]; open?: string } = {}) => {
    TestBed.configureTestingModule({
      imports: [DemandesGestion],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap(opts.open ? { open: opts.open } : {})) } },
        { provide: AuthService, useValue: { hasPermission: (_: string, a: string) => !opts.permissions || opts.permissions.includes(a), hasRole: () => !opts.permissions } },
        { provide: ConfirmService, useValue: { demander: () => Promise.resolve(true) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(DemandesGestion);
    f.componentRef.setInput('module', module);
    f.componentRef.setInput('espace', opts.espace ?? 'admin');
    f.detectChanges();
    http.match((r) => r.url.endsWith('/stages/directions')).forEach((r) => r.flush({ data: [DIR, { iddirection: 2, nom: 'Direction 2', accronyme: 'D2' }] }));
    const texte = () => { f.detectChanges(); return (f.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' '); };
    const bouton = (libelle: string) => {
      f.detectChanges();
      const b = Array.from((f.nativeElement as HTMLElement).querySelectorAll('button')).find((x) => x.textContent!.trim() === libelle);
      if (!b) throw new Error(`Bouton « ${libelle} » absent`);
      return b;
    };
    return { f, page: f.componentInstance, texte, bouton };
  };

  it('range les demandes par vue et signale celles qui attendent depuis plus de 30 jours', () => {
    const { page } = ouvrir('OFFRE');
    http.expectOne((r) => r.url.endsWith('/offres')).flush({ data: [
      offre(1, 'EN_ATTENTE'), offre(2, 'EN_TRAITEMENT', { createdDate: new Date(Date.now() - 40 * 86400000).toISOString() }), offre(3, 'REJETEE'),
    ] });
    expect(page.vues().map((v) => v.nombre)).toEqual([2, 1, 0, 1, 3]);
    expect(page.liste().map((d) => d.id)).toEqual([1, 2]);
    page.choisirStatut('REJETEE'); // hors de l'onglet ouvert : cherché dans toutes les demandes
    expect(page.liste().map((d) => d.id)).toEqual([3]);
  });

  it('audiences : charge toutes les pages du serveur, pas seulement les 50 premières', () => {
    const { page } = ouvrir('AUDIENCE');
    http.expectOne((r) => r.url.endsWith('/demandes-audience') && r.params.get('page') === '1')
      .flush({ data: [audience(1, 'EN_ATTENTE', '2020-01-01')], pagination: { totalPages: 2 } });
    http.expectOne((r) => r.params.get('page') === '2').flush({ data: [audience(1, 'EN_ATTENTE', '2020-01-01'), audience(2, 'ACCEPTE', '2999-01-01'), audience(3, 'ACCEPTE', '2020-01-01')] });
    // À traiter, date dépassée, à venir, archives, toutes — et aucun doublon entre les pages
    expect(page.vues().map((v) => v.nombre)).toEqual([1, 1, 1, 1, 3]);
  });

  it('ouvre la demande du lien d\'une notification', () => {
    const { texte } = ouvrir('OFFRE', { open: '3' });
    http.expectOne((r) => r.url.endsWith('/offres')).flush({ data: [offre(1, 'EN_ATTENTE'), offre(3, 'REJETEE', { motifRefus: 'Hors sujet' })] });
    expect(texte()).toContain('Motif du rejet');
    expect(texte()).toContain('Hors sujet');
  });

  it('agent : demande d\'abord si la direction est concernée, puis valide avec le rendez-vous', async () => {
    const { page, texte, bouton } = ouvrir('AIDE', { espace: 'agent', permissions: ['CONSULTER', 'VALIDER', 'REJETER'] });
    http.expectOne((r) => r.url.endsWith('/aides')).flush({ data: [{ ...offre(0, ''), idaide: 5, typeAide: 'MEDICAL', statusAide: 'EN_ATTENTE' }] });
    page.ouverteId.set(5);
    bouton('Valider').click();
    expect(texte()).toContain('Concerne-t-elle votre direction');
    bouton('Oui, valider').click();
    expect(texte()).toContain('Date de rendez-vous');
    bouton('Enregistrer').click();
    await Promise.resolve();
    const requete = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/aides/5/evaluer'));
    expect(requete.request.body).toEqual({ statusAide: 'VALIDEE' });
  });

  it('un rejet exige un motif, envoyé sous le nom attendu par le serveur', async () => {
    const { f, page, texte, bouton } = ouvrir('OFFRE');
    http.expectOne((r) => r.url.endsWith('/offres')).flush({ data: [offre(1, 'EN_ATTENTE')] });
    page.ouverteId.set(1);
    bouton('Rejeter').click();
    bouton('Enregistrer').click();
    expect(texte()).toContain('Indiquez le motif du rejet');
    const champ = (f.nativeElement as HTMLElement).querySelector<HTMLTextAreaElement>('#dfTexte')!;
    champ.value = 'Dossier incomplet';
    champ.dispatchEvent(new Event('input'));
    bouton('Enregistrer').click();
    await Promise.resolve();
    expect(http.expectOne((r) => r.url.endsWith('/offres/1/evaluer')).request.body).toEqual({ statusOffre: 'REJETEE', motifRefus: 'Dossier incomplet' });
  });

  it('consultation seule : aucune action de décision ni de redirection', () => {
    const { page, texte } = ouvrir('OFFRE', { espace: 'agent', permissions: ['CONSULTER'] });
    http.expectOne((r) => r.url.endsWith('/offres')).flush({ data: [offre(1, 'EN_ATTENTE')] });
    page.ouverteId.set(1);
    const t = texte();
    for (const absent of ['Valider', 'Rejeter', 'Rediriger', 'Supprimer', 'Traiter ']) expect(t).not.toContain(absent);
  });

  it('une audience à la date passée n\'est pas proposée d\'office à cette date', () => {
    const { page, bouton, texte } = ouvrir('AUDIENCE');
    http.expectOne((r) => r.url.endsWith('/demandes-audience')).flush({ data: [audience(1, 'EN_ATTENTE', '2020-01-01')], pagination: { totalPages: 1 } });
    page.ouverteId.set(1);
    bouton('Accepter').click();
    expect(texte()).toContain('proposez-en une nouvelle');
    bouton('Enregistrer').click();
    expect(texte()).toContain("Indiquez la date et l'heure de l'audience");
  });

  it('traduit les trois modules dans la même forme', () => {
    expect(versDemande('AUDIENCE', audience(9, 'ACCEPTE', '2027-01-02', { actionCochee: 'URGENT' }))).toMatchObject({ id: 9, urgent: true, souhaitHeure: '10:00', objet: 'Audience avec le DG' });
    expect(versDemande('OFFRE', offre(4, 'EN_ATTENTE', { demandeOffre_filename: 'd.pdf' })).pieces).toEqual([{ chemin: 'fichier/demandeOffre', libelle: 'Dossier de demande', nom: 'd.pdf' }]);
  });
});
