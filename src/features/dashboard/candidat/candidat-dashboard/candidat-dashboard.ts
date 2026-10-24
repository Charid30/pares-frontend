// candidat-dashboard.ts — Tableau de bord candidat (épuré, 2026-10-24) : la demande de stage en cours et son
// avancement d'abord, puis ce qui attend une action du candidat, les accès rapides et l'historique récent.
import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router, RouterModule } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { AuthService } from '../../../../core/services/auth.service';
import { environment } from '../../../../environments/environment';

interface StageResume {
  idstage: number;
  typeStage: string;
  niveau: string | null;
  domaineStage: string;
  dureeStage: number;
  statusStage: string;
  statutAffiche?: string;
  dateDebutEffective: string | null;
  dateFinEffective: string | null;
  documentsRejetes: string | null;
  createdDate: string;
  stage_parent_idstage: number | null;
  rapportInfo?: { peutSoumettre: boolean; rapportExiste: boolean } | null;
  chaine?: { finProlongation: string | null; prolonge: boolean };
}

type Ton = 'neutre' | 'attente' | 'succes' | 'danger';

interface ElementHistorique {
  libelle: string;
  detail: string;
  statut: string;
  ton: Ton;
  date: string;
  lien: string;
}

interface ActionAFaire {
  texte: string;
  lien: string;
  libelleLien: string;
}

/** Étapes affichées de la demande de stage (circuit validé le 2026-10-21). */
const ETAPES = ['Déposée', 'En traitement', 'Approuvée', 'Convention', 'En stage'];
const ETAPE_PAR_STATUT: Record<string, number> = {
  EN_ATTENTE: 0, EN_COURS_DE_TRAITEMENT: 1, PROGRAMMATION_EN_COURS: 2, ACCEPTE: 3,
  EN_COURS: 4, SUSPENDU: 4, PROLONGE: 4, EXPIRE: 5, RAPPORT_SOUMIS: 5, TERMINE: 5,
};
/** Priorité pour choisir « la » demande à mettre en avant (la plus active d'abord). */
const PRIORITE = ['EN_COURS', 'PROLONGE', 'SUSPENDU', 'ACCEPTE', 'PROGRAMMATION_EN_COURS', 'EN_COURS_DE_TRAITEMENT',
  'EN_ATTENTE', 'REJETE', 'EXPIRE', 'RAPPORT_SOUMIS', 'TERMINE', 'ANNULE'];

const LIBELLES: Record<string, string> = {
  EN_ATTENTE: 'En attente', EN_COURS_DE_TRAITEMENT: 'En traitement', PROGRAMMATION_EN_COURS: 'En cours de programmation',
  ACCEPTE: 'Accepté', EN_COURS: 'En cours', PROLONGE: 'Prolongé', SUSPENDU: 'Suspendu', EXPIRE: 'Terminé',
  RAPPORT_SOUMIS: 'Rapport soumis', TERMINE: 'Terminé', REJETE: 'Rejeté', ANNULE: 'Annulé',
  VALIDEE: 'Validée', REJETEE: 'Rejetée', ACTIVE: 'Active', CLOTUREE: 'Clôturée', EN_TRAITEMENT: 'En traitement',
};
const TON: Record<string, Ton> = {
  EN_ATTENTE: 'attente', EN_COURS_DE_TRAITEMENT: 'attente', PROGRAMMATION_EN_COURS: 'attente', EN_TRAITEMENT: 'attente',
  SUSPENDU: 'attente', ACCEPTE: 'succes', EN_COURS: 'succes', PROLONGE: 'succes', VALIDEE: 'succes', ACTIVE: 'succes',
  TERMINE: 'neutre', EXPIRE: 'neutre', RAPPORT_SOUMIS: 'neutre', CLOTUREE: 'neutre', ANNULE: 'neutre',
  REJETE: 'danger', REJETEE: 'danger',
};
const TYPES_STAGE: Record<string, string> = { SOUTENANCE: 'Stage de soutenance', PERFECTIONNEMENT: 'Stage de perfectionnement' };

