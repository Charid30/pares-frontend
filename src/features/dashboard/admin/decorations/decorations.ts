// decorations.ts — Décorations de fêtes du portail : l'admin active une fête et choisit sa période.
// Elle s'affiche et disparaît seule aux dates choisies (jours inclus). Une seule fête à la fois.
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../../environments/environment';
import { ConfirmService } from '../../../../core/services/confirm.service';
import { CodeFete, DecorationService, PorteeFete } from '../../../../core/services/decoration.service';
import { ToastService } from '../../../../core/services/toast.service';

type EtatFete = 'DESACTIVEE' | 'PROGRAMMEE' | 'EN_COURS' | 'TERMINEE';
interface Fete {
  code: CodeFete; nom: string; active: boolean; dateDebut: string | null; dateFin: string | null;
  portee: PorteeFete; message: string | null; etat: EtatFete;
}

@Component({
  selector: 'app-decorations',
  imports: [FormsModule],
  templateUrl: './decorations.html',
})
export class Decorations implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly confirmService = inject(ConfirmService);
  private readonly toastService = inject(ToastService);
  readonly decoration = inject(DecorationService);
  private readonly apiUrl = `${environment.apiUrl}/admin/decorations`;

  readonly MESSAGE_MAX = 80;
  readonly descriptions: Record<CodeFete, string> = {
    NOEL: 'Sapin illuminé, cadeaux, guirlandes, boules et neige',
    FIN_ANNEE: 'L\'année en lettres dorées, feux d\'artifice, étoiles et confettis',
    TABASKI: 'Mosquée de terre, croissant de lune et lanternes dorées',
  };
  fetes: Fete[] = [];
  chargement = true;
  erreur = '';
  envoi: CodeFete | null = null;

  ngOnInit(): void { this.charger(); }
  ngOnDestroy(): void { this.decoration.apercu.set(null); }

  charger(): void {
    this.chargement = true; this.erreur = '';
    this.http.get<{ data: Fete[] }>(this.apiUrl).subscribe({
      next: (r) => { this.fetes = r.data; this.chargement = false; this.cdr.detectChanges(); },
      error: (e) => { this.erreur = e.error?.message || 'Impossible de charger les décorations'; this.chargement = false; this.cdr.detectChanges(); },
    });
  }

  dateFr(iso: string | null): string { return iso ? iso.split('-').reverse().join('/') : ''; }

  libelleEtat(f: Fete): string {
    switch (f.etat) {
      case 'EN_COURS': return `Affichée jusqu'au ${this.dateFr(f.dateFin)}`;
      case 'PROGRAMMEE': return `Commence le ${this.dateFr(f.dateDebut)}`;
      case 'TERMINEE': return `Terminée le ${this.dateFr(f.dateFin)}`;
      default: return 'Désactivée';
    }
  }

  classesEtat(etat: EtatFete): string {
    if (etat === 'EN_COURS') return 'bg-green-100 text-green-800';
    return etat === 'PROGRAMMEE' ? 'bg-sky-100 text-sky-800' : 'bg-gray-100 text-gray-600';
  }

  enApercu(f: Fete): boolean { return this.decoration.apercu()?.code === f.code; }
  basculerApercu(f: Fete): void {
    this.decoration.apercu.set(this.enApercu(f) ? null : { code: f.code, portee: 'PARTOUT', message: f.message });
  }

  async enregistrer(f: Fete): Promise<void> {
    if (f.active && (!f.dateDebut || !f.dateFin)) {
      this.toastService.avertissement('Dates manquantes', 'Choisissez la date de début et la date de fin.');
      return;
    }
    if (f.dateDebut && f.dateFin && f.dateFin < f.dateDebut) {
      this.toastService.avertissement('Dates à corriger', 'La date de fin doit être après la date de début.');
      return;
    }
    const ok = await this.confirmService.demander({
      titre: f.active ? 'Programmer la décoration' : 'Désactiver la décoration',
      message: f.active
        ? `Décorer le portail pour « ${f.nom} » du ${this.dateFr(f.dateDebut)} au ${this.dateFr(f.dateFin)} ?`
        : `La décoration « ${f.nom} » ne s'affichera pas. Les dates sont conservées.`,
      confirmer: 'Enregistrer',
    });
    if (!ok) return;

    this.envoi = f.code; this.cdr.detectChanges();
    const { active, dateDebut, dateFin, portee, message } = f;
    this.http.put<{ data: Fete }>(`${this.apiUrl}/${f.code}`, { active, dateDebut, dateFin, portee, message }).subscribe({
      next: (r) => {
        this.fetes = this.fetes.map((x) => (x.code === f.code ? r.data : x));
        this.envoi = null;
        this.decoration.apercu.set(null);
        this.decoration.actualiser(true);
        this.toastService.succes('Décoration enregistrée', `${r.data.nom} : ${this.libelleEtat(r.data).toLowerCase()}`);
        this.cdr.detectChanges();
      },
      error: (e) => {
        this.envoi = null;
        this.toastService.erreur('Décoration non enregistrée', e.error?.message || 'Réessayez dans un instant.');
        this.cdr.detectChanges();
      },
    });
  }
}
