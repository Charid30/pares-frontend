// src/features/dashboard/agent/modules/suivi-stage/agent-suivi-stage.ts
// Suivi des stagiaires en stage (épuré, 2026-10-24) : chiffres utiles, filtre par type, tri, liste claire
// sur ordinateur et cartes sur téléphone, fenêtre de détail sobre.
import { ChangeDetectorRef, Component, HostListener, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { AuthService } from '../../../../../core/services/auth.service';
import { SearchService } from '../../../../../core/services/search.service';
import { classesStatut } from '../../../../../core/constants/statuts';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime, distinctUntilChanged, skip } from 'rxjs/operators';
import { environment } from '../../../../../environments/environment';

interface SuiviStage {
  idstage: number;
  typeStage: string;
  domaineStage?: string;
  dureeStage?: number;           // en mois
  dateDebutEffective?: string;
  dateFinEffective?: string;
  estRenouvellement?: boolean;
  stage_parent_idstage?: number;
  dateDebutChaine?: string;
  moisConsommes?: number;
  moisRestantsAvantLimit?: number;
  renouvellementPossible?: boolean;
  joursRestants?: number | null;
  // Suspension : décompte arrêté, fin reportée de la durée de la suspension
  suspendu?: boolean;
  suspension?: { dateDebut: string; dateReprise: string } | null;
  joursSuspendus?: number;
  dateFinPrevue?: string | null;
  candidat?: { idcandidats: number; nom: string; prenom: string; email: string; telephone?: string };
}

type Tri = 'fin' | 'avancement' | 'nom';
type Urgence = 'proche' | 'bientot' | 'normal';

@Component({
  selector: 'app-agent-suivi-stage',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './agent-suivi-stage.html',
})
export class AgentSuiviStage implements OnInit {