@Component({
  selector: 'app-candidat-dashboard',
  imports: [CommonModule, RouterModule],
  templateUrl: './candidat-dashboard.html',
})
export class CandidatDashboard implements OnInit {
  readonly etapes = ETAPES;
  readonly accesRapides = [
    { libelle: 'Mes stages', icone: 'M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253', lien: '/dashboard/candidat/stages' },
    { libelle: 'Renouvellements', icone: 'M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15', lien: '/dashboard/candidat/mes-renouvellements' },
    { libelle: 'Mes documents', icone: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z', lien: '/dashboard/candidat/documents' },
    { libelle: 'Offres de service', icone: 'M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z', lien: '/dashboard/candidat/opportunites/offres-commerciales' },
    { libelle: 'Soutien social', icone: 'M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z', lien: '/dashboard/candidat/opportunites/aides-sociales' },
    { libelle: 'Audiences', icone: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z', lien: '/dashboard/candidat/opportunites/demandes-audience' },
  ];

  prenom = '';
  dateDuJour = '';
  chargement = true;

  stage: StageResume | null = null;
  nbDemandesStage = 0;
  aFaire: ActionAFaire[] = [];
  historique: ElementHistorique[] = [];

  private api = environment.apiUrl;

  constructor(
    private authService: AuthService,
    private router: Router,
    private http: HttpClient,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    const user = this.authService.getCurrentUser();
    if (!user) { this.router.navigate(['/auth/login']); return; }
    this.prenom = user.prenom || user.username || '';
    const date = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    this.dateDuJour = date.charAt(0).toUpperCase() + date.slice(1);
    this.charger();
  }

  private liste<T>(url: string, params?: Record<string, string>) {
    return this.http.get<any>(`${this.api}${url}`, { params }).pipe(
      map(res => (res?.data ?? []) as T[]),
      catchError(() => of([] as T[])),
    );
  }

  private charger(): void {
    forkJoin({
      stages: this.liste<StageResume>('/candidat/mes-demandes-stage'),
      renouvellements: this.liste<any>('/candidat/renouvellements'),
      aides: this.liste<any>('/aides/mes-aides', { page: '1', limit: '5' }),
      offres: this.liste<any>('/offres/mes-offres', { page: '1', limit: '5' }),
      audiences: this.liste<any>('/demandes-audience/mes-demandes', { page: '1', limit: '5' }),
    }).subscribe(({ stages, renouvellements, aides, offres, audiences }) => {
      const demandes = stages.filter(s => !s.stage_parent_idstage);
      this.nbDemandesStage = demandes.length;
      this.stage = this.demandePrincipale(demandes);
      this.aFaire = this.actionsAFaire(demandes, renouvellements);
      this.historique = this.construireHistorique(demandes, aides, offres, audiences);
      this.chargement = false;
      this.cdr.detectChanges();
    });
  }

  private demandePrincipale(demandes: StageResume[]): StageResume | null {
    if (!demandes.length) return null;
    const rang = (s: StageResume) => {
      const i = PRIORITE.indexOf(s.statutAffiche || s.statusStage);
      return i < 0 ? PRIORITE.length : i;
    };
    return [...demandes].sort((a, b) => rang(a) - rang(b)
      || new Date(b.createdDate).getTime() - new Date(a.createdDate).getTime())[0];
  }

  private actionsAFaire(demandes: StageResume[], renouvellements: any[]): ActionAFaire[] {
    const actions: ActionAFaire[] = [];
    if (demandes.some(s => s.statusStage === 'REJETE' && s.documentsRejetes)) {
      actions.push({ texte: 'Des documents de votre demande de stage sont à remplacer.', lien: '/dashboard/candidat/stages', libelleLien: 'Remplacer' });
    }
    if (demandes.some(s => s.rapportInfo?.peutSoumettre && !s.rapportInfo.rapportExiste)) {
      actions.push({ texte: 'Votre stage est terminé : déposez votre rapport de stage.', lien: '/dashboard/candidat/stages', libelleLien: 'Déposer' });
    }
    if (renouvellements.some(r => r.statusRenouvellement === 'REJETE')) {
      actions.push({ texte: 'Une demande de renouvellement a été rejetée et peut être soumise à nouveau.', lien: '/dashboard/candidat/mes-renouvellements', libelleLien: 'Voir' });
    }
    return actions;
  }

  private construireHistorique(demandes: StageResume[], aides: any[], offres: any[], audiences: any[]): ElementHistorique[] {
    const elements: ElementHistorique[] = [
      ...demandes.filter(s => s !== this.stage).map(s => this.element(
        TYPES_STAGE[s.typeStage] || 'Stage', `${s.dureeStage} mois · ${s.domaineStage}`, s.statutAffiche || s.statusStage, s.createdDate, '/dashboard/candidat/stages')),
      ...aides.map(a => this.element('Soutien social', a.titre || a.typeAide, a.statusAide, a.createdDate, '/dashboard/candidat/opportunites/aides-sociales')),
      ...offres.map(o => this.element('Offre de service', o.titre || o.typeOffre, o.statusOffre, o.createdDate, '/dashboard/candidat/opportunites/offres-commerciales')),
      ...audiences.map(d => this.element('Demande d\'audience', this.formatDate(d.dateAudienceConfirmee || d.dateAudience), d.status, d.createdDate, '/dashboard/candidat/opportunites/demandes-audience')),
    ];
    return elements.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 5);
  }

  private element(libelle: string, detail: string, statut: string, date: string, lien: string): ElementHistorique {
    return { libelle, detail: detail || '', statut: LIBELLES[statut] || statut, ton: TON[statut] || 'neutre', date, lien };
  }

  // ── Affichage de la demande mise en avant ─────────────────────────────────

  get statut(): string { return this.stage ? (this.stage.statutAffiche || this.stage.statusStage) : ''; }
  get libelleStatut(): string { return LIBELLES[this.statut] || this.statut; }
  get tonStatut(): Ton { return TON[this.statut] || 'neutre'; }
  get estRefusee(): boolean { return ['REJETE', 'ANNULE'].includes(this.statut); }
  get etapeCourante(): number { return ETAPE_PAR_STATUT[this.statut] ?? 0; }
  get titreStage(): string {
    if (!this.stage) return '';
    const niveau = this.stage.niveau ? ` · ${this.stage.niveau === 'BAC_PRO' ? 'BAC PRO' : this.stage.niveau.charAt(0) + this.stage.niveau.slice(1).toLowerCase()}` : '';
    return `${TYPES_STAGE[this.stage.typeStage] || 'Stage'}${niveau}`;
  }
  /** Peut-on déposer une nouvelle demande ? (pas de demande active ou rejetée à corriger) */
  get peutDemander(): boolean {
    return !this.stage || ['EXPIRE', 'RAPPORT_SOUMIS', 'TERMINE', 'ANNULE'].includes(this.statut);
  }

  get prochaineEtape(): string {
    const s = this.stage;
    if (!s) return '';
    switch (this.statut) {
      case 'EN_ATTENTE': return 'Votre demande a bien été reçue. Elle sera examinée par la direction concernée.';
      case 'EN_COURS_DE_TRAITEMENT': return 'La direction concernée examine votre demande. Vous serez notifié de sa décision.';
      case 'PROGRAMMATION_EN_COURS': return 'Votre demande est approuvée. La DRH prépare votre convention de stage.';
      case 'ACCEPTE': return s.dateDebutEffective
        ? `Votre convention est prête. Votre stage commence le ${this.formatDate(s.dateDebutEffective)}.`
        : 'Votre convention est prête.';
      case 'EN_COURS': return s.dateFinEffective ? `Votre stage est en cours jusqu'au ${this.formatDate(s.dateFinEffective)}.` : 'Votre stage est en cours.';
      case 'PROLONGE': return s.chaine?.finProlongation ? `Votre stage est prolongé jusqu'au ${this.formatDate(s.chaine.finProlongation)}.` : 'Votre stage est prolongé.';
      case 'SUSPENDU': return 'Votre stage est suspendu.';
      case 'EXPIRE': return s.rapportInfo?.rapportExiste ? 'Votre rapport de stage a été déposé.' : 'Votre stage est terminé. Déposez votre rapport de stage pour obtenir votre attestation.';
      case 'RAPPORT_SOUMIS': return 'Votre rapport est en cours d\'évaluation.';
      case 'TERMINE': return 'Votre stage est terminé. Votre attestation est disponible dans vos documents.';
      case 'REJETE': return s.documentsRejetes
        ? 'Votre demande a été rejetée : remplacez les documents non conformes puis soumettez-la à nouveau.'
        : 'Votre demande a été rejetée. Consultez le motif dans « Mes stages ».';
      default: return '';
    }
  }

  formatDate(d: string | null | undefined): string {
    return d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  }
}
