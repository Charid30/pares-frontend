import { Component, ChangeDetectorRef, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { Subscription, filter } from 'rxjs';
import { environment } from '../../../environments/environment';

/** Réponse de GET /candidat/eligibilite-stage */
export interface EligibiliteStage {
  peutDeposer: boolean;
  raison: 'STAGE_ACTIF' | 'PAUSE' | null;
  message: string | null;
  dateDisponible: string | null;
  servicesFermes: { idservice: number; nom: string }[];
  anneeEnCours: { annee: number; moisFaits: number; moisRestants: number };
  /** Autorisation exceptionnelle de l'admin (pause et rapport en évaluation levés) */
  derogation?: { expiresAt: string; leverLimites: boolean } | null;
}

const CLE_REPLIE = 'pares.eligibiliteStage.replie';

/**
 * Avis flottant de l'espace candidat (2026-12-04) : explique pourquoi une nouvelle demande de stage est
 * impossible (repos obligatoire après un stage) et à partir de quand. Rappelle aussi les services fermés
 * (6 mois atteints) et les mois restants dans l'année. Recalculé à chaque changement de page.
 */
@Component({
  selector: 'app-eligibilite-stage',
  imports: [CommonModule, DatePipe, RouterModule],
  template: `
    <div *ngIf="visible" class="fixed bottom-4 left-4 z-40 max-w-[calc(100vw-2rem)] sm:max-w-sm print:hidden">
      <!-- Pastille repliée -->
      <button *ngIf="replie" type="button" (click)="basculer()"
        class="flex items-center gap-2 pl-3 pr-4 min-h-[44px] rounded-full bg-amber-500 text-white text-xs font-semibold shadow-lg
               [@media(hover:hover)]:hover:bg-amber-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c0392b]"
        [attr.aria-label]="'Nouvelle demande de stage possible le ' + (info!.dateDisponible | date:'dd/MM/yyyy')">
        <svg class="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/>
        </svg>
        <span>Nouvelle demande le {{ info!.dateDisponible | date:'dd/MM/yyyy' }}</span>
      </button>

      <!-- Carte dépliée -->
      <div *ngIf="!replie" role="status" class="bg-white rounded-2xl shadow-2xl border border-amber-200 overflow-hidden">
        <div class="flex items-start gap-3 px-4 py-3 bg-amber-50 border-b border-amber-100">
          <svg class="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/>
          </svg>
          <div class="flex-1 min-w-0">
            <p class="text-xs font-bold text-amber-900">Nouvelle demande de stage impossible pour le moment</p>
            <p class="text-xs text-amber-800 mt-0.5">
              Possible à partir du <span class="font-bold">{{ info!.dateDisponible | date:'dd/MM/yyyy' }}</span>
            </p>
          </div>
          <button type="button" (click)="basculer()" aria-label="Réduire"
            class="p-1.5 -m-1 rounded-lg text-amber-700 [@media(hover:hover)]:hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c0392b]">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/>
            </svg>
          </button>
        </div>
        <div class="px-4 py-3 space-y-2 text-xs text-gray-700">
          <p>{{ info!.message }}</p>
          <p *ngIf="info!.servicesFermes.length">
            Services où vous avez déjà fait 6 mois (fermés) :
            <span class="font-semibold">{{ nomsServicesFermes }}</span>.
          </p>
          <p class="text-gray-500">
            Rappel : 6 mois de stage au plus par service, et 6 mois au plus par année.
            En {{ info!.anneeEnCours.annee }}, il vous reste {{ info!.anneeEnCours.moisRestants }} mois.
          </p>
        </div>
      </div>
    </div>
  `,
})
export class EligibiliteStageComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly cdr = inject(ChangeDetectorRef);
  private abonnement?: Subscription;

  info: EligibiliteStage | null = null;
  replie = false;

  /** L'avis ne s'affiche que pendant le repos obligatoire (les autres blocages sont visibles dans « Mes stages »). */
  get visible(): boolean {
    return !!this.info && !this.info.peutDeposer && this.info.raison === 'PAUSE' && !!this.info.dateDisponible;
  }

  get nomsServicesFermes(): string {
    return (this.info?.servicesFermes || []).map(s => s.nom).join(', ');
  }

  ngOnInit(): void {
    try { this.replie = sessionStorage.getItem(CLE_REPLIE) === '1'; } catch { /* stockage indisponible */ }
    this.charger();
    this.abonnement = this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(() => this.charger());
  }

  ngOnDestroy(): void {
    this.abonnement?.unsubscribe();
  }

  basculer(): void {
    this.replie = !this.replie;
    try { sessionStorage.setItem(CLE_REPLIE, this.replie ? '1' : '0'); } catch { /* stockage indisponible */ }
  }

  private charger(): void {
    this.http.get<{ success: boolean; data: EligibiliteStage }>(`${environment.apiUrl}/candidat/eligibilite-stage`).subscribe({
      next: (res) => { this.info = res.data; this.cdr.detectChanges(); },
      error: () => { this.info = null; this.cdr.detectChanges(); },
    });
  }
}
