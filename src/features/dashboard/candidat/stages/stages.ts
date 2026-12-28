import { CommonModule, DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, ChangeDetectorRef, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, FormsModule, AbstractControl, ValidationErrors } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { catchError, forkJoin, of } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ToastService } from '../../../../core/services/toast.service';
import { ConfirmService } from '../../../../core/services/confirm.service';
import { classesStatut } from '../../../../core/constants/statuts';

interface FileInfo {
  file: File | null;
  name: string;
  size: number;
  error: string;
}

interface RenouvellementInfo {
  idrenouvellement: number;
  statusRenouvellement: string;
  motifRefus: string | null;
  lettreNonConforme: boolean;
  lettreFilename: string | null;
  conventionFilename: string | null;
  stageNouveauId: number | null;
  stageNouveauDateDebut: string | null;
  stageNouveauDateFin: string | null;
  stageNouveauStatus: string | null;
}

interface DemandeStage {
  /** 'PROLONGE' quand un renouvellement prolonge ce stage (calculé par le backend) */
  statutAffiche?: string;
  chaine?: { dureeTotaleMois: number; nbRenouvellements: number; finProlongation: string | null; prolonge: boolean; dejaRenouvele?: boolean };
  /** État du rapport (calculé par le backend, uniquement sur la demande initiale — null sur un renouvellement) :
   *  un seul rapport pour toute la chaîne, après la fin du dernier stage ou sur autorisation de l'admin */
  rapportInfo?: {
    peutSoumettre: boolean;
    message: string | null;
    rapportExiste: boolean;
    /** Rapport refusé ou retiré par l'administration : le candidat en dépose un nouveau (message = motif) */
    remplacement?: boolean;
    autorisation: { id: number; expiresAt: string } | null;
    finChaine: string | null;
  } | null;
  idstage: number;
  typeStage: string;
  niveau: string | null;
  domaineStage: string;
  dureeStage: number;
  dateDebutSouhaitee: string;
  dateDebutEffective: string | null;
  dateDebutProposee?: string | null;
  dateFinEffective: string | null;
  nomMaitreStage?: string | null;
  statusStage: string;
  motifRefus: string | null;
  documentsRejetes: string | null;
  createdDate: string;
  hasConvention: boolean;
  conventionFilename: string | null;
  cv_filename: string | null;
  cnib_filename: string | null;
  casierJudiciaire_filename: string | null;
  lettreMotivation_filename: string | null;
  lettreRecommandation_filename: string | null;
  /** Le dossier a une lettre de recommandation, même masquée en perfectionnement (serveur) */
  aLettreRecommandation?: boolean;
  dernierDiplome_filename: string | null;
  demandeModifEnCours: { id: number; type: 'SUSPENSION' | 'ANNULATION'; dateDebut: string | null; dateReprise?: string | null; createdDate: string } | null;
  /** Dernière décision de la DRH sur une suspension / annulation */
  decisionModif?: {
    id: number; type: 'SUSPENSION' | 'ANNULATION'; status: 'APPROUVEE' | 'REJETEE';
    dateDebutRetenue: string | null; dateRepriseRetenue: string | null; dateFinReportee?: string | null; motif: string | null;
    processedDate: string | null; appliquee: boolean; reprise: boolean;
  } | null;
  autorisationRenouvellement: { id: number; expiresAt: string } | null;
  stage_parent_idstage: number | null;
  direction_iddirection?: number | null;
  service_idservice?: number | null;
  renouvellement: RenouvellementInfo | null;
  /** Ce stage a déjà un renouvellement (calculé par le serveur) */
  dejaRenouvele?: boolean;
}

interface ConventionRenouvellement {
  stage: {
    idstage: number;
    typeStage: string;
    domaineStage: string;
    dureeStage: number;
    dateDebutEffective: string | null;
    dateFinEffective: string | null;
    direction_iddirection?: number | null;
    service_idservice?: number | null;
  };
  convention: {
    iddocument: number;
    filename: string;
    size: number;
    dateEmission: string | null;
    emetteurNom: string | null;
  } | null;
  conventionDisponible: boolean;
}

// Statuts qui bloquent une nouvelle demande de stage
const STATUTS_BLOQUANTS = ['EN_ATTENTE', 'EN_COURS_DE_TRAITEMENT', 'ACCEPTE', 'PROGRAMMATION_EN_COURS', 'EN_COURS', 'SUSPENDU', 'RAPPORT_SOUMIS'];

