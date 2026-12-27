// Suspensions / annulations de stage — écran commun à l'admin et aux agents (circuit du 2026-12-27).
// - le candidat demande (date de début, et date de reprise pour une suspension) ;
// - seuls les agents RH (lecture globale) et l'admin décident, avec la possibilité de retenir
//   d'autres dates ; la direction du stage consulte ses dossiers ;
// - l'effet s'applique à la date retenue, la reprise reporte la fin du stage (serveur).
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, NgClass } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { SearchService } from '../../../core/services/search.service';
import { ToastService } from '../../../core/services/toast.service';
import { ConfirmService } from '../../../core/services/confirm.service';
import { classesStatut } from '../../../core/constants/statuts';
import { StatCard } from '../stat-card/stat-card';

export interface DemandeModif {
  id: number;
  stage_idstage: number;
  type: 'SUSPENSION' | 'ANNULATION';
  motif: string;
  dateDebut: string | null;
  dateReprise: string | null;
  dateDebutRetenue: string | null;
  dateRepriseRetenue: string | null;
  justification_filename: string | null;
  lettreManuscrite_filename: string | null;
  status: 'EN_ATTENTE' | 'APPROUVEE' | 'REJETEE';
  reponse_drh: string | null;
  createdDate: string;
  processedDate: string | null;
  processedBy: string | null;
  appliqueeLe: string | null;
  repriseLe: string | null;
  dateFinAvantSuspension: string | null;
  peutDecider?: boolean;
  stage?: {
    idstage: number; typeStage?: string; niveau?: string; domaineStage?: string; statusStage?: string;
    dateDebutEffective?: string | null; dateFinEffective?: string | null;
    direction?: { iddirection: number; nom: string; accronyme?: string } | null;
  };
  candidat?: { idcandidats: number; nom: string; prenom: string; email: string; telephone?: string };
}

/** État affiché d'une demande, du dépôt à la reprise. */
export type EtatModif = 'A_TRAITER' | 'PROGRAMMEE' | 'SUSPENDU' | 'REPRIS' | 'ANNULE' | 'REJETEE';
type Onglet = 'A_TRAITER' | 'PROGRAMMEE' | 'SUSPENDU' | 'TERMINEE' | 'REJETEE' | 'TOUTES';

const ETATS: Record<EtatModif, { libelle: string; statut: string }> = {
  A_TRAITER:  { libelle: 'À traiter',  statut: 'EN_ATTENTE' },
  PROGRAMMEE: { libelle: 'Programmée', statut: 'PROGRAMMATION_EN_COURS' },
  SUSPENDU:   { libelle: 'Suspendu',   statut: 'SUSPENDU' },
  REPRIS:     { libelle: 'Repris',     statut: 'EN_COURS' },
  ANNULE:     { libelle: 'Annulé',     statut: 'ANNULE' },
  REJETEE:    { libelle: 'Rejetée',    statut: 'REJETEE' },
};

