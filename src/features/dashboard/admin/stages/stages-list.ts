// src/features/dashboard/admin/stages/stages-list.ts
import { Component, OnInit, OnDestroy, ChangeDetectorRef, NgZone, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { firstValueFrom } from 'rxjs';
import { saveAs } from 'file-saver';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { AdminStageService, Stage, StageDetails, StageStats, StageFilters, RapportStage, AutorisationRenouvellement } from '../../../../core/services/admin-stage.service';
import { AuthService } from '../../../../core/services/auth.service';
import { SearchService } from '../../../../core/services/search.service';
import { environment } from '../../../../environments/environment';
import { StatCard } from '../../../../shared/components/stat-card/stat-card';
import { ConfirmService } from '../../../../core/services/confirm.service';
import { StageDocModal } from './components/stage-doc-modal/stage-doc-modal';
import { StageDemandesModal } from './components/stage-demandes-modal/stage-demandes-modal';
import { ToastService } from '../../../../core/services/toast.service';

import { RapportProgrammation } from '../../../../shared/components/rapport-programmation/rapport-programmation';
@Component({
  selector: 'app-stages-list',
  standalone: true,
  imports: [CommonModule, RouterModule, FormsModule, StatCard, StageDocModal, StageDemandesModal, RapportProgrammation],
  templateUrl: './stages-list.html'
})
export class StagesList implements OnInit, OnDestroy {
  private readonly toastService = inject(ToastService);
  // Donnees
  stages: Stage[] = [];
  stats: StageStats | null = null;
  selectedStage: StageDetails | null = null;

  // Pagination
  currentPage = 1;
  pageSize = 10;
  totalItems = 0;
  totalPages = 0;

  // Filtres et recherche
  searchTerm = '';
  filtreStatut = '';
  filtreType = '';
  filtreDirection: number | null = null;
  filtreMoisPropose = '';

  // Etat
  loading = false;
  submitting = false;
  error = '';

  // Confirmation commune à l'application (ConfirmService) — le message peut contenir <strong>
  private readonly confirmService = inject(ConfirmService);

  openConfirmModal(cfg: { title: string; message: string; confirmText: string; onConfirm: () => void; danger?: boolean }): void {
    this.confirmService.demander({
      titre: cfg.title,
      message: cfg.message.replace(/<[^>]+>/g, ''),
      confirmer: cfg.confirmText,
      danger: cfg.danger,
    }).then(ok => { if (ok) cfg.onConfirm(); });
  }

  // Modal
  showModal = false;
  modalMode: 'view' | 'accept' | 'reject' | 'rapport' | 'attestation' | 'exiger-document' | 'approuver' = 'view';

  // Statuts sur lesquels un document ne peut plus être exigé (déjà rejeté avec son propre
  // flux, ou statut terminal). Doit rester synchronisé avec STATUTS_NON_EXIGIBLES côté backend.
  readonly STATUTS_NON_EXIGIBLES = ['REJETE', 'ANNULE', 'TERMINE', 'EXPIRE'];

  // Statuts regroupés sous le filtre rapide "Demandes en cours" : stages déjà démarrés
  // (convention signée), donc réellement "en cours" — pas les demandes pas encore traitées.
  readonly STATUTS_EN_COURS = 'ACCEPTE,EN_COURS';

  peutExigerDocument(stage: Stage): boolean {
    return !this.STATUTS_NON_EXIGIBLES.includes(stage.statusStage);
  }

  get filtreEnCoursActif(): boolean {
    return this.filtreStatut === this.STATUTS_EN_COURS;
  }

  // ── Archives (demandes de stage rejetées) ────────────────────────────────
  // Une demande REJETEE sort automatiquement de la liste principale, pour ne
  // pas la mélanger avec les demandes encore actives. Reste consultable ici.
  voirArchives = false;

  // Rapports
  rapports: RapportStage[] = [];
  selectedRapport: RapportStage | null = null;
  showRapportsModal = false;
  loadingRapports = false;
  filtreStatutRapport = '';

  // Formulaire d'acceptation/rejet
  acceptForm = {
    dateDebutEffective: '',
    dureeAccordee: null as number | null,
    conventionFile: null as File | null
  };
  rejectForm = {
    motifRefus: ''
  };

  // Documents non conformes (rejet)
  documentsRejetesSelection: string[] = [];
  readonly DOCUMENTS_STAGE: { key: string; label: string }[] = [
    { key: 'cv', label: 'CV daté et signé' },
    { key: 'cnib', label: 'CNIB' },
    { key: 'casierJudiciaire', label: 'Casier judiciaire' },
    { key: 'lettreMotivation', label: 'Demande de stage signée' },
    { key: 'lettreRecommandation', label: 'Lettre de recommandation' },
    { key: 'dernierDiplome', label: 'Dernier diplôme légalisé' },
  ];

  readonly DOCUMENTS_RENOUVELLEMENT: { key: string; label: string }[] = [
    { key: 'lettreMotivationRenouvellement', label: 'Lettre de renouvellement' },
  ];

  /** Pour un renouvellement, seuls les docs du renouvellement sont concernés. */
  get documentsDisponiblesRejet(): { key: string; label: string }[] {
    if (!this.selectedStage) return this.DOCUMENTS_STAGE;
    if (this.selectedStage.estRenouvellement) return this.DOCUMENTS_RENOUVELLEMENT;
    if (this.selectedStage.typeStage === 'PERFECTIONNEMENT') {
      return this.DOCUMENTS_STAGE.filter(d => d.key !== 'lettreRecommandation');
    }
    return this.DOCUMENTS_STAGE;
  }

  toggleDocumentRejete(key: string): void {
    const idx = this.documentsRejetesSelection.indexOf(key);
    if (idx > -1) this.documentsRejetesSelection.splice(idx, 1);
    else this.documentsRejetesSelection.push(key);
  }

  // Formulaire d'evaluation du rapport
  evaluateRapportForm = {
    statusRapport: '' as 'EN_EVALUATION' | 'VALIDE' | 'REFUSE' | '',
    motifRefus: ''
  };

  // Formulaire d'attestation
  attestationForm = {
    numeroAttestation: '',
    dateEmission: '',
    attestationFile: null as File | null
  };

  // Joindre un document (convention / attestation) sur un stage déjà accepté
  showDocModal = false;
  docStageId: number | null = null;

  // Remplacer la convention existante
  showReplaceConventionModal = false;
  replaceConventionFile: File | null = null;
  replaceConventionError = '';
  replacingConvention = false;

  // Permissions
  canApprouver = false;
  canValider = false;
  isAdmin = false;

  // Autorisation de renouvellement (stage TERMINE / EXPIRE)
  soumissionAutorisation = false;
  errorAutorisation = '';

  // Demandes de modification
  demandesModification: any[] = [];
  showDemandesModal = false;
  selectedDemande: any = null;

  // Affectation direction / service (admin)
  directions: { iddirection: number; nom: string; accronyme: string; services?: { idservice: number; accronyme: string; description: string }[] }[] = [];
  affectationForm = { direction_iddirection: null as number | null, service_idservice: null as number | null };
  savingAffectation = false;

  get servicesForAffectation(): { idservice: number; accronyme: string; description: string }[] {
    if (!this.affectationForm.direction_iddirection) return [];
    const dir = this.directions.find(d => d.iddirection === +this.affectationForm.direction_iddirection!);
    return dir?.services ?? [];
  }

  private searchSub?: Subscription;

  constructor(
    private adminStageService: AdminStageService,
    private authService: AuthService,
    private http: HttpClient,
    private cdr: ChangeDetectorRef,
    private ngZone: NgZone,
    private searchService: SearchService,
    private route: ActivatedRoute,
  ) {}

  ngOnInit(): void {
    this.canApprouver = this.authService.hasPermission('STAGE', 'APPROUVER');
    this.canValider = this.authService.hasPermission('STAGE', 'VALIDER') || this.authService.hasRole('ADMIN');
    this.isAdmin = this.authService.hasRole('ADMIN');
    if (this.isAdmin) this.loadDemandesModification();
    // Filtre de statut transmis par le tableau de bord (?statut=...)
    this.filtreStatut = this.route.snapshot.queryParamMap.get('statut') ?? '';
    this.loadStats();
    this.loadStages();
    this.loadDirections();
    this.searchSub = this.searchService.term$.pipe(
      debounceTime(300),
      distinctUntilChanged(),
    ).subscribe(term => {
      this.searchTerm = term;
      this.currentPage = 1;
      this.loadStages();
    });

    // Ouvrir directement le détail si ?open=ID dans l'URL (depuis notification)
    const openId = this.route.snapshot.queryParamMap.get('open');
    if (openId) {
      this.adminStageService.getStageById(+openId).subscribe({
        next: (res) => {
          if (res.success) {
            this.selectedStage = res.data;
            this.modalMode = 'view';
            this.showModal = true;
            this.cdr.detectChanges();
          }
        },
      });
    }
  }

  ngOnDestroy(): void {
    this.searchSub?.unsubscribe();
  }

  // ==================== TOAST NOTIFICATIONS ====================
  showToast(type: 'success' | 'error' | 'warning' | 'info', title: string, message: string): void {
    this.toastService.afficher(type, title, message);
  }

  // ==================== DATA LOADING ====================
  loadDirections(): void {
    this.http.get<any>(`${environment.apiUrl}/stages/directions`).subscribe({
      next: (res) => {
        if (res.success) {
          this.directions = res.data;
          this.cdr.detectChanges();
        }
      },
      error: (err) => console.error('Erreur chargement directions:', err)
    });
  }

  /** Pré-remplir le formulaire d'affectation avec les valeurs existantes du stage */
  initAffectationForm(): void {
    if (!this.selectedStage) return;
    const dirId = (this.selectedStage as any).direction_iddirection ?? null;
    const svcId = (this.selectedStage as any).service_idservice ?? null;
    this.affectationForm = {
      direction_iddirection: dirId ? +dirId : null,
      service_idservice: svcId ? +svcId : null,
    };
    this.cdr.detectChanges();
  }

  /** Retourne un libellé lisible pour l'affectation actuelle */
  getAffectationLabel(dirId: any, svcId: any): string {
    const dir = this.directions.find(d => d.iddirection === +dirId);
    if (!dir) return '—';
    if (!svcId) return `${dir.accronyme} — ${dir.nom}`;
    const svc = dir.services?.find(s => s.idservice === +svcId);
    return svc ? `${dir.accronyme} › ${svc.accronyme}` : `${dir.accronyme} — ${dir.nom}`;
  }

  /** Enregistrer l'affectation direction + service */
  async sauvegarderAffectation(): Promise<void> {
    if (!this.selectedStage) return;
    if (!(await this.confirmService.demander({ titre: 'Changer l\'affectation', message: 'Le stage sera affecté à la direction et au service choisis.', confirmer: 'Affecter' }))) return;
    this.savingAffectation = true;
    this.adminStageService.updateStage(this.selectedStage.idstage, {
      direction_iddirection: this.affectationForm.direction_iddirection,
      service_idservice: this.affectationForm.service_idservice,
    }).subscribe({
      next: (res) => {
        if (res.success) {
          // Mettre à jour les valeurs localement
          (this.selectedStage as any).direction_iddirection = this.affectationForm.direction_iddirection;
          (this.selectedStage as any).service_idservice     = this.affectationForm.service_idservice;
          // Trouver le nom de la direction pour l'afficher
          const dir = this.directions.find(d => d.iddirection === this.affectationForm.direction_iddirection);
          if (dir) (this.selectedStage as any).direction = dir;
          this.showToast('success', 'Affectation enregistrée', 'La direction et le service ont été mis à jour.');
          this.loadStages(); // Rafraîchir la liste
        }
        this.savingAffectation = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.showToast('error', 'Erreur', err.error?.message ?? 'Impossible de mettre à jour l\'affectation.');
        this.savingAffectation = false;
        this.cdr.detectChanges();
      }
    });
  }

  loadStats(): void {
    this.adminStageService.getStats().subscribe({
      next: (response) => {
        this.ngZone.run(() => {
          if (response.success) {
            this.stats = response.data;
          }
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        console.error('Erreur chargement stats:', err);
        this.cdr.detectChanges();
      }
    });
  }

  loadStages(): void {
    this.loading = true;
    this.error = '';

    const filters: StageFilters = {
      page: this.currentPage,
      limit: this.pageSize
    };

    if (this.searchTerm) {
      filters.search = this.searchTerm;
    }

    if (this.filtreStatut) {
      filters.statusStage = this.filtreStatut;
    } else if (this.voirArchives) {
      filters.statusStage = 'REJETE';
    } else {
      filters.excludeStatus = 'REJETE';
    }

    if (this.filtreType) {
      filters.typeStage = this.filtreType;
    }

    if (this.filtreDirection) {
      filters.directionId = this.filtreDirection;
    }

    if (this.filtreMoisPropose) {
      filters.moisPropose = this.filtreMoisPropose;
    }

    this.adminStageService.getStages(filters).subscribe({
      next: (response) => {
        this.ngZone.run(() => {
          if (response.success) {
            this.stages = response.data.items;
            this.totalItems = response.data.total;
            this.totalPages = response.data.totalPages;
          }
          this.loading = false;
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.error = 'Erreur lors du chargement des stages';
          this.loading = false;
          console.error('Erreur:', err);
          this.cdr.detectChanges();
        });
      }
    });
  }

  // ==================== SEARCH & FILTER ====================
  onFilterChange(): void {
    this.currentPage = 1;
    this.loadStages();
  }

  // ── Onglets de vue (remplacent les boutons « Demandes en cours » / « Archives ») ──
  readonly vues: { key: 'toutes' | 'en-cours' | 'archives'; label: string }[] = [
    { key: 'toutes',   label: 'Toutes' },
    { key: 'en-cours', label: 'En cours' },
    { key: 'archives', label: 'Archives' },
  ];

  get vueActive(): 'toutes' | 'en-cours' | 'archives' {
    if (this.voirArchives) return 'archives';
    if (this.filtreEnCoursActif) return 'en-cours';
    return 'toutes';
  }

  changerVue(vue: 'toutes' | 'en-cours' | 'archives'): void {
    this.voirArchives = vue === 'archives';
    this.filtreStatut = vue === 'en-cours' ? this.STATUTS_EN_COURS : '';
    this.onFilterChange();
  }

  // ── Menu Exporter (Excel, PDF, Rapports) ─────────────────────────────────
  showRapportProgrammation = false;
  showExportMenu = false;

  // ── Panneau de filtres (icône entonnoir) ──────────────────────────────────
  showFiltres = false;

  /** Nombre de filtres du panneau actifs (badge sur l'icône). Le raccourci
   *  « Demandes en cours » a son propre bouton et n'est pas compté ici. */
  get nbFiltresActifs(): number {
    const statut = this.filtreStatut && !this.filtreEnCoursActif ? 1 : 0;
    return statut + [this.filtreType, this.filtreDirection, this.filtreMoisPropose].filter(Boolean).length;
  }

  /** Réinitialise les filtres du panneau sans changer d'onglet
   *  (la recherche reste pilotée par la barre globale du haut) */
  effacerFiltres(): void {
    if (!this.filtreEnCoursActif) this.filtreStatut = '';
    this.filtreType = '';
    this.filtreDirection = null;
    this.filtreMoisPropose = '';
    this.onFilterChange();
  }

  getDirectionNom(id: number | null): string {
    return this.directions.find(d => d.iddirection === id)?.nom || '';
  }

  // ==================== PAGINATION ====================
  goToPage(page: number): void {
    if (page >= 1 && page <= this.totalPages) {
      this.currentPage = page;
      this.loadStages();
    }
  }

  get visiblePages(): number[] {
    const pages: number[] = [];
    const start = Math.max(1, this.currentPage - 2);
    const end = Math.min(this.totalPages, this.currentPage + 2);

    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    return pages;
  }

  // ==================== MODAL MANAGEMENT ====================
  openViewModal(stage: Stage): void {
    this.modalMode = 'view';
    this.loading = true;
    this.showModal = true;

    this.adminStageService.getStageById(stage.idstage).subscribe({
      next: (response) => {
        this.ngZone.run(() => {
          if (response.success) {
            this.selectedStage = response.data;
            this.initAffectationForm();
          }
          this.loading = false;
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.showToast('error', 'Erreur', 'Impossible de charger les details du stage');
          this.loading = false;
          this.showModal = false;
          this.cdr.detectChanges();
        });
      }
    });
  }

  openAcceptModal(stage: Stage): void {
    this.modalMode = 'accept';
    this.selectedStage = stage as StageDetails;
    // Pre-remplir avec la date proposee par l'agent lors de l'approbation si elle existe,
    // sinon avec la date souhaitee par le candidat, et la duree demandee.
    const datePreremplie = stage.dateDebutProposee || stage.dateDebutSouhaitee;
    this.acceptForm.dateDebutEffective = datePreremplie ? datePreremplie.split('T')[0] : '';
    this.acceptForm.dureeAccordee = stage.dureeStageSouhaitee || stage.dureeStage || null;
    this.showModal = true;
  }

  openRejectModal(stage: Stage): void {
    this.modalMode = 'reject';
    this.selectedStage = stage as StageDetails;
    // Si le stage est déjà rejeté, on pré-remplit pour permettre une mise à jour
    this.rejectForm.motifRefus = stage.statusStage === 'REJETE' ? (stage.motifRefus || '') : '';
    this.documentsRejetesSelection = stage.statusStage === 'REJETE'
      ? this.parseDocumentsRejetes(stage.documentsRejetes)
      : [];
    this.showModal = true;
  }

  // ==================== CORRECTION DATE DE DÉBUT / DURÉE ====================
  // Permet de corriger une erreur de manipulation sur la date de début effective
  // et/ou la durée accordée. La date de fin est recalculée automatiquement.
  editingDateDebut = false;
  nouvelleDateDebut = '';
  nouvelleDureeStage: number | null = null;
  savingDateDebut = false;

  ouvrirEditionDateDebut(): void {
    if (!this.selectedStage) return;
    this.nouvelleDateDebut = this.selectedStage.dateDebutEffective
      ? this.selectedStage.dateDebutEffective.substring(0, 10)
      : '';
    this.nouvelleDureeStage = this.selectedStage.dureeStage || null;
    this.editingDateDebut = true;
  }

  annulerEditionDateDebut(): void {
    this.editingDateDebut = false;
    this.nouvelleDateDebut = '';
    this.nouvelleDureeStage = null;
  }

  async enregistrerDateDebut(): Promise<void> {
    if (!this.selectedStage || !this.nouvelleDateDebut || !this.nouvelleDureeStage) return;

    if (!(await this.confirmService.demander({ titre: 'Modifier la date de début', message: 'La date de début du stage sera mise à jour.', confirmer: 'Enregistrer' }))) return;
    this.savingDateDebut = true;
    this.adminStageService.updateStage(this.selectedStage.idstage, {
      dateDebutEffective: this.nouvelleDateDebut,
      dureeStage: this.nouvelleDureeStage,
    }).subscribe({
      next: (response) => {
        this.ngZone.run(() => {
          if (response.success && this.selectedStage) {
            const statutAvant = this.selectedStage.statusStage;
            this.selectedStage.dateDebutEffective = response.data.dateDebutEffective;
            this.selectedStage.dateFinEffective = response.data.dateFinEffective;
            this.selectedStage.dureeStage = response.data.dureeStage;
            this.selectedStage.statusStage = response.data.statusStage;
            this.editingDateDebut = false;
            this.loadStages();
            const statutChange = statutAvant !== response.data.statusStage;
            this.showToast('success', 'Date/durée corrigées',
              statutChange
                ? `Les informations ont été mises à jour. Statut passé automatiquement à "${response.data.statusStage}".`
                : 'La date de début et la durée ont été mises à jour.');
          }
          this.savingDateDebut = false;
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.showToast('error', 'Erreur', err.error?.message || 'Erreur lors de la correction de la date');
          this.savingDateDebut = false;
          this.cdr.detectChanges();
        });
      }
    });
  }

  // ==================== VOIR LA CONVENTION ====================
  voirConvention(): void {
    if (!this.selectedStage) return;
    this.adminStageService.downloadConvention(this.selectedStage.idstage).subscribe({
      next: (blob) => {
        const pdfBlob = new Blob([blob], { type: 'application/pdf' });
        const url = window.URL.createObjectURL(pdfBlob);
        const nouvelOnglet = window.open(url, '_blank');
        if (nouvelOnglet) {
          setTimeout(() => window.URL.revokeObjectURL(url), 10000);
        } else {
          this.showToast('error', 'Erreur', 'Impossible d\'ouvrir un nouvel onglet. Vérifiez vos paramètres de popup.');
          window.URL.revokeObjectURL(url);
        }
      },
      error: () => {
        this.ngZone.run(() => {
          this.showToast('error', 'Erreur', 'Impossible de charger la convention');
          this.cdr.detectChanges();
        });
      }
    });
  }

  openExigerDocumentModal(stage: Stage): void {
    this.modalMode = 'exiger-document';
    this.selectedStage = stage as StageDetails;
    // Pré-cocher les documents déjà exigés (pas encore remplacés), pour visualiser l'état actuel
    this.documentsRejetesSelection = this.parseDocumentsRejetes(stage.documentsRejetes);
    this.showModal = true;
  }

  async exigerDocumentsSubmit(): Promise<void> {
    if (!this.selectedStage) return;
    if (this.documentsRejetesSelection.length === 0) {
      this.showToast('error', 'Erreur', 'Veuillez sélectionner au moins un document');
      return;
    }

    if (!(await this.confirmService.demander({ titre: 'Demander des documents', message: 'Le candidat sera notifié et devra fournir les documents demandés.', confirmer: 'Envoyer la demande' }))) return;
    this.submitting = true;
    const stageName = `${this.selectedStage.candidat.prenom} ${this.selectedStage.candidat.nom}`;

    this.adminStageService.exigerDocuments(this.selectedStage.idstage, this.documentsRejetesSelection).subscribe({
      next: (response) => {
        this.ngZone.run(() => {
          if (response.success) {
            this.closeModal();
            this.loadStages();
            this.showToast('success', 'Document exigé', `${stageName} a été notifié(e) du remplacement à effectuer.`);
          }
          this.submitting = false;
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.showToast('error', 'Erreur', err.error?.message || 'Erreur lors de la demande de remplacement');
          this.submitting = false;
          this.cdr.detectChanges();
        });
      }
    });
  }

  parseDocumentsRejetes(raw: string | null | undefined): string[] {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  // ==================== DOCUMENTS DE STAGE (convention / attestation) ====================

  hasDoc(type: 'CONVENTION' | 'ATTESTATION'): boolean {
    return ((this.selectedStage as any)?.documents || []).some((d: any) => d.typeDocument === type);
  }

  get numeroConvention(): string | null {
    return ((this.selectedStage as any)?.documents || []).find((d: any) => d.typeDocument === 'CONVENTION')?.numeroConvention || null;
  }

  ouvrirDocModal(stage: Stage): void {
    this.docStageId = stage.idstage;
    this.showDocModal = true;
    this.cdr.detectChanges();
  }

  fermerDocModal(): void {
    this.showDocModal = false;
    this.docStageId = null;
    this.cdr.detectChanges();
  }

  ouvrirRemplaceConvention(): void {
    this.replaceConventionFile = null;
    this.replaceConventionError = '';
    this.showReplaceConventionModal = true;
    this.cdr.detectChanges();
  }

  fermerRemplaceConvention(): void {
    this.showReplaceConventionModal = false;
    this.replaceConventionFile = null;
    this.replaceConventionError = '';
    this.cdr.detectChanges();
  }

  onReplaceConventionFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files?.length) return;
    const file = input.files[0];
    if (file.type !== 'application/pdf') {
      this.replaceConventionError = 'Seuls les fichiers PDF sont acceptés';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      this.replaceConventionError = 'Le fichier ne doit pas dépasser 5 Mo';
      return;
    }
    this.replaceConventionFile = file;
    this.replaceConventionError = '';
  }

  async confirmerRemplaceConvention(): Promise<void> {
    if (!this.selectedStage || !this.replaceConventionFile || this.replacingConvention) return;
    if (!(await this.confirmService.demander({ titre: 'Remplacer la convention', message: 'La convention actuelle sera remplacée par le nouveau fichier.', confirmer: 'Remplacer', danger: true }))) return;
    this.replacingConvention = true;
    this.replaceConventionError = '';
    this.adminStageService.remplacerConvention(this.selectedStage.idstage, this.replaceConventionFile).subscribe({
      next: () => {
        this.ngZone.run(() => {
          this.replacingConvention = false;
          this.fermerRemplaceConvention();
          // Recharger les documents du stage sélectionné
          if (this.selectedStage) {
            this.adminStageService.getStageById(this.selectedStage.idstage).subscribe({
              next: (res) => { if (res.data) { (this.selectedStage as any).documents = res.data.documents || []; this.cdr.detectChanges(); } },
              error: () => {}
            });
          }
          this.showToast('success', 'Convention remplacée', 'La nouvelle convention a été enregistrée.');
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.replaceConventionError = err.error?.message || 'Erreur lors du remplacement';
          this.replacingConvention = false;
          this.cdr.detectChanges();
        });
      }
    });
  }

  onDocumentCreated(stageId: number): void {
    this.showToast('success', 'Document créé', 'Le document a été joint avec succès.');
    this.showDocModal = false;
    this.docStageId = null;
    this.loadStages();
    if (this.selectedStage?.idstage === stageId) {
      this.adminStageService.getStageById(stageId).subscribe({
        next: (res) => { if (res.success) this.selectedStage = res.data; this.cdr.detectChanges(); }
      });
    }
  }

  /** « En cours de programmation » → « En traitement » (admin) : l'approbation est annulée. */
  retourStatutEnCours = false;

  async revenirEnTraitement(stage: StageDetails): Promise<void> {
    if (!stage || this.retourStatutEnCours) return;
    if (!(await this.confirmService.demander({
      titre: 'Revenir « En traitement »',
      message: 'L\'approbation sera annulée : la date proposée et le maître de stage seront effacés. La demande pourra être de nouveau approuvée, rejetée ou transférée.',
      detail: stage.candidat ? `${stage.candidat.prenom} ${stage.candidat.nom}` : undefined,
      confirmer: 'Revenir',
    }))) return;
    this.retourStatutEnCours = true;
    this.http.put<any>(`${environment.apiUrl}/stages/${stage.idstage}/annuler-approbation`, {}).subscribe({
      next: () => {
        this.retourStatutEnCours = false;
        this.closeModal();
        this.loadStages();
        this.loadStats();
        this.toastService.succes('La demande est revenue « En traitement ».');
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.retourStatutEnCours = false;
        this.toastService.erreur(err.error?.message || 'Erreur lors du retour au statut précédent.');
        this.cdr.detectChanges();
      },
    });
  }

  /** Suppression d'un stage par l'admin, à tout statut (ses renouvellements partent avec lui). */
  suppressionEnCours = false;

  async supprimerStage(stage: StageDetails): Promise<void> {
    if (!stage || this.suppressionEnCours) return;
    const nom = stage.candidat ? `${stage.candidat.prenom} ${stage.candidat.nom}` : undefined;
    if (!(await this.confirmService.demander({
      titre: 'Supprimer la demande de stage',
      message: 'La demande disparaîtra de toutes les listes, ainsi que les renouvellements qui en sont issus.',
      detail: nom,
      confirmer: 'Supprimer',
      danger: true,
    }))) return;
    this.suppressionEnCours = true;
    this.http.delete<any>(`${environment.apiUrl}/stages/${stage.idstage}`).subscribe({
      next: (res) => {
        this.suppressionEnCours = false;
        this.closeModal();
        this.loadStages();
        this.loadStats();
        const n = res?.data?.stagesSupprimes || 1;
        this.toastService.succes(n > 1 ? `Demande de stage supprimée avec ses ${n - 1} renouvellement(s).` : 'Demande de stage supprimée.');
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.suppressionEnCours = false;
        this.toastService.erreur(err.error?.message || 'Erreur lors de la suppression.');
        this.cdr.detectChanges();
      },
    });
  }

  closeModal(): void {
    this.showModal = false;
    this.selectedStage = null;
    this.selectedRapport = null;
    this.acceptForm = { dateDebutEffective: '', dureeAccordee: null, conventionFile: null };
    this.rejectForm = { motifRefus: '' };
    this.documentsRejetesSelection = [];
    this.evaluateRapportForm = { statusRapport: '', motifRefus: '' };
    this.attestationForm = { numeroAttestation: '', dateEmission: '', attestationFile: null };
    this.editingDateDebut = false;
    this.nouvelleDateDebut = '';
    this.nouvelleDureeStage = null;
    this.dateProposeeSelection = '';
    this.nomMaitreStageApprobation = '';
    this.showAgentsSuggestions = false;
    this.agentsFiltres = [];
  }

  // ==================== FILE UPLOAD ====================
  onConventionFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      const file = input.files[0];
      if (file.type !== 'application/pdf') {
        this.showToast('error', 'Erreur', 'Seuls les fichiers PDF sont acceptes');
        input.value = '';
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        this.showToast('error', 'Erreur', 'Le fichier ne doit pas depasser 5 Mo');
        input.value = '';
        return;
      }
      this.acceptForm.conventionFile = file;
    }
  }

  // ==================== ACTIONS ====================
  async accepterStage(): Promise<void> {
    if (!this.selectedStage) return;

    if (!this.acceptForm.dateDebutEffective) {
      this.showToast('error', 'Erreur', 'La date de debut effective est obligatoire');
      return;
    }

    if (!this.acceptForm.dureeAccordee || this.acceptForm.dureeAccordee < 1) {
      this.showToast('error', 'Erreur', 'La durée accordée est obligatoire');
      return;
    }

    if (!this.acceptForm.conventionFile) {
      this.showToast('error', 'Erreur', 'La convention de stage (PDF) est obligatoire');
      return;
    }

    if (!(await this.confirmService.demander({ titre: 'Accepter le stage', message: 'Le stage sera accepté avec sa convention et le candidat notifié.', confirmer: 'Accepter' }))) return;
    this.submitting = true;
    const stageName = `${this.selectedStage.candidat.prenom} ${this.selectedStage.candidat.nom}`;

    this.adminStageService.updateStatus(
      this.selectedStage.idstage,
      {
        statusStage: 'ACCEPTE',
        dateDebutEffective: this.acceptForm.dateDebutEffective,
        dureeAccordee: this.acceptForm.dureeAccordee
      },
      this.acceptForm.conventionFile
    ).subscribe({
      next: (response) => {
        this.ngZone.run(() => {
          if (response.success) {
            this.closeModal();
            this.loadStages();
            this.loadStats();
            this.showToast('success', 'Accepte !', `La demande de stage de ${stageName} a ete acceptee`);
          }
          this.submitting = false;
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.showToast('error', 'Erreur', err.error?.message || 'Erreur lors de l\'acceptation');
          this.submitting = false;
          this.cdr.detectChanges();
        });
      }
    });
  }

  async refuserStage(): Promise<void> {
    if (!this.selectedStage) return;

    if (!this.rejectForm.motifRefus.trim()) {
      this.showToast('error', 'Erreur', 'Le motif de refus est obligatoire');
      return;
    }

    if (this.documentsRejetesSelection.length === 0) {
      this.showToast('error', 'Erreur', 'Veuillez sélectionner au moins un document non conforme');
      return;
    }

    if (!(await this.confirmService.demander({ titre: 'Refuser la demande', message: 'La demande de stage sera refusée et le candidat notifié.', confirmer: 'Refuser', danger: true }))) return;
    this.submitting = true;
    const stageName = `${this.selectedStage.candidat.prenom} ${this.selectedStage.candidat.nom}`;
    const dejaRejete = this.selectedStage.statusStage === 'REJETE';

    this.adminStageService.updateStatus(this.selectedStage.idstage, {
      statusStage: 'REJETE',
      motifRefus: this.rejectForm.motifRefus,
      documentsRejetes: this.documentsRejetesSelection.join(',')
    }).subscribe({
      next: (response) => {
        this.ngZone.run(() => {
          if (response.success) {
            this.closeModal();
            this.loadStages();
            this.loadStats();
            this.showToast('info', dejaRejete ? 'Mis à jour' : 'Refuse',
              dejaRejete
                ? `Le motif de refus de ${stageName} a ete mis a jour`
                : `La demande de stage de ${stageName} a ete refusee`);
          }
          this.submitting = false;
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.showToast('error', 'Erreur', err.error?.message || 'Erreur lors du refus');
          this.submitting = false;
          this.cdr.detectChanges();
        });
      }
    });
  }

  demarrerStage(stage: Stage): void {
    this.openConfirmModal({
      title: 'Démarrer le stage',
      message: `Confirmez-vous le démarrage du stage de <strong>${stage.candidat.prenom} ${stage.candidat.nom}</strong> ?`,
      confirmText: 'Démarrer',
      onConfirm: () => {
        this.submitting = true;
        this.adminStageService.updateStatus(stage.idstage, {
      statusStage: 'EN_COURS'
    }).subscribe({
      next: (response) => {
        this.ngZone.run(() => {
          if (response.success) {
            this.loadStages();
            this.loadStats();
            this.showToast('success', 'Demarre !', `Le stage de ${stage.candidat.prenom} ${stage.candidat.nom} est maintenant en cours`);
          }
          this.submitting = false;
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.showToast('error', 'Erreur', err.error?.message || 'Erreur lors du demarrage');
          this.submitting = false;
          this.cdr.detectChanges();
        });
      }
    });
      }
    });
  }

  expirerStage(stage: Stage): void {
    this.openConfirmModal({
      title: 'Marquer comme expiré',
      message: `Confirmez-vous que le stage de <strong>${stage.candidat.prenom} ${stage.candidat.nom}</strong> est expiré ?`,
      confirmText: 'Marquer expiré',
      onConfirm: () => {
        this.submitting = true;
        this.adminStageService.updateStatus(stage.idstage, {
      statusStage: 'EXPIRE'
    }).subscribe({
      next: (response) => {
        this.ngZone.run(() => {
          if (response.success) {
            this.loadStages();
            this.loadStats();
            this.showToast('success', 'Expire !', `Le stage de ${stage.candidat.prenom} ${stage.candidat.nom} a ete marque comme expire`);
          }
          this.submitting = false;
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.showToast('error', 'Erreur', err.error?.message || 'Erreur');
          this.submitting = false;
          this.cdr.detectChanges();
        });
      }
    });
      }
    });
  }

  // ── Autorisation de renouvellement (stage TERMINE / EXPIRE) ────────────
  getAutorisationActive(s: Stage): AutorisationRenouvellement | null {
    const a = s.autorisationsRenouvellement;
    if (!a || a.length === 0) return null;
    const now = new Date();
    const valid = a.find(x => new Date(x.expiresAt) > now);
    return valid || null;
  }

  // ── Autorisation de rapport (soumission anticipée, portée par la demande initiale) ──
  soumissionAutorisationRapport = false;
  errorAutorisationRapport = '';

  /** Demande initiale validée, sans rapport encore soumis */
  peutAutoriserRapport(s: Stage): boolean {
    return !s.stage_parent_idstage && !s.rapport
      && ['ACCEPTE', 'EN_COURS', 'SUSPENDU', 'EXPIRE', 'TERMINE'].includes(s.statusStage);
  }

  getAutorisationRapportActive(s: Stage): AutorisationRenouvellement | null {
    const a = s.autorisationsRapport;
    if (!a || a.length === 0) return null;
    const now = new Date();
    return a.find(x => new Date(x.expiresAt) > now) || null;
  }

  async autoriserRapport(s: Stage): Promise<void> {
    if (this.soumissionAutorisationRapport) return;
    if (!(await this.confirmService.demander({ titre: 'Autoriser le rapport', message: 'Le candidat pourra déposer son rapport de stage pendant 7 jours.', confirmer: 'Autoriser' }))) return;
    this.soumissionAutorisationRapport = true;
    this.errorAutorisationRapport = '';
    this.http.put<any>(`${environment.apiUrl}/stages/${s.idstage}/autoriser-rapport`, {}).subscribe({
      next: (res) => {
        this.ngZone.run(() => {
          this.soumissionAutorisationRapport = false;
          const autorisation: AutorisationRenouvellement = { id: res.data?.id, expiresAt: res.data?.expiresAt };
          if (this.selectedStage && this.selectedStage.idstage === s.idstage) {
            this.selectedStage = { ...this.selectedStage, autorisationsRapport: [autorisation] };
          }
          this.showToast('success', 'Rapport autorisé', 'Valide 7 jours. Le candidat a été notifié.');
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.errorAutorisationRapport = err.error?.message || 'Erreur lors de l\'autorisation';
          this.soumissionAutorisationRapport = false;
          this.cdr.detectChanges();
        });
      }
    });
  }

  async autoriserRenouvellement(s: Stage): Promise<void> {
    if (this.soumissionAutorisation) return;
    if (!(await this.confirmService.demander({ titre: 'Autoriser le renouvellement', message: 'Le candidat pourra demander un renouvellement pendant 7 jours.', confirmer: 'Autoriser' }))) return;
    this.soumissionAutorisation = true;
    this.errorAutorisation = '';
    this.http.put<any>(`${environment.apiUrl}/stages/${s.idstage}/autoriser-renouvellement`, {}).subscribe({
      next: (res) => {
        this.ngZone.run(() => {
          this.soumissionAutorisation = false;
          const autorisation: AutorisationRenouvellement = {
            id: res.data?.id,
            expiresAt: res.data?.expiresAt,
          };
          if (this.selectedStage && this.selectedStage.idstage === s.idstage) {
            this.selectedStage = { ...this.selectedStage, autorisationsRenouvellement: [autorisation] };
          }
          this.showToast('success', 'Autorisation accordée', 'Valide 7 jours. Le candidat a été notifié.');
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.errorAutorisation = err.error?.message || 'Erreur lors de l\'autorisation';
          this.soumissionAutorisation = false;
          this.cdr.detectChanges();
        });
      }
    });
  }

  /**
   * Ouvre ou télécharge un blob PDF
   * @param blob     le Blob reçu du serveur
   * @param filename nom du fichier pour le téléchargement
   * @param mode     'voir' → nouvel onglet | 'telecharger' → force le download
   */
  private ouvrirOuTelechargerBlob(blob: Blob, filename: string, mode: 'voir' | 'telecharger'): void {
    const pdfBlob = new Blob([blob], { type: 'application/pdf' });
    const url = window.URL.createObjectURL(pdfBlob);

    if (mode === 'voir') {
      const onglet = window.open(url, '_blank');
      if (onglet) {
        setTimeout(() => window.URL.revokeObjectURL(url), 10000);
      } else {
        this.showToast('warning', 'Popup bloqué', 'Autorisez les popups pour visualiser le document');
        window.URL.revokeObjectURL(url);
      }
    } else {
      const a = document.createElement('a');
      a.style.display = 'none';
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { document.body.removeChild(a); window.URL.revokeObjectURL(url); }, 500);
    }
  }

  /** Voir ou télécharger un document soumis par le candidat */
  accederDocument(documentType: string, filename: string, mode: 'voir' | 'telecharger'): void {
    if (!this.selectedStage) return;

    this.adminStageService.downloadDocument(this.selectedStage.idstage, documentType).subscribe({
      next: (blob) => this.ouvrirOuTelechargerBlob(blob, filename, mode),
      error: () => this.showToast('error', 'Erreur', 'Impossible de charger le document')
    });
  }

  /** Voir ou télécharger la lettre de renouvellement */
  accederLettreRenouvellement(mode: 'voir' | 'telecharger'): void {
    const renouv = this.selectedStage?.renouvellementInfo;
    if (!renouv) return;
    const filename = renouv.lettreMotivationRenouvellement_filename || `lettre_renouvellement_${renouv.idrenouvellement}.pdf`;

    this.adminStageService.downloadLettreRenouvellement(renouv.idrenouvellement).subscribe({
      next: (blob) => this.ouvrirOuTelechargerBlob(blob, filename, mode),
      error: () => this.showToast('error', 'Erreur', 'Impossible de charger la lettre de renouvellement')
    });
  }

  /** Imprimer tous les documents soumis — fusion serveur via pdf-lib → un seul PDF natif */
  async printAllDocuments(): Promise<void> {
    if (!this.selectedStage) return;

    this.showToast('info', 'Préparation...', 'Fusion des documents en cours...');

    try {
      const blob = await firstValueFrom(
        this.http.get(
          `${environment.apiUrl}/stages/${this.selectedStage.idstage}/documents/print-all`,
          { responseType: 'blob' }
        )
      );

      const url = URL.createObjectURL(blob);
      const win = window.open(url, '_blank');

      if (!win) {
        this.showToast('warning', 'Popup bloqué', 'Autorisez les popups pour ce site, puis réessayez.');
      } else {
        this.showToast('success', 'Dossier prêt', 'Utilisez Ctrl+P dans le nouvel onglet pour imprimer.');
      }

      // Libérer la mémoire après 60 s (l'onglet a eu le temps de charger le PDF)
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err: unknown) {
      // Quand responseType='blob', Angular encapsule l'erreur dans un Blob — il faut le décoder
      let errorMsg = 'Impossible de générer le dossier d\'impression.';
      if (err && typeof err === 'object' && 'error' in err) {
        const httpErr = err as { error: unknown };
        if (httpErr.error instanceof Blob) {
          try {
            const text = await (httpErr.error as Blob).text();
            const json = JSON.parse(text) as { message?: string };
            if (json.message) errorMsg = json.message;
          } catch { /* ignore parse error */ }
        }
      }
      this.showToast('error', 'Documents manquants', errorMsg);
    }
  }

  /** Télécharger tous les documents soumis dans un ZIP nommé après le candidat */
  async downloadAllDocuments(): Promise<void> {
    if (!this.selectedStage) return;

    const docs = [
      { key: 'cv',                   filename: this.selectedStage.cv_filename },
      { key: 'cnib',                 filename: this.selectedStage.cnib_filename },
      { key: 'casierJudiciaire',     filename: this.selectedStage.casierJudiciaire_filename },
      { key: 'lettreMotivation',     filename: this.selectedStage.lettreMotivation_filename },
      { key: 'lettreRecommandation', filename: this.selectedStage.lettreRecommandation_filename },
      { key: 'dernierDiplome',       filename: this.selectedStage.dernierDiplome_filename },
    ].filter((d): d is { key: string; filename: string } => !!d.filename);

    if (docs.length === 0) {
      this.showToast('warning', 'Aucun document', 'Ce dossier ne contient aucun document.');
      return;
    }

    const stageId = this.selectedStage.idstage;
    const candidatNom = `${this.selectedStage.candidat.prenom}_${this.selectedStage.candidat.nom}`.replace(/\s+/g, '_');
    this.showToast('info', 'Préparation...', 'Création du dossier en cours...');

    const blobs = await Promise.all(
      docs.map(d =>
        firstValueFrom(this.adminStageService.downloadDocument(stageId, d.key)).catch(() => null)
      )
    );

    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    blobs.forEach((blob, i) => {
      if (blob) zip.file(docs[i].filename, blob);
    });

    const content: Blob = await zip.generateAsync({ type: 'blob' });
    saveAs(content, `Dossier_${candidatNom}.zip`);
    this.showToast('success', 'Téléchargé', `Dossier_${candidatNom}.zip`);
  }

  // ==================== HELPERS ====================
  getCandidatName(stage: Stage): string {
    return `${stage.candidat.prenom} ${stage.candidat.nom}`;
  }

  getInitials(stage: Stage): string {
    return `${stage.candidat.prenom.charAt(0)}${stage.candidat.nom.charAt(0)}`.toUpperCase();
  }

  formatDate(date: string | null): string {
    if (!date) return '-';
    return new Date(date).toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  }

  getDureeLabel(duree: number): string {
    return duree === 1 ? '1 mois' : `${duree} mois`;
  }

  getStatutClass(statut: string): string {
    const classes: { [key: string]: string } = {
      'EN_ATTENTE': 'bg-yellow-100 text-yellow-700',
      'EN_COURS_DE_TRAITEMENT': 'bg-orange-100 text-orange-700',
      'ACCEPTE': 'bg-green-100 text-green-700',
      'EN_COURS': 'bg-blue-100 text-blue-700',
      'TERMINE': 'bg-teal-100 text-teal-700',
      'REJETE': 'bg-red-100 text-red-700',
      'EXPIRE': 'bg-gray-100 text-gray-700',
      'PROLONGE': 'bg-indigo-100 text-indigo-700',
      'RAPPORT_SOUMIS': 'bg-purple-100 text-purple-700',
      'PROGRAMMATION_EN_COURS': 'bg-blue-100 text-blue-700 border-blue-200',
      'SUSPENDU': 'bg-orange-100 text-orange-700 border-orange-200',
      'ANNULE': 'bg-gray-100 text-gray-500 border-gray-200',
    };
    return classes[statut] || 'bg-gray-100 text-gray-700';
  }

  getStatutLabel(statut: string): string {
    const labels: { [key: string]: string } = {
      'EN_ATTENTE': 'En attente',
      'EN_COURS_DE_TRAITEMENT': 'En traitement',
      'ACCEPTE': 'Accepte',
      'EN_COURS': 'En cours',
      'TERMINE': 'Termine',
      'REJETE': 'Rejete',
      'EXPIRE': 'Expire',
      'PROLONGE': 'Prolongé',
      'RAPPORT_SOUMIS': 'Rapport soumis',
      'PROGRAMMATION_EN_COURS': 'En cours de programmation',
      'SUSPENDU': 'Suspendu',
      'ANNULE': 'Annulé',
    };
    return labels[statut] || statut;
  }

  getTypeLabel(type: string): string {
    const labels: { [key: string]: string } = {
      'SOUTENANCE': 'Soutenance',
      'PERFECTIONNEMENT': 'Perfectionnement'
    };
    return labels[type] || type;
  }

  getNiveauLabel(niveau: string | null): string {
    if (!niveau) return 'N/A';
    const labels: { [key: string]: string } = {
      'BAC_PRO': 'BAC PRO',
      'LICENCE': 'Licence',
      'MASTER': 'Master',
      'DOCTORAT': 'Doctorat'
    };
    return labels[niveau] || niveau;
  }

  // ==================== EXPORTS ====================
  exporterStages(): void {
    let url = `${environment.apiUrl}/stages/export`;
    const params: string[] = [];
    if (this.filtreStatut) params.push(`statusStage=${encodeURIComponent(this.filtreStatut)}`);
    if (this.filtreType)   params.push(`typeStage=${encodeURIComponent(this.filtreType)}`);
    if (params.length)     url += '?' + params.join('&');

    this.http.get(url, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const today = new Date().toISOString().slice(0, 10);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `stages_${today}.xlsx`;
        a.click();
        URL.revokeObjectURL(a.href);
        this.showToast('success', 'Export', 'Fichier Excel téléchargé avec succès');
        this.cdr.detectChanges();
      },
      error: () => {
        this.showToast('error', 'Export', 'Impossible de générer le fichier Excel');
        this.cdr.detectChanges();
      },
    });
  }

  exporterStagesPDF(): void {
    // Mêmes filtres que l'export Excel
    const params: string[] = [];
    if (this.filtreStatut) params.push(`statusStage=${encodeURIComponent(this.filtreStatut)}`);
    if (this.filtreType)   params.push(`typeStage=${encodeURIComponent(this.filtreType)}`);
    const url = `${environment.apiUrl}/stages/export/pdf${params.length ? '?' + params.join('&') : ''}`;
    this.http.get(url, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const today = new Date().toISOString().slice(0, 10);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `rapport_stages_${today}.pdf`;
        a.click();
        URL.revokeObjectURL(a.href);
        this.showToast('success', 'Rapport PDF', 'Rapport téléchargé avec succès');
        this.cdr.detectChanges();
      },
      error: () => {
        this.showToast('error', 'Rapport PDF', 'Impossible de générer le rapport PDF');
        this.cdr.detectChanges();
      },
    });
  }

  // ==================== RAPPORTS DE STAGE ====================

  /**
   * Ouvrir le modal des rapports de stage
   */
  openRapportsModal(): void {
    this.showRapportsModal = true;
    this.loadRapports();
  }

  closeRapportsModal(): void {
    this.showRapportsModal = false;
    this.rapports = [];
    this.selectedRapport = null;
    this.filtreStatutRapport = '';
  }

  loadRapports(): void {
    this.loadingRapports = true;
    const filters: { statusRapport?: string } = {};
    if (this.filtreStatutRapport) {
      filters.statusRapport = this.filtreStatutRapport;
    }

    this.adminStageService.getRapports(filters).subscribe({
      next: (response) => {
        this.ngZone.run(() => {
          if (response.success) {
            this.rapports = response.data;
          }
          this.loadingRapports = false;
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.showToast('error', 'Erreur', 'Impossible de charger les rapports');
          this.loadingRapports = false;
          this.cdr.detectChanges();
        });
      }
    });
  }

  onFiltreRapportChange(): void {
    this.loadRapports();
  }

  /**
   * Telecharger le PDF d'un rapport
   */
  downloadRapport(rapport: RapportStage): void {
    this.adminStageService.downloadRapport(rapport.idrapport).subscribe({
      next: (blob) => {
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = rapport.rapportPdf_filename || `rapport_${rapport.idrapport}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        this.showToast('success', 'Telecharge', 'Le rapport a ete telecharge');
      },
      error: (err) => {
        this.showToast('error', 'Erreur', 'Impossible de telecharger le rapport');
      }
    });
  }

  /**
   * Ouvrir le modal d'evaluation d'un rapport
   */
  openEvaluateRapportModal(rapport: RapportStage): void {
    // Fermer le modal des rapports d'abord
    this.showRapportsModal = false;

    this.selectedRapport = rapport;
    this.modalMode = 'rapport';
    this.evaluateRapportForm = {
      statusRapport: '',
      motifRefus: rapport.motifRefus || ''
    };
    this.showModal = true;
  }

  /**
   * Evaluer un rapport (valider, refuser, mettre en evaluation)
   */
  async evaluateRapport(): Promise<void> {
    if (!this.selectedRapport) return;

    if (!this.evaluateRapportForm.statusRapport) {
      this.showToast('error', 'Erreur', 'Veuillez selectionner un statut');
      return;
    }

    if (this.evaluateRapportForm.statusRapport === 'REFUSE' && !this.evaluateRapportForm.motifRefus.trim()) {
      this.showToast('error', 'Erreur', 'Le motif de refus est obligatoire');
      return;
    }

    if (!(await this.confirmService.demander({ titre: 'Enregistrer l\'évaluation', message: 'L\'évaluation du rapport sera enregistrée et le candidat notifié.', confirmer: 'Enregistrer' }))) return;
    this.submitting = true;
    const data: any = {
      statusRapport: this.evaluateRapportForm.statusRapport
    };

    if (this.evaluateRapportForm.motifRefus) {
      data.motifRefus = this.evaluateRapportForm.motifRefus;
    }

    this.adminStageService.evaluateRapport(this.selectedRapport.idrapport, data).subscribe({
      next: (response) => {
        this.ngZone.run(() => {
          if (response.success) {
            this.closeModal();
            this.loadRapports();
            const statusLabel = this.getRapportStatutLabel(data.statusRapport);
            this.showToast('success', 'Rapport evalue', `Le rapport a ete marque comme "${statusLabel}"`);

            // Si le rapport est valide, proposer de creer une attestation
            if (data.statusRapport === 'VALIDE') {
              this.showToast('info', 'Attestation', 'Vous pouvez maintenant creer une attestation pour ce candidat');
            }
          }
          this.submitting = false;
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.showToast('error', 'Erreur', err.error?.message || 'Erreur lors de l\'evaluation');
          this.submitting = false;
          this.cdr.detectChanges();
        });
      }
    });
  }

  /**
   * Ouvrir le modal de creation d'attestation
   */
  openAttestationModal(rapport: RapportStage): void {
    if (rapport.statusRapport !== 'VALIDE') {
      this.showToast('warning', 'Attention', 'Le rapport doit etre valide avant de creer une attestation');
      return;
    }

    // Fermer le modal des rapports d'abord
    this.showRapportsModal = false;

    this.selectedRapport = rapport;
    this.modalMode = 'attestation';
    this.attestationForm = {
      numeroAttestation: '',
      dateEmission: new Date().toISOString().split('T')[0],
      attestationFile: null
    };
    this.showModal = true;
  }

  onAttestationFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      const file = input.files[0];
      if (file.type !== 'application/pdf') {
        this.showToast('error', 'Erreur', 'Seuls les fichiers PDF sont acceptes');
        input.value = '';
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        this.showToast('error', 'Erreur', 'Le fichier ne doit pas dépasser 10 Mo');
        input.value = '';
        return;
      }
      this.attestationForm.attestationFile = file;
    }
  }

  /**
   * Creer une attestation de stage
   */
  async createAttestation(): Promise<void> {
    if (!this.selectedRapport || !this.selectedRapport.stage) return;

    if (!this.attestationForm.attestationFile) {
      this.showToast('error', 'Erreur', 'Le fichier PDF de l\'attestation est obligatoire');
      return;
    }

    if (!this.attestationForm.numeroAttestation.trim()) {
      this.showToast('error', 'Erreur', 'Le numero de l\'attestation est obligatoire');
      return;
    }

    if (!this.attestationForm.dateEmission) {
      this.showToast('error', 'Erreur', 'La date d\'emission est obligatoire');
      return;
    }

    if (!(await this.confirmService.demander({ titre: 'Joindre l\'attestation', message: 'L\'attestation sera ajoutée au dossier et le candidat notifié.', confirmer: 'Joindre' }))) return;
    this.submitting = true;
    const data = {
      stage_idstage: this.selectedRapport.stage_idstage,
      rapport_idrapport: this.selectedRapport.idrapport,
      typeDocument: 'ATTESTATION' as const,
      numeroAttestation: this.attestationForm.numeroAttestation.trim(),
      dateEmission: this.attestationForm.dateEmission
    };

    this.adminStageService.createAttestation(data, this.attestationForm.attestationFile).subscribe({
      next: (response) => {
        this.ngZone.run(() => {
          if (response.success) {
            this.closeModal();
            this.loadRapports();
            this.showToast('success', 'Attestation creee', 'L\'attestation de stage a ete creee et sera disponible pour le candidat');
          }
          this.submitting = false;
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.showToast('error', 'Erreur', err.error?.message || 'Erreur lors de la creation de l\'attestation');
          this.submitting = false;
          this.cdr.detectChanges();
        });
      }
    });
  }

  // ==================== HELPERS RAPPORTS ====================

  getRapportStatutClass(statut: string): string {
    const classes: { [key: string]: string } = {
      'SOUMIS': 'bg-yellow-100 text-yellow-700',
      'EN_EVALUATION': 'bg-blue-100 text-blue-700',
      'VALIDE': 'bg-green-100 text-green-700',
      'REFUSE': 'bg-red-100 text-red-700'
    };
    return classes[statut] || 'bg-gray-100 text-gray-700';
  }

  getRapportStatutLabel(statut: string): string {
    const labels: { [key: string]: string } = {
      'SOUMIS': 'Soumis',
      'EN_EVALUATION': 'En evaluation',
      'VALIDE': 'Valide',
      'REFUSE': 'Refuse'
    };
    return labels[statut] || statut;
  }

  getCandidatNameFromRapport(rapport: RapportStage): string {
    if (rapport.stage && rapport.stage.candidat) {
      return `${rapport.stage.candidat.prenom} ${rapport.stage.candidat.nom}`;
    }
    return 'N/A';
  }

  getInitialsFromRapport(rapport: RapportStage): string {
    if (rapport.stage && rapport.stage.candidat) {
      return `${rapport.stage.candidat.prenom.charAt(0)}${rapport.stage.candidat.nom.charAt(0)}`.toUpperCase();
    }
    return 'NA';
  }

  formatFileSize(size: number): string {
    if (size < 1024) return `${size} o`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} Ko`;
    return `${(size / (1024 * 1024)).toFixed(1)} Mo`;
  }

  // ==================== NOUVEAU WORKFLOW ====================

  loadDemandesModification(): void {
    this.adminStageService.getDemandesModification({ status: 'EN_ATTENTE' }).subscribe({
      next: (res) => {
        this.ngZone.run(() => {
          if (res.success) this.demandesModification = res.data;
          this.cdr.detectChanges();
        });
      },
      error: () => {}
    });
  }

  // ==================== APPROBATION avec proposition de date (1er ou 15 du mois) ====================
  dateProposeeSelection = '';
  nomMaitreStageApprobation = '';

  // ── Combobox maître de stage ──────────────────────────────
  agentsListe: { idagents: number; nom: string; prenom: string; matricule: string }[] = [];
  agentsFiltres: { idagents: number; nom: string; prenom: string; matricule: string }[] = [];
  showAgentsSuggestions = false;
  /** Liste des prochains 1er et 15 du mois (aujourd'hui exclu s'il est déjà passé dans la journée) */
  // Calculée une fois par jour : un getter qui renvoie un nouveau tableau à chaque rafraîchissement recrée
  // les <option> du <select [(ngModel)]> en boucle (NG0103, « Infinite change detection »).
  private datesProposablesCache: { jour: string; dates: { value: string; label: string }[] } | null = null;
  get datesProposablesApprobation(): { value: string; label: string }[] {
    const jour = new Date().toDateString();
    if (this.datesProposablesCache?.jour !== jour) {
      this.datesProposablesCache = { jour, dates: this.calculerDatesProposables() };
    }
    return this.datesProposablesCache.dates;
  }

  private calculerDatesProposables(): { value: string; label: string }[] {
    const options: { value: string; label: string }[] = [];
    const aujourdHui = new Date();
    aujourdHui.setHours(0, 0, 0, 0);
    const curseur = new Date(aujourdHui.getFullYear(), aujourdHui.getMonth(), 1);

    // Approbateurs : le 1er du mois seulement (2026-12-13) ; le 15 reste aux agents RH, avec la convention (cas urgents).
    while (options.length < 8) {
      const d = new Date(curseur.getFullYear(), curseur.getMonth(), 1);
      if (d >= aujourdHui) {
        const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
        const label = d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
        options.push({ value, label });
      }
      curseur.setMonth(curseur.getMonth() + 1);
    }
    return options.slice(0, 8);
  }

  openApprouverModal(stage: Stage): void {
    this.modalMode = 'approuver';
    this.selectedStage = stage as StageDetails;
    this.dateProposeeSelection = '';
    this.nomMaitreStageApprobation = '';
    this.showAgentsSuggestions = false;
    this.agentsFiltres = [];
    this.showModal = true;
    if (this.agentsListe.length === 0) {
      this.adminStageService.getAgentsListe().subscribe({
        next: (res) => { this.agentsListe = res.data || []; this.cdr.detectChanges(); },
        error: () => {}
      });
    }
  }

  onNomMaitreInput(): void {
    const val = this.nomMaitreStageApprobation.trim().toLowerCase();
    if (!val) {
      this.agentsFiltres = [];
      this.showAgentsSuggestions = false;
      return;
    }
    this.agentsFiltres = this.agentsListe.filter(a =>
      `${a.prenom} ${a.nom}`.toLowerCase().includes(val) ||
      a.matricule.toLowerCase().includes(val)
    ).slice(0, 8);
    this.showAgentsSuggestions = this.agentsFiltres.length > 0;
  }

  selectAgent(a: { nom: string; prenom: string }): void {
    this.nomMaitreStageApprobation = `${a.prenom} ${a.nom}`;
    this.showAgentsSuggestions = false;
    this.agentsFiltres = [];
    this.cdr.detectChanges();
  }

  async confirmerApprouverStage(): Promise<void> {
    if (!this.selectedStage || !this.nomMaitreStageApprobation.trim()) return;
    if (!(await this.confirmService.demander({ titre: 'Approuver la demande', message: 'La demande passera « En cours de programmation » et les agents RH seront prévenus.', confirmer: 'Approuver' }))) return;
    this.submitting = true;
    const stageName = `${this.selectedStage.candidat.prenom} ${this.selectedStage.candidat.nom}`;

    this.adminStageService.approuverStage(this.selectedStage.idstage, this.dateProposeeSelection || null, this.nomMaitreStageApprobation.trim()).subscribe({
      next: (res) => {
        this.ngZone.run(() => {
          if (res.success) {
            this.closeModal();
            this.loadStages();
            this.loadStats();
            this.showToast('success', 'Approuvée !', `La demande de ${stageName} est maintenant en programmation.`);
          }
          this.submitting = false;
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.showToast('error', 'Erreur', err.error?.message || 'Erreur lors de l\'approbation');
          this.submitting = false;
          this.cdr.detectChanges();
        });
      }
    });
  }

  onDemandeEvaluated(): void {
    this.showDemandesModal = false;
    this.selectedDemande = null;
    this.loadDemandesModification();
    this.loadStages();
    this.showToast('success', 'Décision enregistrée', 'La demande a été traitée avec succès.');
    this.cdr.detectChanges();
  }

  getDemandeTypeLabel(type: string): string {
    return type === 'SUSPENSION' ? 'Suspension' : 'Annulation';
  }

  getDemandeTypeClass(type: string): string {
    return type === 'SUSPENSION' ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-700';
  }
}