@Component({
  selector: 'app-stages',
  imports: [CommonModule, ReactiveFormsModule, FormsModule, DatePipe, RouterModule],
  templateUrl: './stages.html',
  styleUrl: './stages.css',
})
export class Stages implements OnInit {
  private readonly confirmService = inject(ConfirmService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toastService = inject(ToastService);

  readonly stepsCreate = [1, 2, 3, 4, 5];

  // Modal demande de stage
  showModal = false;
  etapeCreate: 1 | 2 | 3 | 4 | 5 = 1;

  // Popup d'avertissement sur les documents à légaliser, avant ouverture du formulaire
  showLegalisationPopup = false;

  // Modal détails d'une demande
  showDetailModal = false;
  selectedDemandeDetail: DemandeStage | null = null;

  // Modal rapport de stage
  showRapportModal = false;
  selectedStageId: number | null = null;
  selectedStageDomaine = '';

  // Modal renouvellement
  showRenouvellementModal = false;
  renouvellementStageId: number | null = null;
  conventionInfo: ConventionRenouvellement | null = null;
  isLoadingConvention = false;

  // Loading state
  isLoading = false;
  isSubmitting = false;
  isSubmittingRapport = false;
  isSubmittingRenouvellement = false;

  // Liste des demandes de stage
  mesDemandesStage: DemandeStage[] = [];

  // Filtre d'affichage de la liste
  activeFilter: 'tous' | 'en_cours' | 'rejetees' = 'tous';

  setFilter(filter: 'tous' | 'en_cours' | 'rejetees'): void {
    this.activeFilter = filter;
  }

  readonly ongletsFiltre: { cle: 'tous' | 'en_cours' | 'rejetees'; libelle: string }[] = [
    { cle: 'tous', libelle: 'Toutes' },
    { cle: 'en_cours', libelle: 'En cours' },
    { cle: 'rejetees', libelle: 'Rejetées' },
  ];

  /** Repère « Comment se déroule une demande de stage ? » (circuit validé le 2026-10-21) */
  readonly deroulementDemande = [
    { titre: 'Dépôt de la demande', texte: 'Toutes les pièces sont demandées au dépôt, en PDF (1 Mo maximum chacune).' },
    { titre: 'Examen par la direction', texte: 'La direction choisie vérifie vos pièces, puis approuve ou rejette la demande.' },
    { titre: 'Programmation', texte: 'Les ressources humaines préparent votre convention et fixent la date de début.' },
    { titre: 'Stage accepté', texte: 'La convention est jointe : vous pouvez la consulter et la télécharger ici.' },
    { titre: 'Fin du stage', texte: 'Soumettez votre rapport ; une fois validé, votre attestation est délivrée.' },
  ];

  private filtrerDemandes(filtre: 'tous' | 'en_cours' | 'rejetees'): DemandeStage[] {
    if (filtre === 'en_cours') {
      // « Prolongé » : stage initial expiré dont le renouvellement est en cours (statut calculé)
      return this.mesDemandesStage.filter(s => s.statusStage === 'EN_COURS' || s.statusStage === 'ACCEPTE' || s.statutAffiche === 'PROLONGE');
    }
    if (filtre === 'rejetees') {
      return this.mesDemandesStage.filter(s => s.statusStage === 'REJETE' || s.statusStage === 'ANNULE');
    }
    return this.mesDemandesStage;
  }

  get demandesFiltrees(): DemandeStage[] {
    return this.filtrerDemandes(this.activeFilter);
  }

  nombreDemandes(filtre: 'tous' | 'en_cours' | 'rejetees'): number {
    return this.filtrerDemandes(filtre).length;
  }

  // Formulaire de demande de stage
  demandeForm: FormGroup;

  // Formulaire de rapport
  rapportForm: FormGroup;

  // Formulaire de renouvellement
  renouvellementForm: FormGroup;

  // Fichier lettre de renouvellement
  lettreRenouvellementFile: FileInfo = { file: null, name: '', size: 0, error: '' };

  // Directions avec leurs services
  directions: {
    iddirection: number;
    nom: string;
    accronyme: string;
    services?: { idservice: number; accronyme: string; description: string }[];
  }[] = [];

  /** Services de la direction actuellement sélectionnée */
  get servicesForSelectedDirection(): { idservice: number; accronyme: string; description: string }[] {
    const dirId = this.demandeForm.get('direction_iddirection')?.value;
    if (!dirId) return [];
    const dir = this.directions.find(d => String(d.iddirection) === String(dirId));
    return dir?.services ?? [];
  }

  // Modal re-soumission renouvellement rejeté
  showResoumissionModal = false;
  stageForResoumission: DemandeStage | null = null;
  isSubmittingResoumission = false;
  resoumissionLettreFile: FileInfo = { file: null, name: '', size: 0, error: '' };

  // Demande de modification
  showDemandeModifModal = false;
  demandeModifType: 'SUSPENSION' | 'ANNULATION' = 'SUSPENSION';
  demandeModifForm = { motif: '', dateDebut: '', dateReprise: '' };
  lettreManuscriteFile: File | null = null;
  submittingDemandeModif = false;
  stageForDemandeModif: any = null;

  /** Getters pratiques pour les valeurs du formulaire */
  get typeStageVal(): string { return this.demandeForm.get('typeStage')?.value ?? ''; }
  get isPerfectionnement(): boolean { return this.typeStageVal === 'PERFECTIONNEMENT'; }

  // Fichiers pour demande de stage
  files: { [key: string]: FileInfo } = {
    cv: { file: null, name: '', size: 0, error: '' },
    cnib: { file: null, name: '', size: 0, error: '' },
    casierJudiciaire: { file: null, name: '', size: 0, error: '' },
    lettreMotivation: { file: null, name: '', size: 0, error: '' },
    lettreRecommandation: { file: null, name: '', size: 0, error: '' },
    dernierDiplome: { file: null, name: '', size: 0, error: '' },
  };

  // Fichier rapport
  rapportFile: FileInfo = { file: null, name: '', size: 0, error: '' };

  readonly MAX_FILE_SIZE = 1 * 1024 * 1024;
  readonly MAX_RAPPORT_SIZE = 5 * 1024 * 1024;

  private apiUrl = environment.apiUrl;

  // ── Calendrier date de début (uniquement le 1er du mois) ─────────────
  readonly moisLabels = [
    'Janvier','Février','Mars','Avril','Mai','Juin',
    'Juillet','Août','Septembre','Octobre','Novembre','Décembre'
  ];
  readonly JOURS_SEMAINE = ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'];

  showCalendar = false;
  calendarYear  = new Date().getFullYear();
  calendarMonth = new Date().getMonth(); // 0-based
  /** Position fixe du panneau calendrier (calculée depuis le bouton déclencheur) */
  calendarPos = { top: 0, left: 0, width: 280 };

  /** Titre affiché dans l'en-tête du calendrier */
  get calendarTitle(): string {
    return `${this.moisLabels[this.calendarMonth]} ${this.calendarYear}`;
  }

  /** Cellules du calendrier pour le mois en cours */
  get calendarDays(): Array<{ day: number | null; dateStr: string | null; isValid: boolean }> {
    const firstDayRaw = new Date(this.calendarYear, this.calendarMonth, 1).getDay(); // 0=dim
    const daysInMonth = new Date(this.calendarYear, this.calendarMonth + 1, 0).getDate();
    const premiere    = this.premierDebutPossible;

    const cells: Array<{ day: number | null; dateStr: string | null; isValid: boolean }> = [];

    // Décalage lundi-based (lundi = 0)
    const startOffset = (firstDayRaw === 0 ? 7 : firstDayRaw) - 1;
    for (let i = 0; i < startOffset; i++) {
      cells.push({ day: null, dateStr: null, isValid: false });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const mm      = String(this.calendarMonth + 1).padStart(2, '0');
      const dd      = String(d).padStart(2, '0');
      const dateStr = `${this.calendarYear}-${mm}-${dd}`;
      // Valide = 1er du mois seulement (le 15 est réservé aux agents RH), au moins un mois à l'avance
      const isValid = d === 1 && dateStr >= premiere;
      cells.push({ day: d, dateStr, isValid });
    }
    return cells;
  }

  /**
   * Première date possible : une demande se dépose au moins un mois à l'avance (même règle que le serveur,
   * limitesStage.util.js). Le 28 décembre → 1er février ; le 1er décembre → 1er janvier.
   */
  get premierDebutPossible(): string {
    const d = new Date();
    const p = new Date(d.getFullYear(), d.getMonth() + (d.getDate() === 1 ? 1 : 2), 1);
    return `${p.getFullYear()}-${String(p.getMonth() + 1).padStart(2, '0')}-01`;
  }

  /** Ouvre le calendrier sur le premier mois possible */
  private positionnerCalendrier(): void {
    const [annee, mois] = this.premierDebutPossible.split('-').map(Number);
    this.calendarYear = annee;
    this.calendarMonth = mois - 1;
  }

  /** Libellé de la date sélectionnée */
  get selectedDateDisplay(): string {
    return this.libelleDate(this.demandeForm.get('dateDebutSouhaitee')?.value);
  }

  libelleDate(val: string | null): string {
    if (!val) return '';
    const [y, m, d] = val.split('-');
    const jour = parseInt(d, 10);
    return `${jour === 1 ? '1er' : jour} ${this.moisLabels[parseInt(m, 10) - 1].toLowerCase()} ${y}`;
  }

  /** Peut-on reculer d'un mois ? (pas avant le premier mois possible) */
  get canGoPrev(): boolean {
    const [annee, mois] = this.premierDebutPossible.split('-').map(Number);
    return this.calendarYear * 12 + this.calendarMonth > annee * 12 + mois - 1;
  }

  /** Libellé affiché d'un niveau d'études (le code BAC_PRO s'affiche « BAC PRO »). */
  libelleNiveau(niveau: string | null): string {
    return niveau === 'BAC_PRO' ? 'BAC PRO' : (niveau || '');
  }

  // ─── Validation par étape ───────────────────────────────────────
  /** Étape 1 valide : type de stage + niveau renseignés */
  get etape1Valide(): boolean {
    return (
      this.demandeForm.get('typeStage')?.valid === true &&
      this.demandeForm.get('niveau')?.valid === true
    );
  }

  /** Étape 2 valide : direction + service + domaine */
  get etape2Valide(): boolean {
    return (
      this.demandeForm.get('direction_iddirection')?.valid === true &&
      this.demandeForm.get('service_idservice')?.valid === true &&
      this.demandeForm.get('domaineStage')?.valid === true
    );
  }

  /** Étape 3 valide : durée + date */
  get etape3Valide(): boolean {
    return (
      this.demandeForm.get('dureeStage')?.valid === true &&
      this.demandeForm.get('dateDebutSouhaitee')?.valid === true
    );
  }

  /**
   * Naviguer vers une étape : marque les champs de l'étape courante
   * comme touchés pour afficher les erreurs, et n'avance que si valide.
   */
  allerEtape(n: 1 | 2 | 3 | 4 | 5): void {
    // Validation à la montée uniquement
    if (n > this.etapeCreate) {
      if (this.etapeCreate === 1) {
        ['typeStage', 'niveau'].forEach(f =>
          this.demandeForm.get(f)?.markAsTouched()
        );
        if (!this.etape1Valide) { this.cdr.detectChanges(); return; }
      } else if (this.etapeCreate === 2) {
        ['direction_iddirection', 'service_idservice', 'domaineStage'].forEach(f =>
          this.demandeForm.get(f)?.markAsTouched()
        );
        if (!this.etape2Valide) { this.cdr.detectChanges(); return; }
      } else if (this.etapeCreate === 3) {
        ['dureeStage', 'dateDebutSouhaitee'].forEach(f =>
          this.demandeForm.get(f)?.markAsTouched()
        );
        if (!this.etape3Valide) { this.cdr.detectChanges(); return; }
      } else if (this.etapeCreate === 4) {
        if (!this.isFormValid()) {
          this.showToast('Veuillez remplir tous les champs obligatoires et joindre tous les documents requis', 'error');
          this.cdr.detectChanges();
          return;
        }
      }
    }
    this.etapeCreate = n;
    this.cdr.detectChanges();
  }

  allerEtapePrecedente(): void {
    if (this.etapeCreate > 1) this.allerEtape((this.etapeCreate - 1) as 1 | 2 | 3 | 4 | 5);
  }

  allerEtapeSuivante(): void {
    if (this.etapeCreate < 5) this.allerEtape((this.etapeCreate + 1) as 1 | 2 | 3 | 4 | 5);
  }

  /** Libellé du type de stage pour le récapitulatif */
  getTypeStageLabel(): string {
    return this.typeStageVal === 'SOUTENANCE' ? 'Soutenance (fin d\'études)' : 'Perfectionnement';
  }

  /** Libellé de la direction sélectionnée pour le récapitulatif */
  getDirectionLabel(): string {
    const dirId = this.demandeForm.get('direction_iddirection')?.value;
    const dir = this.directions.find(d => String(d.iddirection) === String(dirId));
    return dir ? `${dir.accronyme} — ${dir.nom}` : '—';
  }

  /** Libellé du service sélectionné pour le récapitulatif */
  getServiceLabel(): string {
    const svcId = this.demandeForm.get('service_idservice')?.value;
    const svc = this.servicesForSelectedDirection.find(s => String(s.idservice) === String(svcId));
    return svc ? `${svc.accronyme} — ${svc.description}` : '—';
  }

  /** Liste des documents joints pour le récapitulatif */
  get fichiersRecap(): { key: string; label: string; name: string }[] {
    return Object.keys(this.files)
      .filter(key => this.files[key].file)
      .map(key => ({ key, label: this.documentLabels[key] || key, name: this.files[key].name }));
  }

  /** Ouvre la lettre de renouvellement sélectionnée (avant envoi) */
  voirLettreRenouvellementLocale(): void {
    const file = this.lettreRenouvellementFile.file;
    if (!file) return;
    const url = URL.createObjectURL(file);
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  /** Ouvre dans un nouvel onglet un fichier sélectionné (avant envoi) pour que le candidat le vérifie */
  voirFichierLocal(key: string): void {
    const file = this.files[key]?.file;
    if (!file) return;
    const url = URL.createObjectURL(file);
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  /** Confirmation avant l'envoi définitif de la demande */
  async ouvrirConfirmationSoumission(): Promise<void> {
    if (!this.isFormValid()) {
      this.showToast('Veuillez remplir tous les champs obligatoires et joindre tous les documents requis', 'error');
      return;
    }
    const ok = await this.confirmService.demander({
      titre: 'Confirmer la soumission ?',
      message: "Vérifiez bien vos informations : elles ne pourront plus être modifiées après l'envoi.",
      confirmer: 'Envoyer ma demande',
    });
    if (ok) this.soumettreDemandeStage();
  }

  toggleCalendar(event: Event): void {
    event.stopPropagation();
    this.showCalendar = !this.showCalendar;
    if (this.showCalendar) {
      // Calculer la position du bouton dans le viewport pour positionner le calendrier en fixed
      const btn  = event.currentTarget as HTMLElement;
      const rect = btn.getBoundingClientRect();
      const calH = 320; // hauteur estimée du calendrier
      // Afficher au-dessus si pas assez de place en-dessous
      const spaceBelow = window.innerHeight - rect.bottom;
      if (spaceBelow < calH) {
        this.calendarPos = { top: rect.top - calH - 6, left: rect.left, width: rect.width };
      } else {
        this.calendarPos = { top: rect.bottom + 4, left: rect.left, width: rect.width };
      }
    }
    this.cdr.detectChanges();
  }

  prevCalendarMonth(): void {
    if (!this.canGoPrev) return;
    if (this.calendarMonth === 0) { this.calendarMonth = 11; this.calendarYear--; }
    else { this.calendarMonth--; }
    this.cdr.detectChanges();
  }

  nextCalendarMonth(): void {
    if (this.calendarMonth === 11) { this.calendarMonth = 0; this.calendarYear++; }
    else { this.calendarMonth++; }
    this.cdr.detectChanges();
  }

  selectCalendarDate(dateStr: string): void {
    this.demandeForm.get('dateDebutSouhaitee')?.setValue(dateStr);
    this.showCalendar = false;
    this.cdr.detectChanges();
  }

  constructor(
    private http: HttpClient,
    private fb: FormBuilder,
    private cdr: ChangeDetectorRef
  ) {
    this.demandeForm = this.fb.group({
      typeStage: ['', Validators.required],
      niveau: [''],
      direction_iddirection: ['', Validators.required],
      service_idservice: ['', Validators.required],
      domaineStage: ['', [Validators.required, Validators.minLength(3)]],
      dureeStage: ['', [Validators.required, Validators.min(1), Validators.max(6)]],
      dateDebutSouhaitee: ['', [Validators.required, this.dateDebutValidator]],
    });

    // Calendrier et date présélectionnée : première date possible
    this.positionnerCalendrier();
    this.demandeForm.get('dateDebutSouhaitee')?.setValue(this.premierDebutPossible, { emitEvent: false });

    this.rapportForm = this.fb.group({
      titreRapport: ['', [Validators.required, Validators.minLength(5)]],
      natureRapport: ['RAPPORT_STAGE'],
    });

    this.renouvellementForm = this.fb.group({
      dureeDemandee: ['', [Validators.required, Validators.min(1), Validators.max(12)]],
    });

    // Réinitialiser service ET domaine quand la direction change
    this.demandeForm.get('direction_iddirection')?.valueChanges.subscribe(() => {
      this.demandeForm.get('service_idservice')?.setValue('');
      this.demandeForm.get('domaineStage')?.setValue('');
      this.cdr.detectChanges();
    });

    // Observer les changements de typeStage pour valider niveau
    this.demandeForm.get('typeStage')?.valueChanges.subscribe(value => {
      const niveauControl = this.demandeForm.get('niveau');

      // Niveau requis pour tous les types de stage
      if (value === 'SOUTENANCE' || value === 'PERFECTIONNEMENT') {
        niveauControl?.setValidators(Validators.required);
        // BAC PRO n'existe que pour le stage de soutenance (fin d'études)
        if (value !== 'SOUTENANCE' && niveauControl?.value === 'BAC_PRO') niveauControl.setValue('');
      } else {
        niveauControl?.clearValidators();
        niveauControl?.setValue('');
      }

      // Réinitialiser le dernier diplôme si on quitte PERFECTIONNEMENT
      if (value !== 'PERFECTIONNEMENT') {
        this.files['dernierDiplome'] = { file: null, name: '', size: 0, error: '' };
      }

      niveauControl?.updateValueAndValidity();
      this.cdr.detectChanges();
    });

  }

  ngOnInit(): void {
    this.loadMesDemandesStage();
    this.loadDirections();
  }

  private loadDirections(): void {
    this.http.get<any>(`${this.apiUrl}/stages/directions`).subscribe({
      next: (res) => {
        if (res.success) {
          this.directions = res.data;
        }
        this.cdr.detectChanges(); // indispensable en mode zoneless
      },
      error: (err) => {
        console.error('Erreur chargement directions:', err);
        this.cdr.detectChanges();
      },
    });
  }

  /**
   * Vérifie si le candidat a un stage actif qui bloque une nouvelle demande
   */
  get stageActifExistant(): DemandeStage | undefined {
    // Autorisation de l'admin : un rapport en évaluation (attestation pas encore délivrée) ne bloque plus
    const autorise = !!this.eligibilite?.derogation;
    return this.mesDemandesStage.find(s => STATUTS_BLOQUANTS.includes(s.statusStage) && !(autorise && s.statusStage === 'RAPPORT_SOUMIS'));
  }

  /**
   * Vérifie si le candidat a une demande rejetée non encore corrigée.
   * Tant qu'elle existe, il doit remplacer les documents non conformes et
   * resoumettre cette demande plutôt que d'en créer une nouvelle.
   */
  get stageRejeteExistant(): DemandeStage | undefined {
    return this.mesDemandesStage.find(s => s.statusStage === 'REJETE');
  }

  /**
   * Charger les demandes de stage du candidat
   */
  /** Éligibilité à une nouvelle demande (repos obligatoire, services fermés) — GET /candidat/eligibilite-stage */
  eligibilite: {
    peutDeposer: boolean; raison: string | null; message: string | null; dateDisponible: string | null;
    /** Autorisation exceptionnelle de l'admin */
    derogation?: { expiresAt: string; leverLimites: boolean } | null;
  } | null = null;

  loadMesDemandesStage(): void {
    this.isLoading = true;
    // Ensemble : le bouton « Nouvelle demande » dépend des deux réponses. L'éligibilité seule ne bloque jamais la page.
    forkJoin({
      eligibilite: this.http.get<any>(`${this.apiUrl}/candidat/eligibilite-stage`).pipe(catchError(() => of(null))),
      response: this.http.get<any>(`${this.apiUrl}/candidat/mes-demandes-stage`),
    }).subscribe({
      next: ({ eligibilite, response }) => {
        this.eligibilite = eligibilite?.data || null;
        if (response.success) {
          this.mesDemandesStage = response.data;
        }
        this.isLoading = false;
        // Bouton « Nouvelle demande de stage » du tableau de bord : /dashboard/candidat/stages?nouvelle=1.
        // Ouvert AVANT detectChanges, pour que la fenêtre parte dans le même cycle d'affichage (sinon NG0100).
        if (this.route.snapshot.queryParamMap.get('nouvelle') === '1') {
          this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
          this.ouvrirModal();
        }
        this.cdr.detectChanges();
      },
      error: (error) => {
        console.error('Erreur:', error);
        this.isLoading = false;
        this.cdr.detectChanges();
      }
    });
  }

  /**
   * Ouvrir le modal de demande de stage
   */
  ouvrirModal(): void {
    if (this.stageActifExistant) {
      const messages: { [key: string]: string } = {
        EN_ATTENTE: 'Vous avez déjà une demande en attente.',
        EN_COURS_DE_TRAITEMENT: 'Vous avez déjà une demande en cours de traitement.',
        ACCEPTE: 'Vous avez déjà un stage accepté.',
        EN_COURS: 'Vous avez déjà un stage en cours.',
        RAPPORT_SOUMIS: 'Votre rapport de stage est en cours d\'évaluation.',
      };
      const msg = messages[this.stageActifExistant.statusStage] || 'Vous avez déjà un stage actif.';
      this.showToast(msg + ' Vous ne pouvez pas soumettre une nouvelle demande.', 'error');
      return;
    }
    // Une demande rejetée doit d'abord être corrigée (remplacer les documents non
    // conformes puis resoumettre) — on ne permet pas de créer une demande vierge en parallèle.
    if (this.stageRejeteExistant && !this.eligibilite?.derogation) {
      this.showToast('Votre demande a été rejetée. Remplacez les documents non conformes puis resoumettez-la.', 'error');
      this.ouvrirDetail(this.stageRejeteExistant);
      return;
    }
    // Repos obligatoire après le dernier stage : on l'explique au lieu d'ouvrir un formulaire qui serait refusé
    if (this.eligibilite?.raison === 'PAUSE' && this.eligibilite.dateDisponible) {
      const date = new Date(`${this.eligibilite.dateDisponible}T00:00:00`).toLocaleDateString('fr-FR');
      this.showToast(`${this.eligibilite.message} Nouvelle demande possible à partir du ${date}.`, 'error');
      return;
    }
    this.showLegalisationPopup = true;
  }

  /**
   * Fermer l'avertissement de légalisation sans ouvrir le formulaire
   */
  fermerLegalisationPopup(): void {
    this.showLegalisationPopup = false;
  }

  /**
   * Le candidat confirme avoir légalisé ses documents : ouvrir le formulaire
   */
  confirmerLegalisationEtOuvrirFormulaire(): void {
    this.showLegalisationPopup = false;
    this.etapeCreate = 1;
    this.showModal = true;
    this.resetForm();
  }

  /**
   * Fermer le modal
   */
  fermerModal(): void {
    this.showModal = false;
    this.etapeCreate = 1;
  }

  /**
   * Ouvrir le modal de rapport
   */
  ouvrirRapportModal(stageId: number, domaine: string): void {
    this.selectedStageId = stageId;
    this.selectedStageDomaine = domaine;
    this.rapportForm.reset();
    this.rapportForm.patchValue({ natureRapport: 'RAPPORT_STAGE' });
    this.rapportFile = { file: null, name: '', size: 0, error: '' };
    this.showRapportModal = true;
  }

  /**
   * Fermer le modal de rapport
   */
  fermerRapportModal(): void {
    this.showRapportModal = false;
    this.selectedStageId = null;
    this.selectedStageDomaine = '';
  }

  /**
   * Ouvrir le modal de renouvellement et charger les infos de convention
   */
  ouvrirRenouvellementModal(stageId: number): void {
    this.renouvellementStageId = stageId;
    this.conventionInfo = null;
    this.isLoadingConvention = true;
    this.lettreRenouvellementFile = { file: null, name: '', size: 0, error: '' };
    this.renouvellementForm.reset();
    this.showRenouvellementModal = true;
    this.cdr.detectChanges();

    // Charger les infos depuis le backend
    this.http.get<any>(`${this.apiUrl}/candidat/stages/${stageId}/convention-renouvellement`).subscribe({
      next: (response) => {
        if (response.success) {
          this.conventionInfo = response.data;
          // Pré-remplir la durée avec la durée initiale du stage
          if (response.data.stage?.dureeStage) {
            this.renouvellementForm.patchValue({ dureeDemandee: response.data.stage.dureeStage });
          }
        }
        this.isLoadingConvention = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        const msg = err.error?.message || 'Erreur lors du chargement des informations';
        this.showToast(msg, 'error');
        this.isLoadingConvention = false;
        this.showRenouvellementModal = false;
        this.cdr.detectChanges();
      }
    });
  }

  /** Popup « Autre direction » : le renouvellement reste dans la même direction, une autre direction = nouvelle demande */
  showAutreDirectionInfo = false;

  /**
   * Fermer le modal de renouvellement
   */
  fermerRenouvellementModal(): void {
    this.showRenouvellementModal = false;
    this.showAutreDirectionInfo = false;
    this.renouvellementStageId = null;
    this.conventionInfo = null;
    this.lettreRenouvellementFile = { file: null, name: '', size: 0, error: '' };
    this.renouvellementForm.reset();
  }

  /**
   * Afficher un toast
   */
  showToast(message: string, type: 'success' | 'error'): void {
    this.toastService.afficher(type, message);
  }

  /**
   * Gérer la sélection d'un fichier (PDF uniquement)
   */
  onFileSelect(event: Event, fieldName: string): void {
    event.stopPropagation();
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];

    if (!file) {
      this.files[fieldName] = { file: null, name: '', size: 0, error: '' };
      return;
    }

    // Vérifier la taille
    if (file.size > this.MAX_FILE_SIZE) {
      this.files[fieldName] = {
        file: null,
        name: file.name,
        size: file.size,
        error: 'Le fichier dépasse la taille maximale de 1 Mo'
      };
      input.value = '';
      return;
    }

    // Vérifier le type (PDF uniquement)
    if (file.type !== 'application/pdf') {
      this.files[fieldName] = {
        file: null,
        name: file.name,
        size: file.size,
        error: 'Seuls les fichiers PDF sont autorisés'
      };
      input.value = '';
      return;
    }

    this.files[fieldName] = {
      file: file,
      name: file.name,
      size: file.size,
      error: ''
    };
    this.cdr.detectChanges();
  }

  /**
   * Gérer la sélection du fichier rapport
   */
  onRapportFileSelect(event: Event): void {
    event.stopPropagation();
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];

    if (!file) {
      this.rapportFile = { file: null, name: '', size: 0, error: '' };
      return;
    }

    // Vérifier la taille (5 MB max pour rapport)
    if (file.size > this.MAX_RAPPORT_SIZE) {
      this.rapportFile = {
        file: null,
        name: file.name,
        size: file.size,
        error: 'Le fichier dépasse la taille maximale de 5 Mo'
      };
      input.value = '';
      return;
    }

    // Vérifier le type (PDF uniquement)
    if (file.type !== 'application/pdf') {
      this.rapportFile = {
        file: null,
        name: file.name,
        size: file.size,
        error: 'Seuls les fichiers PDF sont autorisés'
      };
      input.value = '';
      return;
    }

    this.rapportFile = {
      file: file,
      name: file.name,
      size: file.size,
      error: ''
    };
    this.cdr.detectChanges();
  }

  /**
   * Gérer la sélection de la lettre de renouvellement
   */
  onLettreRenouvellementSelect(event: Event): void {
    event.stopPropagation();
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];

    if (!file) {
      this.lettreRenouvellementFile = { file: null, name: '', size: 0, error: '' };
      return;
    }

    if (file.size > this.MAX_RAPPORT_SIZE) {
      this.lettreRenouvellementFile = {
        file: null, name: file.name, size: file.size,
        error: 'Le fichier dépasse la taille maximale de 5 Mo'
      };
      input.value = '';
      return;
    }

    if (file.type !== 'application/pdf') {
      this.lettreRenouvellementFile = {
        file: null, name: file.name, size: file.size,
        error: 'Seuls les fichiers PDF sont autorisés'
      };
      input.value = '';
      return;
    }

    this.lettreRenouvellementFile = { file, name: file.name, size: file.size, error: '' };
    this.cdr.detectChanges();
  }

