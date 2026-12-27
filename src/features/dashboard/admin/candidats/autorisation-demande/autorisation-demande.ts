import { Component, effect, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { finalize } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { ConfirmService } from '../../../../../core/services/confirm.service';
import { ToastService } from '../../../../../core/services/toast.service';
import { EligibiliteStage } from '../../../../../shared/components/eligibilite-stage/eligibilite-stage';

interface SituationDemande {
  eligibilite: EligibiliteStage;
  autorisable: boolean;
  autorisation: {
    leverLimites: boolean; motif: string | null; autoriseParNom: string | null; expiresAt: string; createdDate: string;
  } | null;
}

/**
 * Fiche d'un candidat (admin) : peut-il déposer une nouvelle demande de stage, et sinon l'y autoriser
 * exceptionnellement — pause obligatoire, rapport en évaluation et, au choix, limites de 6 mois.
 */
@Component({
  selector: 'app-autorisation-demande',
  imports: [DatePipe, FormsModule],
  templateUrl: './autorisation-demande.html',
})
export class AutorisationDemande {
  private readonly http = inject(HttpClient);
  private readonly confirmService = inject(ConfirmService);
  private readonly toastService = inject(ToastService);

  readonly candidatId = input.required<number>();
  readonly nomCandidat = input.required<string>();

  readonly situation = signal<SituationDemande | null>(null);
  readonly erreur = signal(false);
  readonly formulaire = signal(false);
  readonly envoi = signal(false);
  readonly leverLimites = signal(false);
  readonly motif = signal('');

  constructor() {
    effect(() => this.charger(this.candidatId()));
  }

  private url(id = this.candidatId()): string {
    return `${environment.apiUrl}/admin/candidats/${id}/autorisation-demande`;
  }

  charger(id: number): void {
    this.situation.set(null);
    this.erreur.set(false);
    this.formulaire.set(false);
    this.http.get<{ data: SituationDemande }>(this.url(id)).subscribe({
      next: (res) => this.situation.set(res.data),
      error: () => this.erreur.set(true),
    });
  }

  ouvrirFormulaire(): void {
    // Candidat déjà libre de déposer : l'autorisation ne sert qu'à lever les limites de durée
    this.leverLimites.set(!!this.situation()?.eligibilite.peutDeposer);
    this.motif.set('');
    this.formulaire.set(true);
  }

  async autoriser(): Promise<void> {
    const ok = await this.confirmService.demander({
      titre: 'Autoriser une nouvelle demande de stage',
      message: this.leverLimites()
        ? 'Le candidat pourra déposer une demande pendant 30 jours, sans pause ni limite de 6 mois.'
        : 'Le candidat pourra déposer une demande pendant 30 jours, sans attendre. Les limites de 6 mois restent appliquées.',
      detail: this.nomCandidat(),
      confirmer: 'Autoriser',
    });
    if (!ok) return;
    this.envoi.set(true);
    this.http.post(this.url(), { leverLimites: this.leverLimites(), motif: this.motif() })
      .pipe(finalize(() => this.envoi.set(false)))
      .subscribe({
        next: () => {
          this.toastService.succes('Autorisation accordée', 'Le candidat est prévenu et peut déposer sa demande.');
          this.charger(this.candidatId());
        },
        error: (err) => this.toastService.erreur('Autorisation refusée', err.error?.message || 'Une erreur est survenue'),
      });
  }

  async retirer(): Promise<void> {
    const ok = await this.confirmService.demander({
      titre: 'Retirer l\'autorisation',
      message: 'Les règles habituelles s\'appliqueront de nouveau à ce candidat.',
      detail: this.nomCandidat(),
      confirmer: 'Retirer',
      danger: true,
    });
    if (!ok) return;
    this.envoi.set(true);
    this.http.delete(this.url())
      .pipe(finalize(() => this.envoi.set(false)))
      .subscribe({
        next: () => {
          this.toastService.succes('Autorisation retirée', 'Les règles habituelles s\'appliquent de nouveau.');
          this.charger(this.candidatId());
        },
        error: (err) => this.toastService.erreur('Erreur', err.error?.message || 'Une erreur est survenue'),
      });
  }
}