  // Recherche : barre « Rechercher… » du header de l'espace agent (comme l'admin)
  private readonly rechercheHeader = (() => {
    const searchService = inject(SearchService);
    const cdr = inject(ChangeDetectorRef);
    searchService.activer();
    return searchService.term$
      .pipe(skip(1), debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe(term => { this.search = term.trim(); this.filtrer(); cdr.markForCheck(); });
  })();

  readonly classeSuspendu = classesStatut('SUSPENDU');
  readonly types = [
    { valeur: '', libelle: 'Tous' },
    { valeur: 'SOUTENANCE', libelle: 'Soutenance' },
    { valeur: 'PERFECTIONNEMENT', libelle: 'Perfectionnement' },
  ];
  readonly tris: { valeur: Tri; libelle: string }[] = [
    { valeur: 'fin', libelle: 'Fin la plus proche' },
    { valeur: 'avancement', libelle: 'Avancement' },
    { valeur: 'nom', libelle: 'Nom' },
  ];

  stages: SuiviStage[] = [];
  stagesFiltres: SuiviStage[] = [];
  loading = false;
  erreur = '';
  search = '';
  filtreType = '';
  tri: Tri = 'fin';
  showDetailModal = false;
  detailItem: SuiviStage | null = null;

  get peutConsulter(): boolean { return this.authService.hasPermission('SUIVI_STAGE', 'CONSULTER'); }

  private apiUrl = environment.apiUrl;

  constructor(
    private http: HttpClient,
    private authService: AuthService,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    if (!this.peutConsulter) return;
    this.charger();
  }

  charger(): void {
    this.loading = true;
    this.erreur = '';
    this.http.get<any>(`${this.apiUrl}/stages/suivi`).subscribe({
      next: (res) => {
        this.stages = res.data?.items || [];
        this.filtrer();
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.erreur = err.error?.message || 'Erreur lors du chargement';
        this.loading = false;
        this.cdr.detectChanges();
      },
    });
  }

  filtrer(): void {
    const terme = this.search.toLowerCase();
    const liste = this.stages.filter(s => {
      const nom = `${s.candidat?.nom || ''} ${s.candidat?.prenom || ''} ${s.candidat?.email || ''} ${s.domaineStage || ''}`.toLowerCase();
      return (!terme || nom.includes(terme)) && (!this.filtreType || s.typeStage === this.filtreType);
    });
    // Les stages suspendus passent après les autres : leur fin est reportée
    const jours = (s: SuiviStage) => (s.suspendu ? Number.MAX_SAFE_INTEGER : s.joursRestants ?? Number.MAX_SAFE_INTEGER);
    const nom = (s: SuiviStage) => `${s.candidat?.nom || ''} ${s.candidat?.prenom || ''}`.trim().toLowerCase();
    liste.sort((a, b) => this.tri === 'fin' ? jours(a) - jours(b)
      : this.tri === 'avancement' ? this.getAvancement(b) - this.getAvancement(a)
      : nom(a).localeCompare(nom(b), 'fr'));
    this.stagesFiltres = liste;
  }

  choisirType(valeur: string): void {
    this.filtreType = valeur;
    this.filtrer();
  }

  // ── Chiffres ─────────────────────────────────────────────────────────────

  get suspendus(): number { return this.stages.filter(s => s.suspendu).length; }
  get finSous30Jours(): number { return this.stages.filter(s => !s.suspendu && (s.joursRestants ?? 999) <= 30).length; }
  get finSous7Jours(): number { return this.stages.filter(s => !s.suspendu && (s.joursRestants ?? 999) <= 7).length; }

  /** Durée moyenne prévue, en mois (une décimale) */
  get dureeMoyenne(): string {
    const valides = this.stages.filter(s => s.dureeStage);
    if (!valides.length) return '—';
    const moy = valides.reduce((acc, s) => acc + (s.dureeStage || 0), 0) / valides.length;
    return moy.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
  }

  // ── Affichage ────────────────────────────────────────────────────────────

  getInitiales(s: SuiviStage): string {
    if (!s.candidat) return '?';
    return ((s.candidat.prenom?.[0] || '') + (s.candidat.nom?.[0] || '')).toUpperCase() || '?';
  }

  nomComplet(s: SuiviStage): string {
    return `${s.candidat?.prenom || ''} ${s.candidat?.nom || ''}`.trim() || '—';
  }

  getTypeLabel(type: string): string {
    const labels: Record<string, string> = { SOUTENANCE: 'Soutenance', PERFECTIONNEMENT: 'Perfectionnement' };
    return labels[type] || type;
  }

  urgence(s: SuiviStage): Urgence {
    if (s.suspendu) return 'normal';
    const j = s.joursRestants ?? 999;
    return j <= 7 ? 'proche' : j <= 30 ? 'bientot' : 'normal';
  }

  libelleRestant(s: SuiviStage): string {
    const j = s.joursRestants;
    if (s.suspendu) return j === null || j === undefined ? 'Décompte arrêté' : `${j} jour${j > 1 ? 's' : ''} à la reprise`;
    if (j === null || j === undefined) return '';
    if (j <= 0) return 'Se termine aujourd\'hui';
    return j === 1 ? '1 jour restant' : `${j} jours restants`;
  }

  /** Part des jours de stage déjà faits, sans les jours de suspension (figée pendant une suspension) */
  getAvancement(s: SuiviStage): number {
    if (!s.dateDebutEffective || !s.dateFinEffective || s.joursRestants === null || s.joursRestants === undefined) return 0;
    const jours = (new Date(s.dateFinEffective).getTime() - new Date(s.dateDebutEffective).getTime()) / 86400000;
    const total = jours - (s.joursSuspendus || 0);
    if (total <= 0) return 100;
    return Math.max(0, Math.min(100, Math.round((1 - s.joursRestants / total) * 100)));
  }

  // ── Détail ───────────────────────────────────────────────────────────────

  voirDetail(s: SuiviStage): void {
    this.detailItem = s;
    this.showDetailModal = true;
    this.cdr.detectChanges();
  }

  fermerDetail(): void {
    this.showDetailModal = false;
    this.detailItem = null;
  }

  @HostListener('document:keydown.escape')
  fermerAvecEchap(): void {
    if (this.showDetailModal) { this.fermerDetail(); this.cdr.detectChanges(); }
  }
}