const JOUR_MS = 86400000;
const versDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`);
const ecartJours = (a: string, b: string) => Math.round((versDate(b).getTime() - versDate(a).getTime()) / JOUR_MS);
const ajouterJours = (iso: string, n: number) => new Date(versDate(iso).getTime() + n * JOUR_MS).toISOString().slice(0, 10);

@Component({
  selector: 'app-suspensions-gestion',
  standalone: true,
  imports: [NgClass, FormsModule, DatePipe, StatCard],
  templateUrl: './suspensions-gestion.html',
})
export class SuspensionsGestion implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly api = `${environment.apiUrl}/stages/demandes-modification`;

  readonly demandes = signal<DemandeModif[]>([]);
  readonly chargement = signal(false);
  readonly erreurChargement = signal('');

  // Filtres
  readonly recherche = signal('');
  readonly onglet = signal<Onglet>('A_TRAITER');
  readonly filtreType = signal<'' | 'SUSPENSION' | 'ANNULATION'>('');
  readonly filtreDirection = signal<number | null>(null);
  showFiltres = false;

  // Détail
  readonly selection = signal<DemandeModif | null>(null);
  decision: 'APPROUVEE' | 'REJETEE' | '' = '';
  dateDebutRetenue = '';
  dateRepriseRetenue = '';
  motifRejet = '';
  envoi = false;
  erreurDecision = '';

  readonly peutDecider = computed(() => this.demandes().some(d => d.peutDecider));

  readonly directions = computed(() => {
    const vues = new Map<number, string>();
    for (const d of this.demandes()) {
      const dir = d.stage?.direction;
      if (dir) vues.set(dir.iddirection, dir.accronyme || dir.nom);
    }
    return [...vues.entries()].map(([id, nom]) => ({ id, nom })).sort((a, b) => a.nom.localeCompare(b.nom));
  });

  readonly compteurs = computed(() => {
    const c = { A_TRAITER: 0, PROGRAMMEE: 0, SUSPENDU: 0, TERMINEE: 0, REJETEE: 0, TOUTES: 0, ANNULE: 0 };
    for (const d of this.demandes()) {
      const e = this.etat(d);
      c.TOUTES += 1;
      if (e === 'A_TRAITER') c.A_TRAITER += 1;
      else if (e === 'PROGRAMMEE') c.PROGRAMMEE += 1;
      else if (e === 'SUSPENDU') c.SUSPENDU += 1;
      else if (e === 'REJETEE') c.REJETEE += 1;
      else c.TERMINEE += 1;
      if (e === 'ANNULE') c.ANNULE += 1;
    }
    return c;
  });

  readonly nbFiltresActifs = computed(() => (this.filtreType() ? 1 : 0) + (this.filtreDirection() ? 1 : 0));

  readonly liste = computed(() => {
    const terme = this.recherche().toLowerCase();
    const onglet = this.onglet();
    return this.demandes().filter((d) => {
      const e = this.etat(d);
      const dansOnglet = onglet === 'TOUTES'
        || (onglet === 'TERMINEE' ? (e === 'REPRIS' || e === 'ANNULE') : e === onglet);
      if (!dansOnglet) return false;
      if (this.filtreType() && d.type !== this.filtreType()) return false;
      if (this.filtreDirection() && d.stage?.direction?.iddirection !== this.filtreDirection()) return false;
      if (!terme) return true;
      const texte = `${d.candidat?.prenom || ''} ${d.candidat?.nom || ''} ${d.candidat?.email || ''} ${d.stage?.domaineStage || ''} ${d.motif}`.toLowerCase();
      return texte.includes(terme);
    });
  });

  readonly onglets: { cle: Onglet; libelle: string }[] = [
    { cle: 'A_TRAITER', libelle: 'À traiter' },
    { cle: 'PROGRAMMEE', libelle: 'Programmées' },
    { cle: 'SUSPENDU', libelle: 'En suspension' },
    { cle: 'TERMINEE', libelle: 'Reprises / annulés' },
    { cle: 'REJETEE', libelle: 'Rejetées' },
    { cle: 'TOUTES', libelle: 'Toutes' },
  ];

  constructor() {
    const search = inject(SearchService);
    search.activer();
    search.term$.pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe(t => this.recherche.set(t.trim()));
  }

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.erreurChargement.set('');
    this.http.get<any>(this.api).subscribe({
      next: (res) => {
        this.demandes.set(res?.data || []);
        this.chargement.set(false);
        // Rien à traiter : on ouvre la vue de toutes les demandes
        if (this.onglet() === 'A_TRAITER' && !this.compteurs().A_TRAITER && this.demandes().length) this.onglet.set('TOUTES');
        const sel = this.selection();
        if (sel) this.selection.set(this.demandes().find(d => d.id === sel.id) || null);
      },
      error: (err) => {
        this.erreurChargement.set(err?.error?.message || 'Impossible de charger les demandes.');
        this.chargement.set(false);
      },
    });
  }

  // ── Affichage ──────────────────────────────────────────────
  etat(d: DemandeModif): EtatModif {
    if (d.status === 'EN_ATTENTE') return 'A_TRAITER';
    if (d.status === 'REJETEE') return 'REJETEE';
    if (!d.appliqueeLe) return 'PROGRAMMEE';
    if (d.type === 'ANNULATION') return 'ANNULE';
    return d.repriseLe ? 'REPRIS' : 'SUSPENDU';
  }
  libelleEtat(d: DemandeModif): string { return ETATS[this.etat(d)].libelle; }
  classeEtat(d: DemandeModif): string { return classesStatut(ETATS[this.etat(d)].statut); }
  classeType(d: DemandeModif): string {
    return d.type === 'SUSPENSION' ? 'bg-orange-50 text-orange-700 ring-1 ring-orange-200' : 'bg-gray-100 text-gray-700 ring-1 ring-gray-200';
  }
  nom(d: DemandeModif): string { return d.candidat ? `${d.candidat.prenom} ${d.candidat.nom}`.trim() : 'Candidat inconnu'; }
  initiales(d: DemandeModif): string {
    return ((d.candidat?.prenom?.[0] || '') + (d.candidat?.nom?.[0] || '')).toUpperCase() || '?';
  }
  debut(d: DemandeModif): string | null { return d.dateDebutRetenue || d.dateDebut; }
  reprise(d: DemandeModif): string | null { return d.type === 'SUSPENSION' ? (d.dateRepriseRetenue || d.dateReprise) : null; }
  datesModifiees(d: DemandeModif): boolean {
    return d.status === 'APPROUVEE'
      && (d.dateDebutRetenue !== d.dateDebut || (d.type === 'SUSPENSION' && d.dateRepriseRetenue !== d.dateReprise));
  }
  dureeJours(debut: string | null, reprise: string | null): number {
    return debut && reprise ? Math.max(0, ecartJours(debut, reprise)) : 0;
  }

  /** Étapes de la frise du détail. */
  etapes(d: DemandeModif): { libelle: string; date: string | null; fait: boolean; refus?: boolean }[] {
    const e = this.etat(d);
    const liste: { libelle: string; date: string | null; fait: boolean; refus?: boolean }[] = [
      { libelle: 'Demande déposée', date: d.createdDate, fait: true },
      {
        libelle: d.status === 'REJETEE' ? 'Rejetée par la DRH' : 'Décision de la DRH',
        date: d.processedDate, fait: d.status !== 'EN_ATTENTE', refus: d.status === 'REJETEE',
      },
    ];
    if (d.status === 'REJETEE') return liste;
    liste.push({
      libelle: d.type === 'SUSPENSION' ? 'Début de la suspension' : 'Annulation effective',
      date: this.debut(d), fait: !!d.appliqueeLe,
    });
    if (d.type === 'SUSPENSION') liste.push({ libelle: 'Reprise du stage', date: this.reprise(d), fait: e === 'REPRIS' });
    return liste;
  }

  // ── Détail et décision ────────────────────────────────────
  ouvrir(d: DemandeModif): void {
    this.selection.set(d);
    this.decision = '';
    this.dateDebutRetenue = (d.dateDebut || '').slice(0, 10);
    this.dateRepriseRetenue = (d.dateReprise || '').slice(0, 10);
    this.motifRejet = '';
    this.erreurDecision = '';
  }

  fermer(): void {
    if (this.envoi) return;
    this.selection.set(null);
  }

  /** Fin du stage après la reprise : fin actuelle + jours de suspension saisis dans la décision. */
  nouvelleFin(d: DemandeModif): string | null {
    return this.finReportee(d, this.dateDebutRetenue, this.dateRepriseRetenue);
  }

  /** Fin du stage avec la suspension approuvée (même calcul que la reprise côté serveur) ; null sans objet. */
  finApresSuspension(d: DemandeModif): string | null {
    if (d.type !== 'SUSPENSION' || d.status !== 'APPROUVEE' || d.stage?.statusStage === 'ANNULE') return null;
    if (d.repriseLe && !d.dateFinAvantSuspension) return null; // stage déjà arrêté : rien n'a été reporté
    return this.finReportee(d, d.dateDebutRetenue, d.dateRepriseRetenue);
  }

  /** Fin d'avant la suspension : après la reprise, la fin du stage est déjà la nouvelle. */
  finInitiale(d: DemandeModif): string | null {
    return d.dateFinAvantSuspension || d.stage?.dateFinEffective || null;
  }

  private finReportee(d: DemandeModif, debut: string | null, reprise: string | null): string | null {
    const fin = this.finInitiale(d);
    const jours = this.dureeJours(debut, reprise);
    return fin && jours > 0 ? ajouterJours(fin, jours) : null;
  }

  datesProposeesDifferentes(d: DemandeModif): boolean {
    return this.dateDebutRetenue !== (d.dateDebut || '').slice(0, 10)
      || (d.type === 'SUSPENSION' && this.dateRepriseRetenue !== (d.dateReprise || '').slice(0, 10));
  }

  remettreDatesDemandees(d: DemandeModif): void {
    this.dateDebutRetenue = (d.dateDebut || '').slice(0, 10);
    this.dateRepriseRetenue = (d.dateReprise || '').slice(0, 10);
  }

  private controlerDates(d: DemandeModif): string {
    if (!this.dateDebutRetenue) return 'Indiquez la date de début.';
    const debutStage = d.stage?.dateDebutEffective?.slice(0, 10);
    const finStage = d.stage?.dateFinEffective?.slice(0, 10);
    if (debutStage && this.dateDebutRetenue < debutStage) return 'La date de début précède le début du stage.';
    if (finStage && this.dateDebutRetenue > finStage) return 'La date de début dépasse la fin du stage.';
    if (d.type === 'SUSPENSION') {
      if (!this.dateRepriseRetenue) return 'Indiquez la date de reprise.';
      if (this.dateRepriseRetenue <= this.dateDebutRetenue) return 'La reprise doit suivre le début de la suspension.';
    }
    return '';
  }

  async enregistrerDecision(): Promise<void> {
    const d = this.selection();
    if (!d) return;
    this.erreurDecision = '';
    if (!this.decision) { this.erreurDecision = 'Choisissez Approuver ou Rejeter.'; return; }
    if (this.decision === 'REJETEE' && !this.motifRejet.trim()) { this.erreurDecision = 'Indiquez le motif du rejet.'; return; }
    if (this.decision === 'APPROUVEE') {
      const err = this.controlerDates(d);
      if (err) { this.erreurDecision = err; return; }
    }

    const type = d.type === 'SUSPENSION' ? 'suspension' : 'annulation';
    const approuver = this.decision === 'APPROUVEE';
    const periode = d.type === 'SUSPENSION'
      ? `du ${this.fr(this.dateDebutRetenue)} à la reprise le ${this.fr(this.dateRepriseRetenue)}`
      : `à compter du ${this.fr(this.dateDebutRetenue)}`;
    const fin = d.type === 'SUSPENSION' ? this.nouvelleFin(d) : null;
    const ok = await this.confirm.demander({
      titre: approuver ? `Approuver la ${type}` : `Rejeter la demande de ${type}`,
      message: approuver
        ? `La ${type} du stage de ${this.nom(d)} sera appliquée ${periode}.${fin ? ` Le stage se terminera le ${this.fr(fin)} au lieu du ${this.fr(this.finInitiale(d))}.` : ''}`
        : `La demande de ${this.nom(d)} sera rejetée et le candidat prévenu avec le motif.`,
      detail: approuver && this.datesProposeesDifferentes(d)
        ? 'Les dates retenues diffèrent de celles demandées : le candidat en sera informé.'
        : undefined,
      confirmer: approuver ? 'Approuver' : 'Rejeter',
      danger: !approuver,
    });
    if (!ok) return;

    this.envoi = true;
    const corps: Record<string, string> = { status: this.decision };
    if (approuver) {
      corps['dateDebutRetenue'] = this.dateDebutRetenue;
      if (d.type === 'SUSPENSION') corps['dateRepriseRetenue'] = this.dateRepriseRetenue;
    } else {
      corps['reponse_drh'] = this.motifRejet.trim();
    }
    this.http.put<any>(`${this.api}/${d.id}/evaluer`, corps).subscribe({
      next: () => {
        this.envoi = false;
        this.toast.succes(approuver ? 'Demande approuvée' : 'Demande rejetée',
          approuver ? `La ${type} est enregistrée ${periode}.` : 'Le candidat a été prévenu.');
        this.selection.set(null);
        this.charger();
      },
      error: (err) => {
        this.envoi = false;
        this.erreurDecision = err?.error?.message || 'La décision n\'a pas pu être enregistrée.';
      },
    });
  }

  ouvrirLettre(d: DemandeModif, champ: 'lettre' | 'justification' = 'lettre'): void {
    this.http.get(`${this.api}/${d.id}/${champ}`, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      },
      error: () => this.toast.erreur('Erreur', 'Impossible d\'ouvrir le document.'),
    });
  }

  effacerFiltres(): void {
    this.filtreType.set('');
    this.filtreDirection.set(null);
  }

  fr(iso: string | null | undefined): string {
    return iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—';
  }
}
