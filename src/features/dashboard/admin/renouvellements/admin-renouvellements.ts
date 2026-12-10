// admin-renouvellements.ts — Liste et traitement des demandes de renouvellement (admin)
import { Component, OnInit, OnDestroy, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { environment } from '../../../../environments/environment';
import { StatCard } from '../../../../shared/components/stat-card/stat-card';
import { SearchService } from '../../../../core/services/search.service';
import { ToastService } from '../../../../core/services/toast.service';
import { ConfirmService } from '../../../../core/services/confirm.service';

interface Candidat {
  idcandidats: number;
  nom: string;
  prenom: string;
  email: string;
  telephone?: string;
}

interface StageActuel {
  idstage: number;
  domaineStage?: string;
  typeStage?: string;
  dateDebutEffective?: string;
  dateFinEffective?: string;
  candidat?: Candidat;
  /** Convention de la demande de stage (celle qui a validé le stage en cours) */
  documents?: { iddocument: number; document_filename: string }[];
  direction?: { iddirection: number; nom: string; accronyme?: string };
}

interface StageNouveau {
  idstage: number;
  statusStage: string;
  dateDebutEffective?: string;
  dateFinEffective?: string;
  dureeStage?: number;
  documents?: { document_filename: string; numeroConvention?: string | null }[];
  /** Ce stage a déjà été renouvelé (calculé par le serveur) */
  dejaRenouvele?: boolean;
  /** Autorisation active pour demander un nouveau renouvellement (stage fini) */
  autorisationRenouvellement?: { id: number; expiresAt: string } | null;
}

type StatusRenouvellement = 'EN_ATTENTE' | 'EN_COURS_DE_TRAITEMENT' | 'PROGRAMMATION_EN_COURS' | 'ACCEPTE' | 'REJETE' | 'EN_COURS' | 'EXPIRE' | 'TERMINE' | 'RAPPORT_SOUMIS';

export interface Renouvellement {
  idrenouvellement: number;
  statusRenouvellement: StatusRenouvellement;
  dureeDemandee: number;
  dateRenouvellement: string;
  lettreMotivationRenouvellement_filename?: string;
  peutAgir?: boolean;
  resoumis?: number;
  motifRefus?: string;
  createdBy?: string;
  lastModifiedBy?: string;
  lastModifiedDate?: string;
  stageActuel?: StageActuel;
  stageNouveau?: StageNouveau;
}

interface PaginatedResult {
  rows: Renouvellement[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  stats: { total: number; enAttente: number; enTraitement: number; approuve: number; accepte: number; enCours: number; expire: number; termine: number; rejete: number };
}

@Component({
  selector: 'app-admin-renouvellements',
  standalone: true,
  imports: [CommonModule, FormsModule, StatCard],
  templateUrl: './admin-renouvellements.html',
})
export class AdminRenouvellements implements OnInit, OnDestroy {
  private readonly confirmService = inject(ConfirmService);
  private readonly toastService = inject(ToastService);

  private readonly apiUrl = environment.apiUrl;

  renouvellements: Renouvellement[] = [];
  renouvellementsFiltres: Renouvellement[] = [];
  isLoading = false;
  filtreStatut = '';
  search = '';
  dateDebut = '';
  dateFin = '';
  erreur = '';
  // Pagination
  page = 1;
  limit = 15;
  total = 0;
  totalPages = 0;
  stats: PaginatedResult['stats'] = { total: 0, enAttente: 0, enTraitement: 0, approuve: 0, accepte: 0, enCours: 0, expire: 0, termine: 0, rejete: 0 };

  // Modal détail
  showModal = false;
  selected: Renouvellement | null = null;

  // Modal approbation (EN_ATTENTE / EN_COURS_DE_TRAITEMENT → PROGRAMMATION_EN_COURS)
  showApprobationModal = false;
  soumissionApprobation = false;

  // Modal réouverture (REJETE → EN_ATTENTE, admin seulement)
  showRouvrirModal = false;
  soumissionRouvrir = false;

  // Modal décision
  showDecisionModal = false;
  decisionType: 'ACCEPTE' | 'REJETE' | null = null;
  motifRefus = '';
  conventionFile: File | null = null;
  lettreNonConforme = false;
  dateDebutEffective = '';
  dureeAccordee: number | null = null;
  soumission = false;

  // Modal convention (remplacer/joindre après acceptation)
  showConventionModal = false;
  conventionRemplacement: File | null = null;
  soumissionConvention = false;
  printingAllDocs = false;
  downloadingAllDocs = false;

  // Panneau de filtres (icône entonnoir)
  showFiltres = false;
  private searchSub?: Subscription;

  constructor(
    private http: HttpClient,
    private cdr: ChangeDetectorRef,
    private searchService: SearchService,
  ) {}

  ngOnInit(): void {
    this.charger();
    // La recherche se fait via la barre globale du haut (comme la page Stages)
    this.searchSub = this.searchService.term$.pipe(
      debounceTime(300),
      distinctUntilChanged(),
    ).subscribe(term => {
      if (term === this.search) return;
      this.search = term;
      this.onFiltreChange();
      this.cdr.detectChanges();
    });
  }

  ngOnDestroy(): void {
    this.searchSub?.unsubscribe();
  }

  /** Nombre de filtres actifs (badge sur l'icône entonnoir) */
  get nbFiltresActifs(): number {
    return [this.filtreStatut, this.dateDebut, this.dateFin].filter(Boolean).length;
  }

  charger(): void {
    this.isLoading = true;
    this.erreur = '';
    const params: Record<string, string> = {
      page:  String(this.page),
      limit: String(this.limit),
    };
    if (this.filtreStatut) params['statusRenouvellement'] = this.filtreStatut;
    if (this.search.trim()) params['search'] = this.search.trim();
    if (this.dateDebut) params['dateDebut'] = this.dateDebut;
    if (this.dateFin)   params['dateFin']   = this.dateFin;

    this.http.get<{ success: boolean; data: PaginatedResult }>(`${this.apiUrl}/stages/renouvellements`, { params }).subscribe({
      next: (res) => {
        const data = res.data;
        this.renouvellements = data.rows ?? [];
        this.renouvellementsFiltres = data.rows ?? [];
        this.total = data.total;
        this.totalPages = data.totalPages;
        this.stats = data.stats;
        // Modal ouvert : rafraîchir le renouvellement affiché avec les données à jour
        if (this.showModal && this.selected) {
          const id = this.selected.idrenouvellement;
          this.selected = this.renouvellements.find(r => r.idrenouvellement === id) ?? this.selected;
        }
        this.isLoading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.erreur = 'Impossible de charger les demandes de renouvellement.';
        this.isLoading = false;
        this.cdr.detectChanges();
      },
    });
  }

  /** Clic sur une carte statistique : filtre la liste sur ce statut */
  filtrerParStatut(statut: string): void {
    this.filtreStatut = statut;
    this.onFiltreChange();
  }

  onFiltreChange(): void {
    this.page = 1;
    this.charger();
  }

  allerPage(p: number): void {
    if (p < 1 || p > this.totalPages) return;
    this.page = p;
    this.charger();
  }

  /** Réinitialise les filtres du panneau (la recherche reste pilotée par la barre du haut) */
  effacerFiltres(): void {
    this.filtreStatut = '';
    this.dateDebut = '';
    this.dateFin = '';
    this.page = 1;
    this.charger();
  }

  voirDetail(r: Renouvellement): void {
    this.selected = r;
    this.showModal = true;
    this.editionDates = false;
    this.erreur = '';
  }

  // ── Modification des dates du nouveau stage (comme pour une demande de stage) ──
  editionDates = false;
  nouvelleDateDebut = '';
  nouvelleDuree: number | null = null;
  savingDates = false;

  /** Dates modifiables tant que le renouvellement est accepté ou en cours */
  peutModifierDates(r: Renouvellement): boolean {
    return ['ACCEPTE', 'EN_COURS'].includes(r.statusRenouvellement) && !!r.stageNouveau?.idstage;
  }

  ouvrirEditionDates(): void {
    if (!this.selected?.stageNouveau) return;
    this.nouvelleDateDebut = (this.selected.stageNouveau.dateDebutEffective || '').slice(0, 10);
    this.nouvelleDuree = this.selected.stageNouveau.dureeStage ?? this.selected.dureeDemandee;
    this.editionDates = true;
  }

  async enregistrerDates(): Promise<void> {
    const stageId = this.selected?.stageNouveau?.idstage;
    if (!stageId || !this.nouvelleDateDebut || !this.nouvelleDuree) return;
    if (!(await this.confirmService.demander({ titre: 'Modifier les dates', message: 'Les dates du renouvellement seront mises à jour.', confirmer: 'Enregistrer' }))) return;
    this.savingDates = true;
    this.erreur = '';
    // Même route que la modification des dates d'un stage : la date de fin est recalculée
    // et le statut s'ajuste (ACCEPTE si la date de début est future, EN_COURS sinon).
    this.http.put<{ success: boolean; data: any }>(`${this.apiUrl}/stages/${stageId}`, {
      dateDebutEffective: this.nouvelleDateDebut,
      dureeStage: this.nouvelleDuree,
    }).subscribe({
      next: () => {
        this.savingDates = false;
        this.editionDates = false;
        this.toastService.succes('Dates du renouvellement mises à jour.');
        this.charger();
      },
      error: (err) => {
        this.savingDates = false;
        this.toastService.erreur(err.error?.message || 'Impossible de modifier les dates.');
        this.cdr.detectChanges();
      },
    });
  }

  fermerModal(): void {
    this.showModal = false;
    this.selected = null;
  }

  // ── Actions directes depuis la liste ────────────────────────────────────────

  accepterDirect(r: Renouvellement): void {
    this.selected = r;
    this.showModal = false;
    this.ouvrirDecision('ACCEPTE');
  }

  rejeterDirect(r: Renouvellement): void {
    this.selected = r;
    this.showModal = false;
    this.ouvrirDecision('REJETE');
  }

  rouvrirDirect(r: Renouvellement): void {
    this.selected = r;
    this.showModal = false;
    this.ouvrirRouvrir();
  }

  // ── Approbation (EN_ATTENTE → PROGRAMMATION_EN_COURS) — sinon automatique après 48 h ──

  peutApprouver(r: Renouvellement): boolean {
    return ['EN_ATTENTE', 'EN_COURS_DE_TRAITEMENT'].includes(r.statusRenouvellement);
  }

  ouvrirApprobation(): void {
    this.erreur = '';
    this.showApprobationModal = true;
  }

  fermerApprobation(): void {
    this.showApprobationModal = false;
  }

  async confirmerApprobation(): Promise<void> {
    if (!this.selected) return;
    if (!(await this.confirmService.demander({ titre: 'Approuver le renouvellement', message: 'Le renouvellement passera « En cours de programmation » et les agents RH seront prévenus.', confirmer: 'Approuver' }))) return;
    this.soumissionApprobation = true;
    this.http.put<{ success: boolean; data: any }>(
      `${this.apiUrl}/stages/renouvellements/${this.selected.idrenouvellement}/approuver`,
      {}
    ).subscribe({
      next: () => {
        this.soumissionApprobation = false;
        this.showApprobationModal = false;
        this.showModal = false;
        this.toastService.succes('Renouvellement approuvé : il peut maintenant être accepté avec sa convention.');
        this.charger();
      },
      error: (err) => {
        this.soumissionApprobation = false;
        this.toastService.erreur(err.error?.message || 'Une erreur est survenue.');
        this.cdr.detectChanges();
      },
    });
  }

  // ── Réouverture directe (REJETE → EN_ATTENTE, admin) ────────────────────────

  ouvrirRouvrir(): void {
    this.showRouvrirModal = true;
  }

  fermerRouvrir(): void {
    this.showRouvrirModal = false;
  }

  async confirmerRouvrir(): Promise<void> {
    if (!this.selected) return;
    if (!(await this.confirmService.demander({ titre: 'Rouvrir le renouvellement', message: 'Le renouvellement pourra de nouveau être traité.', confirmer: 'Rouvrir' }))) return;
    this.soumissionRouvrir = true;
    this.http.put<{ success: boolean; data: any }>(
      `${this.apiUrl}/stages/renouvellements/${this.selected.idrenouvellement}/rouvrir`,
      {}
    ).subscribe({
      next: () => {
        this.soumissionRouvrir = false;
        this.showRouvrirModal = false;
        this.showModal = false;
        this.toastService.succes('Renouvellement rouvert — il peut maintenant être traité.');
        this.charger();
      },
      error: (err) => {
        this.soumissionRouvrir = false;
        this.toastService.erreur(err.error?.message || 'Une erreur est survenue.');
        this.cdr.detectChanges();
      },
    });
  }

  async annulerApprobation(): Promise<void> {
    if (!this.selected || this.selected.statusRenouvellement !== 'PROGRAMMATION_EN_COURS') return;
    if (!(await this.confirmService.demander({ titre: 'Annuler l\'approbation', message: 'Le renouvellement repassera « En attente ».', confirmer: 'Annuler l\'approbation' }))) return;
    this.http.put<any>(`${this.apiUrl}/stages/renouvellements/${this.selected.idrenouvellement}/annuler-approbation`, {}).subscribe({
      next: () => {
        this.showModal = false;
        this.toastService.succes('Approbation annulée — le renouvellement est de nouveau en attente.');
        this.charger();
      },
      error: (err) => {
        this.toastService.erreur(err.error?.message || 'Erreur lors de l\'annulation.');
        this.cdr.detectChanges();
      },
    });
  }

  // ── Nouveau renouvellement (suite de la chaîne) : autorisation de 7 jours ──
  soumissionAutorisation = false;

  /** Renouvellement terminé / expiré, pas encore renouvelé lui-même */
  peutAutoriserNouveauRenouvellement(r: Renouvellement): boolean {
    const s = r.stageNouveau;
    return !!s && ['TERMINE', 'EXPIRE'].includes(s.statusStage) && !s.dejaRenouvele;
  }

  async autoriserNouveauRenouvellement(): Promise<void> {
    const stage = this.selected?.stageNouveau;
    if (!stage || this.soumissionAutorisation) return;
    if (!(await this.confirmService.demander({
      titre: 'Autoriser un nouveau renouvellement',
      message: 'Le candidat pourra demander un nouveau renouvellement pendant 7 jours.',
      detail: 'Il sera notifié. Les limites de 6 mois par service et par année restent appliquées.',
      confirmer: 'Autoriser',
    }))) return;
    this.soumissionAutorisation = true;
    this.http.put<any>(`${this.apiUrl}/stages/${stage.idstage}/autoriser-renouvellement`, {}).subscribe({
      next: (res) => {
        this.soumissionAutorisation = false;
        stage.autorisationRenouvellement = { id: res.data?.id, expiresAt: res.data?.expiresAt };
        this.toastService.succes('Autorisation accordée pour 7 jours. Le candidat a été notifié.');
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.soumissionAutorisation = false;
        this.toastService.erreur(err.error?.message || 'Erreur lors de l\'autorisation.');
        this.cdr.detectChanges();
      },
    });
  }

  async expirerRenouvellement(): Promise<void> {
    if (!this.selected) return;
    if (!(await this.confirmService.demander({ titre: 'Marquer comme expiré', message: 'Le renouvellement et son nouveau stage seront marqués expirés.', confirmer: 'Marquer expiré', danger: true }))) return;
    this.http.put<any>(`${this.apiUrl}/stages/renouvellements/${this.selected.idrenouvellement}/expirer`, {}).subscribe({
      next: () => {
        this.showModal = false;
        this.toastService.succes('Renouvellement marqué expiré.');
        this.charger();
      },
      error: (err) => {
        this.toastService.erreur(err.error?.message || 'Erreur lors de l\'expiration.');
        this.cdr.detectChanges();
      },
    });
  }

  async supprimerRenouvellement(): Promise<void> {
    if (!this.selected) return;
    if (!(await this.confirmService.demander({ titre: 'Supprimer la demande de renouvellement', message: 'Cette action est irréversible.', confirmer: 'Supprimer', danger: true }))) return;
    this.http.delete<any>(`${this.apiUrl}/stages/renouvellements/${this.selected.idrenouvellement}`).subscribe({
      next: () => {
        this.showModal = false;
        this.toastService.succes('Demande de renouvellement supprimée.');
        this.charger();
      },
      error: (err) => {
        this.toastService.erreur(err.error?.message || 'Erreur lors de la suppression.');
        this.cdr.detectChanges();
      },
    });
  }

  ouvrirDecision(type: 'ACCEPTE' | 'REJETE'): void {
    this.decisionType = type;
    this.motifRefus = '';
    this.conventionFile = null;
    this.lettreNonConforme = false;
    this.dateDebutEffective = '';
    this.dureeAccordee = this.selected?.dureeDemandee ?? null;
    this.erreur = '';
    this.showDecisionModal = true;
  }

  fermerDecision(): void {
    this.showDecisionModal = false;
    this.decisionType = null;
    this.motifRefus = '';
    this.lettreNonConforme = false;
    this.conventionFile = null;
    this.dateDebutEffective = '';
    this.dureeAccordee = null;
  }

  /** Durée accordée : entier de 1 à 12 mois (même règle que l'acceptation d'un stage) */
  get dureeValide(): boolean {
    const d = Number(this.dureeAccordee);
    return Number.isInteger(d) && d >= 1 && d <= 12;
  }

  onConventionChange(event: Event): void {
    this.conventionFile = (event.target as HTMLInputElement).files?.[0] ?? null;
  }

  /** Le nouveau stage a déjà une convention (jointe auparavant) : elle sera réutilisée */
  get conventionDejaJointe(): boolean {
    return !!this.selected?.stageNouveau?.documents?.length
      || this.selected?.stageNouveau?.statusStage === 'EN_COURS';
  }

  async confirmerDecision(): Promise<void> {
    if (!this.selected || !this.decisionType) return;
    if (this.decisionType === 'REJETE' && !this.motifRefus.trim()) return;
    if (this.decisionType === 'ACCEPTE' && !this.conventionFile && !this.conventionDejaJointe) return;
    if (this.decisionType === 'ACCEPTE' && !this.dureeValide) return;
    if (!(await this.confirmService.demander({ titre: this.decisionType === 'ACCEPTE' ? 'Accepter le renouvellement' : 'Rejeter le renouvellement', message: this.decisionType === 'ACCEPTE' ? 'Le renouvellement sera accepté avec sa convention et le candidat notifié.' : 'Le renouvellement sera rejeté et le candidat notifié.', confirmer: this.decisionType === 'ACCEPTE' ? 'Accepter' : 'Rejeter', danger: this.decisionType !== 'ACCEPTE' }))) return;
    this.soumission = true;
    this.erreur = '';

    // Acceptation : la convention part dans le même appel (champ conventionStage), comme pour
    // une demande de stage — le renouvellement n'est jamais accepté sans sa convention.
    let body: FormData | Record<string, any>;
    if (this.decisionType === 'ACCEPTE') {
      const fd = new FormData();
      fd.append('statusRenouvellement', 'ACCEPTE');
      fd.append('dureeAccordee', String(this.dureeAccordee));
      if (this.dateDebutEffective) fd.append('dateDebutEffective', this.dateDebutEffective);
      if (this.conventionFile) fd.append('conventionStage', this.conventionFile, this.conventionFile.name);
      body = fd;
    } else {
      body = {
        statusRenouvellement: 'REJETE',
        motifRefus: this.motifRefus.trim(),
        lettreNonConforme: this.lettreNonConforme,
      };
    }

    this.http.put<{ success: boolean; data: any }>(
      `${this.apiUrl}/stages/renouvellements/${this.selected.idrenouvellement}/evaluer`,
      body
    ).subscribe({
      next: () => {
        this.soumission = false;
        this.showDecisionModal = false;
        this.showModal = false;
        this.toastService.succes(this.decisionType === 'ACCEPTE'
          ? 'Renouvellement accepté, convention jointe.'
          : 'Renouvellement rejeté.');
        this.charger();
      },
      error: (err) => {
        // Le modal reste ouvert : l'erreur s'y affiche, rien n'a été accepté
        this.soumission = false;
        this.toastService.erreur(err.error?.message || 'Une erreur est survenue.');
        this.cdr.detectChanges();
      },
    });
  }

  ouvrirConventionModal(): void {
    this.conventionRemplacement = null;
    this.showConventionModal = true;
  }

  fermerConventionModal(): void {
    this.showConventionModal = false;
    this.conventionRemplacement = null;
  }

  onConventionRemplacementChange(event: Event): void {
    this.conventionRemplacement = (event.target as HTMLInputElement).files?.[0] ?? null;
  }

  async confirmerConvention(): Promise<void> {
    if (!this.selected || !this.conventionRemplacement) return;
    const stageId = this.selected.stageNouveau?.idstage;
    if (!stageId) {
      this.toastService.erreur('Impossible de trouver le nouveau stage associé.');
      this.cdr.detectChanges();
      return;
    }
    if (!(await this.confirmService.demander({ titre: 'Joindre la convention', message: 'La convention sera jointe au renouvellement.', confirmer: 'Joindre' }))) return;
    this.soumissionConvention = true;
    // Convention déjà jointe → remplacement (même route que pour une demande de stage) ;
    // sinon → ajout d'un document CONVENTION sur le nouveau stage.
    const remplacement = !!this.selected.stageNouveau?.documents?.length;
    const fd = new FormData();
    let requete$;
    if (remplacement) {
      fd.append('conventionStage', this.conventionRemplacement, this.conventionRemplacement.name);
      requete$ = this.http.put(`${this.apiUrl}/stages/${stageId}/convention`, fd);
    } else {
      fd.append('stage_idstage', String(stageId));
      fd.append('typeDocument', 'CONVENTION');
      // Date d'émission requise par l'API (createDocumentStageSchema)
      fd.append('dateEmission', new Date().toISOString().slice(0, 10));
      fd.append('document', this.conventionRemplacement, this.conventionRemplacement.name);
      requete$ = this.http.post(`${this.apiUrl}/stages/documents`, fd);
    }
    requete$.subscribe({
      next: () => {
        this.soumissionConvention = false;
        this.showConventionModal = false;
        this.toastService.succes(remplacement ? 'Convention remplacée avec succès.' : 'Convention jointe avec succès.');
        this.charger();
      },
      error: (err) => {
        this.soumissionConvention = false;
        this.toastService.erreur(err.error?.message || 'Erreur lors de l\'upload de la convention.');
        this.cdr.detectChanges();
      },
    });
  }

  accederLettre(mode: 'voir' | 'telecharger'): void {
    if (!this.selected) return;
    const filename = this.selected.lettreMotivationRenouvellement_filename || `lettre_${this.selected.idrenouvellement}.pdf`;
    this.http.get(`${this.apiUrl}/stages/renouvellements/${this.selected.idrenouvellement}/lettre`, { responseType: 'blob' }).subscribe({
      next: (blob) => this.ouvrirOuTelechargerBlob(blob, filename, mode),
      error: () => { this.toastService.erreur('Lettre de renouvellement introuvable sur le serveur (fichier absent).'); this.cdr.detectChanges(); },
    });
  }

  accederConvention(mode: 'voir' | 'telecharger'): void {
    if (!this.selected) return;
    this.accederConventionRow(this.selected, mode);
  }

  accederConventionRow(r: Renouvellement, mode: 'voir' | 'telecharger', event?: Event): void {
    event?.stopPropagation();
    const filename = r.stageNouveau?.documents?.[0]?.document_filename || `convention_renouvellement_${r.idrenouvellement}.pdf`;
    this.http.get(`${this.apiUrl}/stages/renouvellements/${r.idrenouvellement}/convention`, { responseType: 'blob' }).subscribe({
      next: (blob) => this.ouvrirOuTelechargerBlob(blob, filename, mode),
      error: () => { this.toastService.erreur('Impossible de charger la convention.'); this.cdr.detectChanges(); },
    });
  }

  /** Convention de la demande de stage à laquelle le renouvellement est rattaché */
  accederConventionDemande(mode: 'voir' | 'telecharger'): void {
    if (!this.selected) return;
    const filename = this.selected.stageActuel?.documents?.[0]?.document_filename || `convention_stage_${this.selected.stageActuel?.idstage}.pdf`;
    this.http.get(`${this.apiUrl}/stages/renouvellements/${this.selected.idrenouvellement}/convention-demande`, { responseType: 'blob' }).subscribe({
      next: (blob) => this.ouvrirOuTelechargerBlob(blob, filename, mode),
      error: () => { this.toastService.erreur('Impossible de charger la convention de la demande de stage.'); this.cdr.detectChanges(); },
    });
  }

  /** Début prévu du renouvellement : lendemain de la fin du stage actuel (même règle que le backend) */
  getDebutPrevu(r: Renouvellement): string | undefined {
    const fin = r.stageActuel?.dateFinEffective;
    if (!fin) return undefined;
    const d = new Date(fin);
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  }

  /** Ouvre un fichier sélectionné (avant envoi) pour vérification */
  voirFichierLocal(file: File): void {
    const url = URL.createObjectURL(file);
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  /** Statuts où une décision (accepter / refuser) est encore possible — comme pour les stages */
  /** Convention joignable après acceptation : accepté, en cours ou déjà terminé (régularisation) */
  peutJoindreConvention(r: Renouvellement): boolean {
    return ['ACCEPTE', 'EN_COURS', 'EXPIRE', 'TERMINE', 'RAPPORT_SOUMIS'].includes(r.statusRenouvellement);
  }

  /** L'administration peut refuser à tout moment, y compris un renouvellement accepté ou en cours */
  peutRefuser(r: Renouvellement): boolean {
    return this.estAvantDecision(r) || ['ACCEPTE', 'EN_COURS', 'SUSPENDU'].includes(r.statusRenouvellement);
  }

  estAvantDecision(r: Renouvellement): boolean {
    return ['EN_ATTENTE', 'EN_COURS_DE_TRAITEMENT', 'PROGRAMMATION_EN_COURS'].includes(r.statusRenouvellement);
  }

  estSupprimable(r: Renouvellement): boolean {
    return ['EN_ATTENTE', 'EN_COURS_DE_TRAITEMENT', 'PROGRAMMATION_EN_COURS', 'REJETE'].includes(r.statusRenouvellement);
  }

  private ouvrirOuTelechargerBlob(blob: Blob, filename: string, mode: 'voir' | 'telecharger'): void {
    const url = URL.createObjectURL(blob);
    if (mode === 'voir') {
      window.open(url, '_blank');
    } else {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async imprimerDocuments(): Promise<void> {
    if (!this.selected || this.printingAllDocs) return;
    const c = this.selected.stageActuel?.candidat;
    const candidatNom = c ? `${c.prenom || ''} ${c.nom || ''}`.trim() : 'Candidat';
    const id = this.selected.idrenouvellement;
    const items: { label: string; url: string }[] = [];
    this.printingAllDocs = true;
    this.cdr.detectChanges();
    try {
      if (this.selected.lettreMotivationRenouvellement_filename) {
        const blob = await firstValueFrom(
          this.http.get(`${this.apiUrl}/stages/renouvellements/${id}/lettre`, { responseType: 'blob' })
        ).catch(() => null);
        if (blob) items.push({ label: 'Lettre de renouvellement', url: window.URL.createObjectURL(new Blob([blob], { type: 'application/pdf' })) });
      }
      if (this.selected.stageActuel?.documents?.length) {
        const blob = await firstValueFrom(
          this.http.get(`${this.apiUrl}/stages/renouvellements/${id}/convention-demande`, { responseType: 'blob' })
        ).catch(() => null);
        if (blob) items.push({ label: 'Convention de la demande de stage', url: window.URL.createObjectURL(new Blob([blob], { type: 'application/pdf' })) });
      }
    } finally {
      this.printingAllDocs = false;
      this.cdr.detectChanges();
    }
    if (items.length === 0) return;
    const printWindow = window.open('', '_blank', 'width=960,height=700');
    if (!printWindow) { items.forEach(it => window.URL.revokeObjectURL(it.url)); return; }
    const embedsHtml = items.map((it, idx) =>
      `<div class="doc-page"><div class="doc-label">${idx + 1} / ${items.length} — ${it.label}</div><embed src="${it.url}" type="application/pdf" width="100%" height="100%"/></div>`
    ).join('');
    printWindow.document.write(`<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8">
<title>Impression renouvellement — ${candidatNom}</title>
<style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:Arial,sans-serif;background:#f3f4f6}
.notice{display:flex;align-items:flex-start;gap:10px;background:#fffbeb;border:1px solid #f59e0b;border-radius:8px;padding:12px 16px;margin:16px;font-size:13px;color:#92400e;line-height:1.5}.notice strong{color:#78350f}
.doc-page{background:white;margin:16px;border-radius:8px;box-shadow:0 1px 6px rgba(0,0,0,.12);overflow:hidden;height:calc(100vh - 48px)}
.doc-label{padding:9px 16px;background:#1e293b;color:white;font-size:12px;font-weight:600;letter-spacing:.3px}
embed{display:block;height:calc(100% - 36px);width:100%}
@media print{@page{size:A4 portrait;margin:8mm}body{background:white}.notice{display:none}
.doc-page{margin:0;box-shadow:none;border-radius:0;height:100vh;page-break-after:always;break-after:page}.doc-label{display:none}embed{height:100vh}}</style></head>
<body><div class="notice"><svg width="18" height="18" fill="none" stroke="#d97706" stroke-width="2" viewBox="0 0 24 24" style="flex-shrink:0;margin-top:1px"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/></svg>
<span><strong>Important :</strong> Sélectionnez <strong>Recto simple</strong> dans la boîte d'impression.</span></div>
${embedsHtml}<script>let n=0;document.querySelectorAll('embed').forEach(e=>e.addEventListener('load',()=>{if(++n>=${items.length})setTimeout(()=>window.print(),500)}));setTimeout(()=>window.print(),4000);<\/script></body></html>`);
    printWindow.document.close();
  }

  async telechargerZip(): Promise<void> {
    if (!this.selected || this.downloadingAllDocs) return;
    const c = this.selected.stageActuel?.candidat;
    const candidatNom = c ? `${c.prenom || ''}_${c.nom || ''}`.replace(/\s+/g, '_') : 'Candidat';
    const id = this.selected.idrenouvellement;
    this.downloadingAllDocs = true;
    this.cdr.detectChanges();
    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      if (this.selected.lettreMotivationRenouvellement_filename) {
        const blob = await firstValueFrom(
          this.http.get(`${this.apiUrl}/stages/renouvellements/${id}/lettre`, { responseType: 'blob' })
        ).catch(() => null);
        if (blob) zip.file(this.selected.lettreMotivationRenouvellement_filename, blob as Blob);
      }
      if (this.selected.stageActuel?.documents?.length) {
        const blob = await firstValueFrom(
          this.http.get(`${this.apiUrl}/stages/renouvellements/${id}/convention-demande`, { responseType: 'blob' })
        ).catch(() => null);
        const fname = this.selected.stageActuel.documents[0]?.document_filename || `convention_stage_${this.selected.stageActuel.idstage}.pdf`;
        if (blob) zip.file(fname, blob as Blob);
      }
      const content: Blob = await zip.generateAsync({ type: 'blob' });
      const url = window.URL.createObjectURL(content);
      const a = document.createElement('a');
      a.href = url; a.download = `Renouvellement_${candidatNom}.zip`; a.click();
      window.URL.revokeObjectURL(url);
    } catch {
      this.toastService.erreur('Erreur lors de la génération du ZIP.');
    } finally {
      this.downloadingAllDocs = false;
      this.cdr.detectChanges();
    }
  }

  getInitiales(r: Renouvellement): string {
    const c = r.stageActuel?.candidat;
    if (!c) return '?';
    return ((c.prenom?.[0] || '') + (c.nom?.[0] || '')).toUpperCase();
  }

  getStatutBadge(statut: string): string {
    switch (statut) {
      case 'EN_ATTENTE':             return 'bg-amber-100 text-amber-700';
      case 'EN_COURS_DE_TRAITEMENT': return 'bg-orange-100 text-orange-700';
      case 'PROGRAMMATION_EN_COURS': return 'bg-blue-100 text-blue-700';
      case 'ACCEPTE':                return 'bg-green-100 text-green-700';
      case 'REJETE':                 return 'bg-red-100 text-red-700';
      case 'EN_COURS':               return 'bg-indigo-100 text-indigo-700';
      case 'EXPIRE':                 return 'bg-orange-100 text-orange-700';
      case 'TERMINE':                return 'bg-gray-200 text-gray-600';
      case 'RAPPORT_SOUMIS':         return 'bg-purple-100 text-purple-700';
      default:                       return 'bg-gray-100 text-gray-500';
    }
  }

  getStatutLabel(statut: string): string {
    switch (statut) {
      case 'EN_ATTENTE':             return 'En attente';
      case 'EN_COURS_DE_TRAITEMENT': return 'En traitement';
      case 'PROGRAMMATION_EN_COURS': return 'En cours de programmation';
      case 'ACCEPTE':                return 'Accepté';
      case 'REJETE':                 return 'Rejeté';
      case 'EN_COURS':               return 'En cours';
      case 'EXPIRE':                 return 'Expiré';
      case 'TERMINE':                return 'Terminé';
      case 'RAPPORT_SOUMIS':         return 'Rapport soumis';
      default:                       return statut;
    }
  }

  exporterCSV(): void {
    const rows = this.renouvellementsFiltres;
    if (!rows.length) return;
    const header = ['ID', 'Candidat', 'Email', 'Domaine', 'Durée (mois)', 'Date demande', 'Statut', 'Convention'];
    const lines = rows.map(r => [
      r.idrenouvellement,
      `${r.stageActuel?.candidat?.prenom || ''} ${r.stageActuel?.candidat?.nom || ''}`.trim(),
      r.stageActuel?.candidat?.email || '',
      r.stageActuel?.domaineStage || '',
      r.dureeDemandee,
      r.dateRenouvellement ? new Date(r.dateRenouvellement).toLocaleDateString('fr-FR') : '',
      this.getStatutLabel(r.statusRenouvellement),
      r.stageNouveau?.documents?.length ? 'Jointe' : 'Manquante',
    ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
    const csv = '﻿' + [header.join(','), ...lines].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `renouvellements_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  formatDate(d?: string): string {
    if (!d) return '—';
    return new Date(d).toLocaleDateString('fr-FR');
  }
}
