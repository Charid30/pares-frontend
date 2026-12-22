import { CommonModule, DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, ChangeDetectorRef, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { environment } from '../../../../environments/environment';
import { ConfirmService } from '../../../../core/services/confirm.service';
import { classesStatut } from '../../../../core/constants/statuts';

interface StageInfo {
  idstage: number;
  domaine: string;
  type: string;
  dateDebut: string | null;
  dateFin: string | null;
  status?: string;
}

interface MesRenouvellement {
  idrenouvellement: number;
  statusRenouvellement: string;
  motifRefus: string | null;
  dureeDemandee: number | null;
  dateRenouvellement: string;
  createdBy: string | null;
  lastModifiedBy: string | null;
  lastModifiedDate: string | null;
  lettreNonConforme: boolean | null;
  lettreMotivationFilename: string | null;
  /** Convention du renouvellement, jointe par l'agent/admin sur le nouveau stage */
  conventionFilename: string | null;
  stageActuel: StageInfo | null;
  stageNouveau: StageInfo | null;
}

type StatusRenouv = 'EN_ATTENTE' | 'EN_COURS_DE_TRAITEMENT' | 'PROGRAMMATION_EN_COURS' | 'ACCEPTE' | 'REJETE' | 'EN_COURS' | 'EXPIRE' | 'TERMINE' | 'RAPPORT_SOUMIS';

@Component({
  selector: 'app-mes-renouvellements',
  imports: [CommonModule, DatePipe, RouterLink],
  templateUrl: './mes-renouvellements.html',
})
export class MesRenouvellements implements OnInit {
  private readonly confirmService = inject(ConfirmService);
  renouvellements: MesRenouvellement[] = [];
  loading = true;
  error: string | null = null;

  // Onglets de filtre (même principe que « Mes stages »)
  activeFilter: 'tous' | 'en_cours' | 'rejetes' = 'tous';

  // Modal détail
  selectedDetail: MesRenouvellement | null = null;

  // Re-soumission modal
  showResoumissionModal = false;
  resoumissionTarget: MesRenouvellement | null = null;
  resoumissionLettreFile: File | null = null;
  resoumissionSubmitting = false;
  resoumissionError: string | null = null;
  resoumissionSuccess = false;

  private api = environment.apiUrl;

  constructor(private http: HttpClient, private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.loading = true;
    this.error = null;
    this.http.get<{ success: boolean; data: MesRenouvellement[] }>(`${this.api}/candidat/renouvellements`, { withCredentials: true })
      .subscribe({
        next: (res) => {
          this.renouvellements = res.data || [];
          this.loading = false;
          this.cdr.detectChanges();
        },
        error: () => {
          this.error = 'Impossible de charger vos renouvellements.';
          this.loading = false;
          this.cdr.detectChanges();
        }
      });
  }

  setFilter(f: 'tous' | 'en_cours' | 'rejetes'): void {
    this.activeFilter = f;
  }

  readonly ongletsFiltre: { cle: 'tous' | 'en_cours' | 'rejetes'; libelle: string }[] = [
    { cle: 'tous', libelle: 'Tous' },
    { cle: 'en_cours', libelle: 'En cours' },
    { cle: 'rejetes', libelle: 'Rejetés' },
  ];

  /** Repère « Comment se déroule un renouvellement ? » (circuit validé le 2026-10-21) */
  readonly deroulementRenouvellement = [
    { titre: 'Demande', texte: 'Dans les deux dernières semaines de votre stage, depuis « Mes stages » : seule votre lettre est demandée.' },
    { titre: 'Examen par la direction', texte: 'Votre direction approuve ou rejette la demande ; sans réponse sous 48 heures, elle est approuvée automatiquement.' },
    { titre: 'Programmation', texte: 'Les ressources humaines préparent la convention du renouvellement.' },
    { titre: 'Prolongation', texte: 'Convention jointe : votre stage continue dès le lendemain de sa date de fin.' },
  ];

  private filtrerRenouvellements(filtre: 'tous' | 'en_cours' | 'rejetes'): MesRenouvellement[] {
    if (filtre === 'en_cours') {
      return this.renouvellements.filter(r =>
        ['EN_ATTENTE', 'EN_COURS_DE_TRAITEMENT', 'PROGRAMMATION_EN_COURS', 'ACCEPTE', 'EN_COURS'].includes(r.statusRenouvellement));
    }
    if (filtre === 'rejetes') {
      return this.renouvellements.filter(r => r.statusRenouvellement === 'REJETE');
    }
    return this.renouvellements;
  }

  get renouvellementsFiltres(): MesRenouvellement[] {
    return this.filtrerRenouvellements(this.activeFilter);
  }

  nombreRenouvellements(filtre: 'tous' | 'en_cours' | 'rejetes'): number {
    return this.filtrerRenouvellements(filtre).length;
  }

  ouvrirDetail(r: MesRenouvellement): void {
    this.selectedDetail = r;
  }

  fermerDetail(): void {
    this.selectedDetail = null;
  }

  // ─── Re-soumission ───────────────────────────────────────

  ouvrirResoumission(r: MesRenouvellement): void {
    this.resoumissionTarget = r;
    this.resoumissionLettreFile = null;
    this.resoumissionError = null;
    this.resoumissionSuccess = false;
    this.showResoumissionModal = true;
  }

  fermerResoumission(): void {
    if (this.resoumissionSubmitting) return;
    this.showResoumissionModal = false;
    this.resoumissionTarget = null;
  }

  onLettreChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.resoumissionLettreFile = input.files?.[0] ?? null;
  }

  async soumettreDossier(): Promise<void> {
    if (!this.resoumissionTarget) return;
    const r = this.resoumissionTarget;

    // La lettre est le seul document fourni par le candidat (la convention est jointe par l'agent/admin)
    if (r.lettreNonConforme && !this.resoumissionLettreFile) {
      this.resoumissionError = 'Vous devez fournir une nouvelle lettre de motivation (signalée non conforme).';
      return;
    }

    const fd = new FormData();
    if (!(await this.confirmService.demander({ titre: 'Soumettre à nouveau', message: 'Votre demande de renouvellement sera de nouveau envoyée pour traitement.', confirmer: 'Soumettre' }))) return;
    if (this.resoumissionLettreFile) fd.append('lettreRenouvellement', this.resoumissionLettreFile);

    this.resoumissionSubmitting = true;
    this.resoumissionError = null;

    this.http.put<{ success: boolean }>(
      `${this.api}/candidat/renouvellements/${r.idrenouvellement}/ressoumettre`,
      fd,
      { withCredentials: true }
    ).subscribe({
      next: () => {
        this.resoumissionSubmitting = false;
        this.resoumissionSuccess = true;
        setTimeout(() => {
          this.fermerResoumission();
          this.charger();
        }, 1500);
      },
      error: (err) => {
        this.resoumissionSubmitting = false;
        this.resoumissionError = err.error?.message || 'Erreur lors de la re-soumission.';
        this.cdr.detectChanges();
      }
    });
  }

  // ─── Téléchargements ─────────────────────────────────────

  // Via HttpClient (et non window.open) pour que l'intercepteur ajoute le jeton JWT
  telechargerLettre(id: number): void {
    this.ouvrirPdf(`${this.api}/candidat/renouvellements/${id}/lettre`, 'Impossible de charger la lettre.');
  }

  telechargerConvention(id: number): void {
    this.ouvrirPdf(`${this.api}/candidat/renouvellements/${id}/convention`, 'Impossible de charger la convention.');
  }

  private ouvrirPdf(url: string, messageErreur: string): void {
    this.http.get(url, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const objectUrl = window.URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
        window.open(objectUrl, '_blank');
        setTimeout(() => window.URL.revokeObjectURL(objectUrl), 60000);
      },
      error: () => {
        this.error = messageErreur;
        this.cdr.detectChanges();
      },
    });
  }

  // ─── Statuts ─────────────────────────────────────────────

  getStatutBadge(status: string): string {
    return classesStatut(status, 'bordureCouleur');
  }

  getStatutLabel(status: string): string {
    const map: Record<string, string> = {
      EN_ATTENTE:             'En attente',
      EN_COURS_DE_TRAITEMENT: 'En traitement',
      PROGRAMMATION_EN_COURS: 'En cours de programmation',
      ACCEPTE:                'Accepté',
      EN_COURS:               'En cours',
      EXPIRE:                 'Expiré',
      TERMINE:                'Terminé',
      RAPPORT_SOUMIS:         'Rapport soumis',
      REJETE:                 'Rejeté',
    };
    return map[status] ?? status;
  }

  /** Pastille sans bordure des cartes de la liste */
  classesPastille(status: string): string {
    return classesStatut(status, 'pastille');
  }

  private readonly STEP_ORDER = ['EN_ATTENTE', 'PROGRAMMATION_EN_COURS', 'ACCEPTE', 'EN_COURS', 'TERMINE', 'RAPPORT_SOUMIS'];

  isStepReached(current: string, step: string): boolean {
    if (current === 'REJETE') return false;
    // « En traitement » est une sous-étape de « Soumis » (avant approbation)
    const normalise = current === 'RAPPORT_SOUMIS' ? 'TERMINE' : current === 'EN_COURS_DE_TRAITEMENT' ? 'EN_ATTENTE' : current;
    const ci = this.STEP_ORDER.indexOf(normalise);
    const si = this.STEP_ORDER.indexOf(step);
    return si !== -1 && ci !== -1 && si <= ci;
  }
}
