// decoration.service.ts — Décorations de fêtes (Noël, fin d'année, Tabaski) : la fête du jour vient du serveur,
// l'admin la programme dans « Décorations ». Un échec ici ne bloque rien et n'affiche rien.
import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { enArrierePlan } from './alerte.service';

export type CodeFete = 'NOEL' | 'FIN_ANNEE' | 'TABASKI';
export type PorteeFete = 'PARTOUT' | 'ACCUEIL';
export interface FeteDuJour { code: CodeFete; portee: PorteeFete; message: string | null; }

const VALIDITE_MS = 30 * 60 * 1000; // un onglet resté ouvert suit le début et la fin d'une fête

@Injectable({ providedIn: 'root' })
export class DecorationService {
  private readonly http = inject(HttpClient);
  private readonly duJour = signal<FeteDuJour | null>(null);
  /** Aperçu demandé par l'admin : visible sur son écran seulement. */
  readonly apercu = signal<FeteDuJour | null>(null);
  readonly fete = computed(() => this.apercu() ?? this.duJour());
  private luLe = 0;

  /** Relit la fête du jour si la dernière lecture date de plus de 30 minutes (ou tout de suite si `forcer`). */
  actualiser(forcer = false): void {
    if (!forcer && this.luLe && Date.now() - this.luLe < VALIDITE_MS) return;
    this.luLe = Date.now();
    this.http.get<{ data: FeteDuJour | null }>(`${environment.apiUrl}/decorations/du-jour`, { context: enArrierePlan() }).subscribe({
      next: (r) => this.duJour.set(r?.data ?? null),
      error: () => {},
    });
  }
}