  /**
   * Supprimer un fichier
   */
  removeFile(fieldName: string): void {
    this.files[fieldName] = { file: null, name: '', size: 0, error: '' };
    this.cdr.detectChanges();
  }

  /**
   * Supprimer le fichier rapport
   */
  removeRapportFile(): void {
    this.rapportFile = { file: null, name: '', size: 0, error: '' };
    this.cdr.detectChanges();
  }

  /**
   * Supprimer la lettre de renouvellement
   */
  removeLettreRenouvellement(): void {
    this.lettreRenouvellementFile = { file: null, name: '', size: 0, error: '' };
    this.cdr.detectChanges();
  }

  /**
   * Formater la taille du fichier
   */
  formatFileSize(bytes: number): string {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  /**
   * Vérifier si le formulaire est valide selon les règles métier :
   * - Université PUBLIC → seulement lettre de recommandation requise
   * - Université PRIVE  → tous les documents selon le type de stage
   */
  isFormValid(): boolean {
    if (!this.demandeForm.valid) return false;

    // Aucune erreur sur les fichiers
    for (const key of Object.keys(this.files)) {
      if (this.files[key].error) return false;
    }

    // Documents communs toujours obligatoires
    if (!this.files['cv'].file) return false;
    if (!this.files['cnib'].file) return false;
    if (!this.files['casierJudiciaire'].file) return false;
    if (!this.files['lettreMotivation'].file) return false;

    // Lettre de recommandation : SOUTENANCE uniquement (pas pour le perfectionnement)
    if (!this.isPerfectionnement && !this.files['lettreRecommandation'].file) return false;

    // Dernier diplôme : toujours obligatoire (soutenance et perfectionnement)
    if (!this.files['dernierDiplome'].file) return false;

    return true;
  }

  /**
   * Vérifier si le formulaire rapport est valide
   */
  isRapportFormValid(): boolean {
    if (!this.rapportForm.valid) return false;
    if (!this.rapportFile.file) return false;
    if (this.rapportFile.error) return false;
    return true;
  }

  /**
   * Vérifier si le formulaire de renouvellement est valide
   */
  isRenouvellementFormValid(): boolean {
    if (!this.renouvellementForm.valid) return false;
    if (!this.lettreRenouvellementFile.file) return false;
    if (this.lettreRenouvellementFile.error) return false;
    return true;
  }

  /**
   * Réinitialiser le formulaire
   */
  resetForm(): void {
    this.positionnerCalendrier();
    this.demandeForm.reset({
      direction_iddirection: '',
      service_idservice: '',
      domaineStage: '',
    });
    Object.keys(this.files).forEach(key => {
      this.files[key] = { file: null, name: '', size: 0, error: '' };
    });
  }

  /**
   * Soumettre la demande de stage
   */
  soumettreDemandeStage(): void {
    if (!this.isFormValid()) {
      this.showToast('Veuillez remplir tous les champs obligatoires et joindre tous les documents requis', 'error');
      return;
    }

    this.isSubmitting = true;

    // Créer le FormData
    const formData = new FormData();
    formData.append('typeStage', this.typeStageVal);
    formData.append('direction_iddirection', this.demandeForm.get('direction_iddirection')?.value);
    formData.append('service_idservice', this.demandeForm.get('service_idservice')?.value);
    formData.append('domaineStage', this.demandeForm.get('domaineStage')?.value);
    formData.append('dureeStage', this.demandeForm.get('dureeStage')?.value);
    formData.append('dateDebutSouhaitee', this.demandeForm.get('dateDebutSouhaitee')?.value);

    // Niveau requis pour SOUTENANCE et PERFECTIONNEMENT
    if (this.typeStageVal === 'SOUTENANCE' || this.typeStageVal === 'PERFECTIONNEMENT') {
      formData.append('niveau', this.demandeForm.get('niveau')?.value);
    }

    // Ajouter tous les fichiers disponibles
    Object.keys(this.files).forEach(key => {
      if (this.files[key].file) {
        formData.append(key, this.files[key].file as File);
      }
    });

    this.http.post<any>(`${this.apiUrl}/candidat/demande-stage`, formData).subscribe({
      next: (response) => {
        if (response.success) {
          this.showToast('Votre demande de stage a été soumise avec succès !', 'success');
          this.fermerModal();
          this.loadMesDemandesStage();
        }
        this.isSubmitting = false;
        this.cdr.detectChanges();
      },
      error: (error) => {
        console.error('Erreur:', error);
        this.showToast(error.error?.message || 'Erreur lors de la soumission de la demande', 'error');
        this.isSubmitting = false;
        this.cdr.detectChanges();
      }
    });
  }

  /**
   * Soumettre le rapport de stage
   */
  async soumettreRapportStage(): Promise<void> {
    if (!this.isRapportFormValid() || !this.selectedStageId) {
      this.showToast('Veuillez remplir tous les champs obligatoires et joindre le rapport', 'error');
      return;
    }

    if (!(await this.confirmService.demander({ titre: 'Envoyer le rapport', message: 'Votre rapport de stage sera envoyé. Vérifiez qu\'il s\'agit de la bonne version.', confirmer: 'Envoyer' }))) return;
    this.isSubmittingRapport = true;

    const formData = new FormData();
    formData.append('titreRapport', this.rapportForm.get('titreRapport')?.value);
    formData.append('natureRapport', this.rapportForm.get('natureRapport')?.value);
    formData.append('rapportPdf', this.rapportFile.file as File);

    this.http.post<any>(`${this.apiUrl}/candidat/stages/${this.selectedStageId}/rapport`, formData).subscribe({
      next: (response) => {
        if (response.success) {
          this.showToast('Votre rapport de stage a été soumis avec succès !', 'success');
          this.fermerRapportModal();
          this.loadMesDemandesStage();
        }
        this.isSubmittingRapport = false;
        this.cdr.detectChanges();
      },
      error: (error) => {
        console.error('Erreur:', error);
        this.showToast(error.error?.message || 'Erreur lors de la soumission du rapport', 'error');
        this.isSubmittingRapport = false;
        this.cdr.detectChanges();
      }
    });
  }

  /**
   * Soumettre la demande de renouvellement
   */
  async soumettreRenouvellement(): Promise<void> {
    if (!this.isRenouvellementFormValid() || !this.renouvellementStageId) {
      this.showToast('Veuillez renseigner la durée et joindre la lettre de demande (PDF)', 'error');
      return;
    }

    if (!(await this.confirmService.demander({ titre: 'Demander le renouvellement', message: 'Votre demande de renouvellement sera envoyée pour traitement.', confirmer: 'Envoyer' }))) return;
    this.isSubmittingRenouvellement = true;

    const formData = new FormData();
    formData.append('dureeDemandee', this.renouvellementForm.get('dureeDemandee')?.value);
    formData.append('lettreRenouvellement', this.lettreRenouvellementFile.file as File);

    this.http.post<any>(
      `${this.apiUrl}/candidat/stages/${this.renouvellementStageId}/renouvellement`,
      formData
    ).subscribe({
      next: (response) => {
        if (response.success) {
          this.showToast('Demande de renouvellement soumise avec succès ! La convention du renouvellement sera jointe par l\'administration.', 'success');
          this.fermerRenouvellementModal();
          this.loadMesDemandesStage();
        }
        this.isSubmittingRenouvellement = false;
        this.cdr.detectChanges();
      },
      error: (error) => {
        console.error('Erreur:', error);
        this.showToast(error.error?.message || 'Erreur lors de la demande de renouvellement', 'error');
        this.isSubmittingRenouvellement = false;
        this.cdr.detectChanges();
      }
    });
  }

  /**
   * Retourne la classe CSS pour le badge de statut
   */
  getStatusClass(status: string): string {
    return classesStatut(status, 'bordureCouleur');
  }

  /** Pastille sans bordure des cartes de la liste */
  classesPastille(status: string): string {
    return classesStatut(status, 'pastille');
  }

  /** Statut du renouvellement lié, tel qu'affiché sur la carte (rapport soumis = renouvellement terminé) */
  statutRenouvellement(demande: DemandeStage): string {
    const statut = demande.renouvellement?.statusRenouvellement || '';
    return statut === 'RAPPORT_SOUMIS' ? 'TERMINE' : statut;
  }

  /**
   * Retourne le libellé du statut
   */
  getStatusLabel(status: string): string {
    const labels: { [key: string]: string } = {
      'EN_ATTENTE': 'En attente',
      'EN_COURS_DE_TRAITEMENT': 'En traitement',
      'ACCEPTE': 'Accepté',
      'REJETE': 'Rejeté',
      'EN_COURS': 'En cours',
      'TERMINE': 'Terminé',
      'RAPPORT_SOUMIS': 'Rapport soumis',
      'EXPIRE': 'Expiré',
      'PROLONGE': 'Prolongé',
      'PROGRAMMATION_EN_COURS': 'En cours de programmation',
      'SUSPENDU': 'Suspendu',
      'ANNULE': 'Annulé',
    };
    return labels[status] || status;
  }

  /**
   * Ouvrir le modal de soumission de rapport
   */
  soumettreRapport(stageId: number): void {
    const stage = this.mesDemandesStage.find(s => s.idstage === stageId);
    if (stage) {
      this.ouvrirRapportModal(stageId, stage.domaineStage);
    }
  }

  /**
   * Voir ou télécharger la convention de stage
   * @param stageId  identifiant du stage
   * @param mode     'voir' → ouvre dans un nouvel onglet | 'telecharger' → force le téléchargement
   */
  accederConvention(stageId: number, mode: 'voir' | 'telecharger'): void {
    this.http.get(`${this.apiUrl}/stages/${stageId}/convention`, {
      responseType: 'blob'
    }).subscribe({
      next: (blob) => {
        const pdfBlob = new Blob([blob], { type: 'application/pdf' });
        const url = window.URL.createObjectURL(pdfBlob);

        if (mode === 'voir') {
          // Ouvrir dans un nouvel onglet
          const nouvelOnglet = window.open(url, '_blank');
          if (nouvelOnglet) {
            setTimeout(() => window.URL.revokeObjectURL(url), 10000);
            this.showToast('Convention ouverte dans un nouvel onglet', 'success');
          } else {
            this.showToast('Impossible d\'ouvrir un nouvel onglet. Vérifiez vos paramètres de popup.', 'error');
            window.URL.revokeObjectURL(url);
          }
        } else {
          // Forcer le téléchargement
          const a = document.createElement('a');
          a.style.display = 'none';
          a.href = url;
          a.download = `convention_stage_${stageId}.pdf`;
          document.body.appendChild(a);
          a.click();
          setTimeout(() => {
            document.body.removeChild(a);
            window.URL.revokeObjectURL(url);
          }, 500);
          this.showToast('Téléchargement de la convention lancé', 'success');
        }
      },
      error: (error) => {
        console.error('Erreur:', error);
        this.showToast('Erreur lors du chargement de la convention', 'error');
      }
    });
  }

  accederDocumentRenouvellement(idrenouvellement: number, type: 'lettre' | 'convention', mode: 'voir' | 'telecharger'): void {
    const url = `${this.apiUrl}/candidat/renouvellements/${idrenouvellement}/${type}`;
    this.http.get(url, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const pdfBlob = new Blob([blob], { type: 'application/pdf' });
        const objectUrl = window.URL.createObjectURL(pdfBlob);
        const label = type === 'lettre' ? 'lettre_renouvellement' : 'convention_renouvellement';
        if (mode === 'voir') {
          const tab = window.open(objectUrl, '_blank');
          if (tab) {
            setTimeout(() => window.URL.revokeObjectURL(objectUrl), 10000);
          } else {
            this.showToast('Impossible d\'ouvrir un nouvel onglet', 'error');
            window.URL.revokeObjectURL(objectUrl);
          }
        } else {
          const a = document.createElement('a');
          a.style.display = 'none';
          a.href = objectUrl;
          a.download = `${label}_${idrenouvellement}.pdf`;
          document.body.appendChild(a);
          a.click();
          setTimeout(() => { document.body.removeChild(a); window.URL.revokeObjectURL(objectUrl); }, 500);
          this.showToast('Téléchargement lancé', 'success');
        }
      },
      error: () => {
        this.showToast('Erreur lors du chargement du document', 'error');
      },
    });
  }

  /** Stage actuellement sélectionné pour le modal de renouvellement */
  get stageRenouvellementEnCours(): DemandeStage | null {
    if (!this.renouvellementStageId) return null;
    return this.mesDemandesStage.find(s => s.idstage === this.renouvellementStageId) || null;
  }

  /**
   * Vérifier si le renouvellement est possible :
   * - EN_COURS : dans les deux semaines précédant la fin
   * - TERMINE / EXPIRE : si une autorisation admin active existe
   */
  /** Suspension approuvée et pas encore reprise, ou annulation approuvée */
  modificationBloquante(stage: DemandeStage): boolean {
    const d = stage.decisionModif;
    return !!d && d.status === 'APPROUVEE' && (d.type === 'ANNULATION' || !d.reprise);
  }

  peutRenouveler(stage: DemandeStage): boolean {
    // Bloquer si ce stage a déjà un renouvellement (quel que soit son statut) : la suite de la chaîne
    // se demande depuis ce renouvellement ; un rejet se gère via « Re-soumettre ».
    // (`renouvellement` décrit la demande DONT ce stage est issu, pas un renouvellement de ce stage.)
    if (stage.dejaRenouvele) return false;
    // Suspension approuvée non reprise, ou annulation approuvée : pas de renouvellement (contrôlé aussi par le serveur)
    if (this.modificationBloquante(stage)) return false;

    // Cas TERMINE / EXPIRE : autorisation admin requise
    if (stage.statusStage === 'TERMINE' || stage.statusStage === 'EXPIRE') {
      if (!stage.autorisationRenouvellement) return false;
      return new Date(stage.autorisationRenouvellement.expiresAt) > new Date();
    }

    // Cas EN_COURS : fenêtre de deux semaines avant la fin (aligné sur DELAI_RENOUVELLEMENT_JOURS backend)
    if (stage.statusStage !== 'EN_COURS' || !stage.dateFinEffective) {
      return false;
    }
    const dateFin = new Date(stage.dateFinEffective);
    dateFin.setHours(0, 0, 0, 0);
    const aujourdhui = new Date();
    aujourdhui.setHours(0, 0, 0, 0);
    const debutFenetre = new Date(dateFin);
    debutFenetre.setDate(debutFenetre.getDate() - 14);

    return aujourdhui >= debutFenetre && aujourdhui <= dateFin;
  }

  /**
   * Calculer les jours restants avant la fin du stage
   */
  /**
   * Validator : la date de début doit être le 1er du mois
   */
  dateDebutValidator(control: AbstractControl): ValidationErrors | null {
    if (!control.value) return null;
    const jour = new Date(control.value).getUTCDate();
    return jour === 1 ? null : { jourInvalide: true };
  }

  /** Stage accepté (convention jointe) qui n'a pas encore commencé : message au candidat */
  getMessageDebutStage(dateDebutEffective: string): string {
    const debut = new Date(dateDebutEffective);
    debut.setHours(0, 0, 0, 0);
    const aujourdhui = new Date();
    aujourdhui.setHours(0, 0, 0, 0);
    const jours = Math.round((debut.getTime() - aujourdhui.getTime()) / (1000 * 60 * 60 * 24));
    if (jours <= 0) return "Votre stage commence aujourd'hui";
    return jours === 1 ? 'Votre stage commence demain' : `Votre stage commence dans ${jours} jours`;
  }

  getJoursRestants(dateFinEffective: string): number {
    const dateFin = new Date(dateFinEffective);
    const aujourdhui = new Date();
    const diff = dateFin.getTime() - aujourdhui.getTime();
    return Math.ceil(diff / (1000 * 60 * 60 * 24));
  }

  /**
   * Ouvrir le modal de renouvellement
   */
  demanderRenouvellement(stageId: number): void {
    this.ouvrirRenouvellementModal(stageId);
  }

  /**
   * Ouvrir le modal de détails d'une demande
   */
  ouvrirDetail(demande: DemandeStage): void {
    this.selectedDemandeDetail = demande;
    this.showDetailModal = true;
  }

  /**
   * Fermer le modal de détails
   */
  fermerDetail(): void {
    this.showDetailModal = false;
    this.selectedDemandeDetail = null;
    this.annulerChangementType();
    this.annulerChangementDirection();
  }

  // ── Correction de la direction et du service (avant l'approbation, mêmes règles que le type) ──
  changementDirectionOuvert = false;
  nouvelleDirectionId = '';
  nouveauServiceId = '';
  changementDirectionEnCours = false;

  /** Direction et service : corrigeables avant l'approbation, et sur une demande rejetée (avant la re-soumission) */
  peutChangerDirection(d: DemandeStage | null): boolean {
    return !!d && !d.stage_parent_idstage && ['EN_ATTENTE', 'EN_COURS_DE_TRAITEMENT', 'REJETE'].includes(d.statusStage);
  }

  /** Libellé « SIGLE — Nom » de la direction d'une demande */
  libelleDirection(id: number | null | undefined): string {
    const dir = this.directions.find(d => d.iddirection === Number(id));
    return dir ? `${dir.accronyme} — ${dir.nom}` : '—';
  }

  /** Libellé du service d'une demande (cherché dans toutes les directions) */
  libelleService(id: number | null | undefined): string {
    for (const dir of this.directions) {
      const svc = dir.services?.find(s => s.idservice === Number(id));
      if (svc) return `${svc.accronyme} — ${svc.description}`;
    }
    return '—';
  }

  /** Services de la direction choisie dans la correction */
  get servicesNouvelleDirection(): { idservice: number; accronyme: string; description: string }[] {
    return this.directions.find(d => String(d.iddirection) === String(this.nouvelleDirectionId))?.services ?? [];
  }

  /** Depuis la carte de la liste : ouvre le détail avec la correction de la direction déjà affichée */
  ouvrirCorrectionDirection(demande: DemandeStage): void {
    this.ouvrirDetail(demande);
    this.ouvrirChangementDirection();
    this.cdr.detectChanges();
  }

  ouvrirChangementDirection(): void {
    const d = this.selectedDemandeDetail;
    if (!d) return;
    this.nouvelleDirectionId = d.direction_iddirection ? String(d.direction_iddirection) : '';
    this.nouveauServiceId = d.service_idservice ? String(d.service_idservice) : '';
    this.changementDirectionOuvert = true;
  }

  onNouvelleDirection(): void {
    // Le service choisi doit appartenir à la nouvelle direction
    if (!this.servicesNouvelleDirection.some(s => String(s.idservice) === this.nouveauServiceId)) {
      this.nouveauServiceId = '';
    }
  }

  annulerChangementDirection(): void {
    this.changementDirectionOuvert = false;
    this.nouvelleDirectionId = '';
    this.nouveauServiceId = '';
  }

  async enregistrerChangementDirection(): Promise<void> {
    const d = this.selectedDemandeDetail;
    if (!d || this.changementDirectionEnCours) return;
    if (!this.nouvelleDirectionId) { this.showToast('Choisissez une direction', 'error'); return; }
    if (!this.nouveauServiceId) { this.showToast('Choisissez un service', 'error'); return; }
    if (Number(this.nouvelleDirectionId) === d.direction_iddirection && Number(this.nouveauServiceId) === d.service_idservice) {
      this.showToast('Vous n\'avez rien changé', 'error');
      return;
    }
    const ok = await this.confirmService.demander({
      titre: 'Modifier la direction et le service',
      message: `Votre demande sera envoyée à : ${this.libelleDirection(Number(this.nouvelleDirectionId))}, service ${this.libelleService(Number(this.nouveauServiceId))}.`,
      detail: 'Les agents de la direction concernée seront prévenus. Le statut de votre demande ne change pas.',
      confirmer: 'Modifier',
    });
    if (!ok) return;

    this.changementDirectionEnCours = true;
    this.http.put<any>(`${this.apiUrl}/candidat/stages/${d.idstage}/direction`, {
      direction_iddirection: Number(this.nouvelleDirectionId),
      service_idservice: Number(this.nouveauServiceId),
    }).subscribe({
      next: (res) => {
        Object.assign(d, res.data);
        this.changementDirectionEnCours = false;
        this.annulerChangementDirection();
        this.showToast('La direction et le service de votre demande ont été modifiés', 'success');
        this.loadMesDemandesStage();
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.changementDirectionEnCours = false;
        this.showToast(err.error?.message || 'La modification a échoué', 'error');
        this.cdr.detectChanges();
      },
    });
  }

  // ── Changement de type (soutenance ↔ perfectionnement), avant l'approbation ──
  readonly NIVEAUX_PAR_TYPE: Record<string, { value: string; label: string }[]> = {
    SOUTENANCE: [
      { value: 'BAC_PRO', label: 'BAC PRO' }, { value: 'LICENCE', label: 'Licence' },
      { value: 'MASTER', label: 'Master' }, { value: 'DOCTORAT', label: 'Doctorat' },
    ],
    PERFECTIONNEMENT: [
      { value: 'CAP', label: 'CAP' }, { value: 'BEPC', label: 'BEPC' }, { value: 'BEP', label: 'BEP' },
      { value: 'BAC', label: 'BAC' }, { value: 'LICENCE', label: 'Licence' },
      { value: 'MASTER', label: 'Master' }, { value: 'DOCTORAT', label: 'Doctorat' },
    ],
  };
  changementTypeOuvert = false;
  nouveauType = '';
  nouveauNiveau = '';
  lettreRecoChangement: { file: File | null; name: string; error: string } = { file: null, name: '', error: '' };
  changementTypeEnCours = false;

  /** Le type ne se modifie que sur une demande initiale pas encore approuvée. */
  peutChangerType(d: DemandeStage | null): boolean {
    return !!d && !d.stage_parent_idstage && ['EN_ATTENTE', 'EN_COURS_DE_TRAITEMENT'].includes(d.statusStage);
  }

  /** Vers la soutenance, la lettre de recommandation est demandée si le dossier n'en a pas. */
  get lettreRecoRequise(): boolean {
    return this.nouveauType === 'SOUTENANCE' && !this.selectedDemandeDetail?.aLettreRecommandation;
  }

  ouvrirChangementType(): void {
    const d = this.selectedDemandeDetail;
    if (!d) return;
    this.nouveauType = d.typeStage === 'SOUTENANCE' ? 'PERFECTIONNEMENT' : 'SOUTENANCE';
    const niveaux = this.NIVEAUX_PAR_TYPE[this.nouveauType].map(n => n.value);
    this.nouveauNiveau = d.niveau && niveaux.includes(d.niveau) ? d.niveau : '';
    this.lettreRecoChangement = { file: null, name: '', error: '' };
    this.changementTypeOuvert = true;
  }

  annulerChangementType(): void {
    this.changementTypeOuvert = false;
    this.nouveauType = '';
    this.nouveauNiveau = '';
    this.lettreRecoChangement = { file: null, name: '', error: '' };
  }

  onLettreRecoChangement(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf') {
      this.lettreRecoChangement = { file: null, name: '', error: 'Seuls les fichiers PDF sont acceptés' };
    } else if (file.size > this.MAX_FILE_SIZE) {
      this.lettreRecoChangement = { file: null, name: '', error: 'Le fichier ne doit pas dépasser 1 Mo' };
    } else {
      this.lettreRecoChangement = { file, name: file.name, error: '' };
    }
    input.value = '';
    this.cdr.detectChanges();
  }

  async enregistrerChangementType(): Promise<void> {
    const d = this.selectedDemandeDetail;
    if (!d || this.changementTypeEnCours) return;
    if (!this.nouveauNiveau) { this.showToast('Choisissez votre niveau d\'études', 'error'); return; }
    if (this.lettreRecoRequise && !this.lettreRecoChangement.file) {
      this.showToast('Joignez votre lettre de recommandation', 'error');
      return;
    }
    const libelle = this.nouveauType === 'SOUTENANCE' ? 'soutenance (fin d\'études)' : 'perfectionnement';
    const ok = await this.confirmService.demander({
      titre: 'Changer le type de la demande',
      message: `Votre demande passera en stage de ${libelle}.`,
      detail: 'Les agents de la direction seront prévenus du changement.',
      confirmer: 'Changer le type',
    });
    if (!ok) return;

    const formData = new FormData();
    formData.append('typeStage', this.nouveauType);
    formData.append('niveau', this.nouveauNiveau);
    if (this.nouveauType === 'SOUTENANCE' && this.lettreRecoChangement.file) {
      formData.append('lettreRecommandation', this.lettreRecoChangement.file);
    }
    this.changementTypeEnCours = true;
    this.http.put<any>(`${this.apiUrl}/candidat/stages/${d.idstage}/type`, formData).subscribe({
      next: (res) => {
        Object.assign(d, res.data);
        this.changementTypeEnCours = false;
        this.annulerChangementType();
        this.showToast('Le type de votre demande a été modifié', 'success');
        this.loadMesDemandesStage();
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.changementTypeEnCours = false;
        this.showToast(err.error?.message || 'Le changement de type a échoué', 'error');
        this.cdr.detectChanges();
      },
    });
  }

  // ── Remplacement des documents non conformes (après rejet) ──────────────
  documentLabels: Record<string, string> = {
    cv: 'CV daté et signé',
    cnib: 'CNIB',
    casierJudiciaire: 'Casier judiciaire',
    lettreMotivation: 'Demande de stage signée',
    lettreRecommandation: 'Lettre de recommandation',
    dernierDiplome: 'Dernier diplôme légalisé',
    lettreMotivationRenouvellement: 'Lettre de demande de renouvellement',
  };
  remplacementEnCours: Record<string, boolean> = {};

  /** Liste des documents que le candidat a joints à sa demande (non-vides) */
  getCandidatDocsDetail(demande: DemandeStage): { type: string; label: string; filename: string }[] {
    const map: { type: string; filenameKey: keyof DemandeStage }[] = [
      { type: 'cv', filenameKey: 'cv_filename' },
      { type: 'cnib', filenameKey: 'cnib_filename' },
      { type: 'casierJudiciaire', filenameKey: 'casierJudiciaire_filename' },
      { type: 'lettreMotivation', filenameKey: 'lettreMotivation_filename' },
      { type: 'lettreRecommandation', filenameKey: 'lettreRecommandation_filename' },
      { type: 'dernierDiplome', filenameKey: 'dernierDiplome_filename' },
    ];
    const docs: { type: string; label: string; filename: string }[] = [];
    for (const m of map) {
      const filename = demande[m.filenameKey] as string | null;
      if (filename) docs.push({ type: m.type, label: this.documentLabels[m.type] || m.type, filename });
    }
    return docs;
  }

  /** Voir ou télécharger un document joint à la demande de stage */
  accederDocumentCandidat(stageId: number, type: string, filename: string, mode: 'voir' | 'telecharger'): void {
    this.http.get(`${this.apiUrl}/stages/${stageId}/documents/${type}`, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const pdfBlob = new Blob([blob], { type: 'application/pdf' });
        const url = window.URL.createObjectURL(pdfBlob);
        if (mode === 'voir') {
          const nouvelOnglet = window.open(url, '_blank');
          if (nouvelOnglet) {
            setTimeout(() => window.URL.revokeObjectURL(url), 10000);
          } else {
            this.showToast('Impossible d\'ouvrir un nouvel onglet. Vérifiez vos paramètres de popup.', 'error');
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
      },
      error: () => this.showToast('Impossible de charger ce document', 'error'),
    });
  }

  /** Convertit le JSON brut `documentsRejetes` en tableau de clés */
  parseDocumentsRejetes(raw: string | null | undefined): string[] {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  /** Remplacer un document signalé comme non conforme */
  async remplacerDocument(demande: DemandeStage, type: string, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] || null;
    if (!file) return;
    if (file.type !== 'application/pdf') {
      this.showToast('Seuls les fichiers PDF sont acceptés.', 'error');
      input.value = '';
      return;
    }
    if (file.size > 1 * 1024 * 1024) {
      this.showToast('Le fichier ne doit pas dépasser 1 Mo.', 'error');
      input.value = '';
      return;
    }

    const key = `${demande.idstage}_${type}`;
    if (!(await this.confirmService.demander({ titre: 'Remplacer le document', message: 'Le document actuel sera remplacé par le nouveau fichier.', confirmer: 'Remplacer' }))) return;
    this.remplacementEnCours[key] = true;

    const formData = new FormData();
    formData.append('document', file, file.name);

    this.http.put<any>(`${this.apiUrl}/stages/${demande.idstage}/documents/${type}`, formData).subscribe({
      next: (res) => {
        if (res.success) {
          demande.documentsRejetes = res.data.documentsRejetes;
          this.showToast('Document remplacé avec succès.', 'success');
        }
        this.remplacementEnCours[key] = false;
        input.value = '';
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.showToast(err.error?.message || 'Erreur lors du remplacement du document', 'error');
        this.remplacementEnCours[key] = false;
        input.value = '';
        this.cdr.detectChanges();
      }
    });
  }

  /** Resoumettre la demande après remplacement de tous les documents non conformes */
  async resoumettreDemande(demande: DemandeStage): Promise<void> {
    if (this.parseDocumentsRejetes(demande.documentsRejetes).length > 0) return;

    if (!(await this.confirmService.demander({ titre: 'Soumettre à nouveau', message: 'Votre demande de stage sera de nouveau envoyée pour traitement.', confirmer: 'Soumettre' }))) return;
    this.http.put<any>(`${this.apiUrl}/stages/${demande.idstage}/resoumettre`, {}).subscribe({
      next: (res) => {
        if (res.success) {
          this.showToast('Votre demande a été resoumise avec succès.', 'success');
          this.fermerDetail();
          this.loadMesDemandesStage();
        }
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.showToast(err.error?.message || 'Erreur lors de la resoumission', 'error');
        this.cdr.detectChanges();
      }
    });
  }

  // ── Re-soumission renouvellement rejeté ────────────────────────────────────

  ouvrirResoumissionModal(stage: DemandeStage): void {
    this.stageForResoumission = stage;
    this.resoumissionLettreFile = { file: null, name: '', size: 0, error: '' };
    this.showResoumissionModal = true;
    this.cdr.detectChanges();
  }

  fermerResoumissionModal(): void {
    this.showResoumissionModal = false;
    this.stageForResoumission = null;
    this.resoumissionLettreFile = { file: null, name: '', size: 0, error: '' };
  }

  onResoumissionLettreSelect(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) { this.resoumissionLettreFile = { file: null, name: '', size: 0, error: '' }; return; }
    if (file.type !== 'application/pdf') {
      this.resoumissionLettreFile = { file: null, name: file.name, size: file.size, error: 'Seuls les fichiers PDF sont autorisés' };
      input.value = ''; return;
    }
    if (file.size > this.MAX_RAPPORT_SIZE) {
      this.resoumissionLettreFile = { file: null, name: file.name, size: file.size, error: 'Le fichier dépasse 5 Mo' };
      input.value = ''; return;
    }
    this.resoumissionLettreFile = { file, name: file.name, size: file.size, error: '' };
    this.cdr.detectChanges();
  }

  get resoumissionValide(): boolean {
    const r = this.stageForResoumission?.renouvellement;
    if (!r) return false;
    if (r.lettreNonConforme && !this.resoumissionLettreFile.file) return false;
    if (this.resoumissionLettreFile.error) return false;
    return true;
  }

  async soumettreResoumission(): Promise<void> {
    if (!this.stageForResoumission?.renouvellement || !this.resoumissionValide) return;
    const idrenouvellement = this.stageForResoumission.renouvellement.idrenouvellement;
    if (!(await this.confirmService.demander({ titre: 'Soumettre à nouveau', message: 'Votre demande de renouvellement sera de nouveau envoyée pour traitement.', confirmer: 'Soumettre' }))) return;
    this.isSubmittingResoumission = true;

    const formData = new FormData();
    if (this.resoumissionLettreFile.file) {
      formData.append('lettreRenouvellement', this.resoumissionLettreFile.file, this.resoumissionLettreFile.name);
    }

    this.http.put<any>(`${this.apiUrl}/candidat/renouvellements/${idrenouvellement}/ressoumettre`, formData).subscribe({
      next: (res) => {
        if (res.success) {
          this.showToast('Votre demande de renouvellement a été re-soumise avec succès.', 'success');
          this.fermerResoumissionModal();
          this.loadMesDemandesStage();
        }
        this.isSubmittingResoumission = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.showToast(err.error?.message || 'Erreur lors de la re-soumission', 'error');
        this.isSubmittingResoumission = false;
        this.cdr.detectChanges();
      }
    });
  }

  /**
   * Ouvrir le modal de demande de modification (suspension/annulation)
   */
  ouvrirDemandeModif(stage: any, type: 'SUSPENSION' | 'ANNULATION'): void {
    this.stageForDemandeModif = stage;
    this.demandeModifType = type;
    this.demandeModifForm = { motif: '', dateDebut: '', dateReprise: '' };
    this.lettreManuscriteFile = null;
    this.showDemandeModifModal = true;
  }

  /** Sélection de la demande manuscrite (PDF uniquement) */
  onDemandeModifFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] || null;
    if (file && file.type !== 'application/pdf') {
      this.showToast('Seuls les fichiers PDF sont acceptés.', 'error');
      input.value = '';
      return;
    }
    if (file && file.size > 1 * 1024 * 1024) {
      this.showToast('Le fichier ne doit pas dépasser 1 Mo.', 'error');
      input.value = '';
      return;
    }
    this.lettreManuscriteFile = file;
  }

  /** Le formulaire de demande de modification est-il valide ? */
  get demandeModifValide(): boolean {
    return this.demandeModifForm.motif.trim().length >= 10
      && !!this.demandeModifForm.dateDebut
      && this.demandeModifForm.dateDebut >= this.aujourdhuiModif
      && (this.demandeModifType !== 'SUSPENSION'
        || (!!this.demandeModifForm.dateReprise && this.demandeModifForm.dateReprise > this.demandeModifForm.dateDebut))
      && !!this.lettreManuscriteFile;
  }

  /** Date du jour (AAAA-MM-JJ) : une suspension / annulation ne commence pas dans le passé */
  get aujourdhuiModif(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /** Jours de suspension demandés (la fin du stage sera reportée d'autant) */
  get joursSuspensionDemandes(): number {
    const { dateDebut, dateReprise } = this.demandeModifForm;
    if (!dateDebut || !dateReprise) return 0;
    return Math.max(0, Math.round((new Date(dateReprise).getTime() - new Date(dateDebut).getTime()) / 86400000));
  }

  /**
   * Soumettre la demande de modification (multipart : date + 2 fichiers)
   */
  async soumettreDemandeModif(): Promise<void> {
    if (!this.stageForDemandeModif || !this.demandeModifValide) return;
    if (!(await this.confirmService.demander({ titre: 'Envoyer la demande', message: 'Votre demande sera envoyée à la DRH, qui pourra retenir d\'autres dates.', confirmer: 'Envoyer' }))) return;
    this.submittingDemandeModif = true;

    const formData = new FormData();
    formData.append('type', this.demandeModifType);
    formData.append('motif', this.demandeModifForm.motif);
    formData.append('dateDebut', this.demandeModifForm.dateDebut);
    if (this.demandeModifType === 'SUSPENSION') formData.append('dateReprise', this.demandeModifForm.dateReprise);
    formData.append('lettreManuscrite', this.lettreManuscriteFile!, this.lettreManuscriteFile!.name);

    this.http.post<any>(`${this.apiUrl}/stages/${this.stageForDemandeModif.idstage}/demandes-modification`, formData).subscribe({
      next: (res) => {
        if (res.success) {
          this.showDemandeModifModal = false;
          const libelle = this.demandeModifType === 'SUSPENSION'
            ? 'Votre demande de suspension est en cours de traitement.'
            : 'Votre demande d\'annulation est en cours de traitement.';
          this.showToast(libelle, 'success');
          this.loadMesDemandesStage();
        }
        this.submittingDemandeModif = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.showToast(err.error?.message || 'Erreur lors de la soumission', 'error');
        this.submittingDemandeModif = false;
        this.cdr.detectChanges();
      }
    });
  }

  // ── Annulation d'une demande de modification (suspension/annulation) en attente ──
  annulingDemandeModif: Record<number, boolean> = {};

  async annulerDemandeModif(demande: DemandeStage): Promise<void> {
    if (!demande.demandeModifEnCours) return;
    const demandeId = demande.demandeModifEnCours.id;
    if (!(await this.confirmService.demander({ titre: 'Annuler la demande', message: 'Votre demande de modification sera annulée.', confirmer: 'Annuler la demande', danger: true }))) return;
    this.annulingDemandeModif[demandeId] = true;
    this.cdr.detectChanges();

    this.http.put<any>(`${this.apiUrl}/stages/demandes-modification/${demandeId}/annuler`, {}).subscribe({
      next: (res) => {
        if (res.success) {
          this.showToast('Demande retirée avec succès.', 'success');
          this.loadMesDemandesStage();
        }
        delete this.annulingDemandeModif[demandeId];
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.showToast(err.error?.message || 'Erreur lors du retrait de la demande', 'error');
        delete this.annulingDemandeModif[demandeId];
        this.cdr.detectChanges();
      }
    });
  }
}
