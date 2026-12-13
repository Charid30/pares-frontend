// Rapport de programmation des stagiaires (modèle de la DRH, 2026-12-13) : par mois, direction et genre,
// téléchargé en Excel ou en PDF (GET /stages/rapport-programmation). Ouvert depuis le menu « Exporter »
// de l'écran Stages (admin) et depuis « Stage (Vue globale) » (agents RH).
import { ChangeDetectorRef, Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ToastService } from '../../../core/services/toast.service';

type Format = 'xlsx' | 'pdf';

@Component({
  selector: 'app-rapport-programmation',
  imports: [FormsModule],
  template: `
    @if (ouvert) {
      <div class="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50" role="dialog" aria-modal="true"
           aria-labelledby="rapport-programmation-titre" (click)="fermer.emit()">
        <div class="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden" (click)="$event.stopPropagation()">
          <div class="px-5 py-4 flex items-center justify-between" style="background: linear-gradient(135deg, #c0392b, #96281b)">
            <h3 id="rapport-programmation-titre" class="text-base font-bold text-white">Rapport de programmation</h3>
            <button type="button" (click)="fermer.emit()" class="text-white/80 hover:text-white" aria-label="Fermer">
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
              </svg>
            </button>
          </div>

          <div class="p-5 space-y-4">
            <p class="text-sm text-gray-600">
              Stagiaires programmés par mois, par direction et par genre, avec les annulations, les suspensions
              et les demandes en attente de programmation.
            </p>
            <ul class="text-xs text-gray-500 list-disc pl-4 space-y-0.5">
              <li>Programmé : convention jointe, compté au mois du début du stage.</li>
              <li>En attente de programmation : demande approuvée, sans convention.</li>
              <li>Demandes de stage seulement (les renouvellements ne sont pas recomptés).</li>
            </ul>

            <div>
              <label for="rapport-programmation-annee" class="block text-xs font-semibold text-gray-700 mb-1">Année</label>
              <select id="rapport-programmation-annee" [(ngModel)]="annee"
                      class="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#c0392b]">
                @for (a of annees; track a) { <option [ngValue]="a">{{ a }}</option> }
              </select>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <button type="button" (click)="telecharger('xlsx')" [disabled]="enCours !== null"
                      class="flex items-center justify-center gap-2 py-2 px-3 min-h-[44px] lg:min-h-[36px] text-xs font-semibold text-white rounded-xl bg-[#c0392b] [@media(hover:hover)]:hover:bg-[#96281b] disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#c0392b] focus-visible:ring-offset-2">
                {{ enCours === 'xlsx' ? 'Préparation…' : 'Télécharger Excel' }}
              </button>
              <button type="button" (click)="telecharger('pdf')" [disabled]="enCours !== null"
                      class="flex items-center justify-center gap-2 py-2 px-3 min-h-[44px] lg:min-h-[36px] text-xs font-semibold rounded-xl border border-[#c0392b] text-[#c0392b] bg-white [@media(hover:hover)]:hover:bg-red-50 disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#c0392b] focus-visible:ring-offset-2">
                {{ enCours === 'pdf' ? 'Préparation…' : 'Télécharger PDF' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    }
  `,
})
export class RapportProgrammation {
  @Input() ouvert = false;
  @Output() fermer = new EventEmitter<void>();

  private http = inject(HttpClient);
  private toast = inject(ToastService);
  private cdr = inject(ChangeDetectorRef);

  private readonly anneeCourante = new Date().getFullYear();
  // L'année suivante est proposée : les conventions de janvier sont jointes dès décembre
  readonly annees = Array.from({ length: this.anneeCourante + 1 - 2024 + 1 }, (_, i) => this.anneeCourante + 1 - i);
  annee = this.anneeCourante;
  enCours: Format | null = null;

  async telecharger(format: Format): Promise<void> {
    this.enCours = format;
    try {
      const blob = await firstValueFrom(this.http.get(`${environment.apiUrl}/stages/rapport-programmation`, {
        params: { annee: this.annee, format }, responseType: 'blob',
      }));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `programmation_stagiaires_${this.annee}.${format}`;
      a.click();
      URL.revokeObjectURL(a.href);
      this.toast.succes('Rapport de programmation', `Fichier ${format === 'pdf' ? 'PDF' : 'Excel'} téléchargé`);
    } catch (e) {
      this.toast.erreur('Rapport de programmation', await this.messageErreur(e));
    } finally {
      this.enCours = null;
      this.cdr.markForCheck();
    }
  }

  // L'erreur arrive en Blob (responseType: 'blob') : on lit le message JSON du serveur
  private async messageErreur(e: unknown): Promise<string> {
    const err = e as HttpErrorResponse;
    try {
      if (err?.error instanceof Blob) return JSON.parse(await err.error.text())?.message || 'Le rapport n\'a pas pu être généré';
    } catch { /* message par défaut */ }
    return 'Le rapport n\'a pas pu être généré';
  }
}
