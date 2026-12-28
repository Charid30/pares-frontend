// Création d'une offre ou d'une aide par un agent, et modification (espace agent, permissions CREER / MODIFIER).
// Une demande déposée par un candidat garde son type et son statut : seuls son objet et sa description se corrigent.
import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../environments/environment';
import { ConfirmService } from '../../../core/services/confirm.service';
import { ToastService } from '../../../core/services/toast.service';
import { CONFIGS, Demande, ModuleDemande, TYPES, libelleStatut, libelleType } from './demandes.modele';

const CHAMP = 'w-full px-3 py-2 min-h-[44px] lg:min-h-[36px] rounded-xl text-xs border border-gray-200 bg-gray-50 text-gray-800 focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-[#c0392b]';

@Component({
  selector: 'app-demande-formulaire',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" [attr.aria-label]="titre()">
      <form (ngSubmit)="enregistrer()" class="bg-white w-full sm:max-w-lg max-h-[92vh] rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div class="px-5 py-4 flex-shrink-0" style="background:linear-gradient(135deg,#c0392b,#96281b);">
          <h2 class="text-base font-bold text-white">{{ titre() }}</h2>
        </div>
        <div class="flex-1 overflow-y-auto p-5 space-y-4">
          @if (administrative()) {
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold text-gray-600 mb-1" for="foType">Type</label>
                <select id="foType" name="type" [(ngModel)]="type" [disabled]="!!demande()" [class]="champ">
                  <option value="">Sélectionner</option>
                  @for (t of types(); track t) { <option [value]="t">{{ libelleType(t) }}</option> }
                </select>
              </div>
              <div>
                <label class="block text-xs font-semibold text-gray-600 mb-1" for="foStatut">Statut</label>
                <select id="foStatut" name="statut" [(ngModel)]="statut" [class]="champ">
                  @for (s of ['BROUILLON', 'ACTIVE', 'CLOTUREE']; track s) { <option [value]="s">{{ libelleStatut(s) }}</option> }
                </select>
              </div>
            </div>
          }
          <div>
            <label class="block text-xs font-semibold text-gray-600 mb-1" for="foTitre">Objet</label>
            <input id="foTitre" name="titre" [(ngModel)]="objet" maxlength="255" [class]="champ">
          </div>
          <div>
            <label class="block text-xs font-semibold text-gray-600 mb-1" for="foDesc">Description (facultatif)</label>
            <textarea id="foDesc" name="description" rows="4" [(ngModel)]="description" [class]="champ"></textarea>
          </div>
          @if (administrative()) {
            <div>
              <label class="block text-xs font-semibold text-gray-600 mb-1" for="foCond">Conditions requises (facultatif)</label>
              <textarea id="foCond" name="conditions" rows="2" [(ngModel)]="conditions" [class]="champ"></textarea>
            </div>
            <div>
              <label class="block text-xs font-semibold text-gray-600 mb-1" for="foDocs">Documents requis, un par ligne (facultatif)</label>
              <textarea id="foDocs" name="documents" rows="2" [(ngModel)]="documents" [class]="champ"></textarea>
            </div>
            <div class="grid grid-cols-3 gap-3">
              <div><label class="block text-xs font-semibold text-gray-600 mb-1" for="foDebut">Début</label><input id="foDebut" name="debut" type="date" [(ngModel)]="debut" [class]="champ"></div>
              <div><label class="block text-xs font-semibold text-gray-600 mb-1" for="foFin">Fin</label><input id="foFin" name="fin" type="date" [(ngModel)]="fin" [class]="champ"></div>
              <div><label class="block text-xs font-semibold text-gray-600 mb-1" for="foMax">Places</label><input id="foMax" name="max" type="number" min="1" [(ngModel)]="maximum" [class]="champ"></div>
            </div>
          }
          @if (erreur()) { <p class="text-xs text-red-600" role="alert">{{ erreur() }}</p> }
        </div>
        <div class="flex justify-end gap-2 px-5 py-4 border-t border-gray-100 flex-shrink-0">
          <button type="button" (click)="ferme.emit()" [disabled]="envoi()" class="px-3 py-2 min-h-[44px] lg:min-h-[36px] text-xs font-semibold rounded-xl bg-gray-100 text-gray-700 [@media(hover:hover)]:hover:bg-gray-200">Annuler</button>
          <button type="submit" [disabled]="envoi()" class="px-4 py-2 min-h-[44px] lg:min-h-[36px] text-xs font-semibold rounded-xl bg-[#c0392b] text-white disabled:opacity-50 [@media(hover:hover)]:hover:bg-[#96281b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c0392b]">{{ envoi() ? 'Enregistrement…' : 'Enregistrer' }}</button>
        </div>
      </form>
    </div>
  `,
})
export class DemandeFormulaire implements OnInit {
  readonly module = input.required<ModuleDemande>();
  readonly demande = input<Demande | null>(null);
  readonly enregistre = output<void>();
  readonly ferme = output<void>();

  private readonly http = inject(HttpClient);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  readonly champ = CHAMP;
  readonly libelleType = libelleType;
  readonly libelleStatut = libelleStatut;
  readonly envoi = signal(false);
  readonly erreur = signal('');
  readonly administrative = computed(() => !this.demande()?.deCandidat);
  readonly titre = computed(() => (this.demande() ? 'Modifier la demande' : this.module() === 'OFFRE' ? 'Nouvelle offre commerciale' : 'Nouvelle aide sociale'));
  readonly types = computed(() => {
    const liste = TYPES[this.module() as 'OFFRE' | 'AIDE'] ?? [];
    const actuel = this.demande()?.type;
    return actuel && !liste.includes(actuel) ? [actuel, ...liste] : liste;
  });

  type = ''; statut = 'BROUILLON'; objet = ''; description = ''; conditions = ''; documents = ''; debut = ''; fin = '';
  maximum: number | null = null;

  private get champMaximum(): string { return this.module() === 'OFFRE' ? 'nombreCandidaturesMax' : 'nombreBeneficiairesMax'; }

  ngOnInit(): void {
    const d = this.demande();
    if (!d) return;
    const b = d.brut;
    this.type = d.type; this.statut = d.statut; this.objet = b.titre || ''; this.description = b.description || '';
    this.conditions = b.conditionsRequises || '';
    this.documents = this.lireDocuments(b.documentsRequis).join('\n');
    this.debut = String(b.dateDebut || '').slice(0, 10); this.fin = String(b.dateFin || '').slice(0, 10);
    this.maximum = b[this.champMaximum] ?? null;
  }

  /** La base rend la liste en tableau ou en texte JSON selon le serveur. */
  private lireDocuments(v: unknown): string[] {
    if (Array.isArray(v)) return v;
    try { const l = JSON.parse(String(v || '[]')); return Array.isArray(l) ? l : []; } catch { return []; }
  }

  async enregistrer(): Promise<void> {
    if (this.envoi()) return;
    const d = this.demande();
    const manque = !this.objet.trim() ? "L'objet est requis."
      : !this.administrative() ? ''
      : !this.type ? 'Choisissez le type.'
      : !this.debut || !this.fin ? 'Indiquez les dates de début et de fin.'
      : this.fin < this.debut ? 'La date de fin doit suivre la date de début.' : '';
    this.erreur.set(manque);
    if (manque) return;
    if (!(await this.confirm.demander({
      titre: this.titre(), message: d ? 'Les modifications seront enregistrées.' : 'Elle sera enregistrée avec le statut choisi.', confirmer: 'Enregistrer',
    }))) return;

    const offre = this.module() === 'OFFRE';
    const body: Record<string, unknown> = { titre: this.objet.trim(), description: this.description.trim() || null };
    if (this.administrative()) {
      Object.assign(body, {
        [offre ? 'statusOffre' : 'statusAide']: this.statut,
        conditionsRequises: this.conditions.trim() || null,
        documentsRequis: this.documents.split('\n').map((l) => l.trim()).filter(Boolean),
        dateDebut: this.debut, dateFin: this.fin,
        ...(this.maximum ? { [this.champMaximum]: this.maximum } : {}),
        ...(d ? {} : { [offre ? 'typeOffre' : 'typeAide']: this.type }),
      });
    }
    this.envoi.set(true);
    const url = `${environment.apiUrl}/${CONFIGS[this.module()].api}`;
    (d ? this.http.put<any>(`${url}/${d.id}`, body) : this.http.post<any>(`${url}/admin`, body)).subscribe({
      next: () => { this.envoi.set(false); this.toast.succes(d ? 'Modifications enregistrées' : 'Enregistrée'); this.enregistre.emit(); },
      error: (e) => { this.envoi.set(false); this.erreur.set(e.error?.errors?.[0]?.message || e.error?.message || "L'enregistrement a échoué."); },
    });
  }
}
