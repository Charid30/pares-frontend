// Fiche d'une demande (offre, aide, audience) : panneau latéral de lecture, décision dans son pied.
// « Soit on valide, soit on redirige » : un agent dit d'abord si la demande concerne sa direction.
import { Component, HostListener, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { DatePipe, NgClass } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../../core/services/auth.service';
import { ConfirmService } from '../../../core/services/confirm.service';
import { ToastService } from '../../../core/services/toast.service';
import { classesStatut } from '../../../core/constants/statuts';
import { ApercuPdf } from '../apercu-pdf/apercu-pdf';
import { DirectionConcernee } from '../direction-concernee/direction-concernee';
import type { Droits } from './demandes-gestion';
import { CONFIGS, Decision, Demande, DirectionInfo, ModuleDemande, Piece, anciennete, aujourdhui, estOuverte, libelleStatut } from './demandes.modele';

@Component({
  selector: 'app-demande-fiche',
  standalone: true,
  imports: [NgClass, DatePipe, FormsModule, ApercuPdf, DirectionConcernee],
  templateUrl: './demande-fiche.html',
})
export class DemandeFiche {
  readonly demande = input.required<Demande>();
  readonly module = input.required<ModuleDemande>();
  readonly droits = input.required<Droits>();
  readonly directions = input<DirectionInfo[]>([]);
  readonly espace = input<'admin' | 'agent'>('admin');
  readonly modifiee = output<void>();
  readonly modifier = output<void>();
  readonly ferme = output<void>();

  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  readonly config = computed(() => CONFIGS[this.module()]);
  readonly audience = computed(() => this.module() === 'AUDIENCE');

  // Décision en cours de saisie
  readonly decision = signal<Decision | null>(null);
  readonly texte = signal('');
  readonly date = signal('');
  readonly heure = signal('');
  readonly redirection = signal(false);
  readonly directionCible = signal<number | null>(null);
  readonly question = signal(false);
  readonly envoi = signal(false);
  readonly erreur = signal('');
  readonly apercu = signal<{ piece: Piece; source: Observable<Blob> } | null>(null);

  readonly ouverte = computed(() => estOuverte(this.demande()));
  readonly decidable = computed(() => this.demande().deCandidat && this.demande().statut !== 'ANNULE');
  readonly peutValider = computed(() => this.decidable() && this.ouverte() && this.droits().valider);
  readonly peutRejeter = computed(() => this.decidable() && this.ouverte() && this.droits().rejeter);
  readonly peutPrendre = computed(() => !this.audience() && this.demande().statut === 'EN_ATTENTE' && this.peutValider());
  readonly peutRediriger = computed(() => this.demande().deCandidat && this.ouverte() && this.droits().rediriger);
  /** Offre déjà décidée : la décision se corrige. Une aide revient au statut précédent (admin), une audience en attente. */
  readonly peutCorriger = computed(() => this.module() === 'OFFRE' && this.decidable() && ['VALIDEE', 'REJETEE'].includes(this.demande().statut));
  readonly peutRevenir = computed(() => this.module() === 'AIDE' && this.demande().deCandidat && this.auth.hasRole('ADMIN') && this.espace() === 'admin'
    && ['EN_TRAITEMENT', 'VALIDEE', 'REJETEE'].includes(this.demande().statut));
  readonly peutReprogrammer = computed(() => this.audience() && this.demande().statut === 'ACCEPTE' && this.droits().valider);
  readonly peutRemettre = computed(() => this.audience() && ['ACCEPTE', 'REJETE'].includes(this.demande().statut) && this.droits().valider);
  readonly directionsCibles = computed(() => this.directions().filter((d) => d.iddirection !== this.demande().direction?.iddirection));
  readonly datePassee = computed(() => !!this.date() && this.date() < aujourdhui());

  constructor() {
    // Autre demande, ou demande relue après une décision : la saisie en cours ne vaut plus.
    effect(() => { this.demande(); untracked(() => this.annuler()); });
  }

  @HostListener('document:keydown.escape')
  echapper(): void {
    if (this.envoi() || document.querySelector('app-confirm-dialog [role="dialog"]')) return;
    if (this.apercu()) this.apercu.set(null);
    else if (this.question()) this.question.set(false);
    else if (this.decision() || this.redirection()) this.annuler();
    else this.ferme.emit();
  }

  annuler(): void {
    this.decision.set(null); this.redirection.set(false); this.question.set(false); this.erreur.set('');
  }

  /** Ouvre la saisie d'une décision ; un agent répond d'abord à « concerne-t-elle votre direction ? ». */
  preparer(decision: Decision, sansQuestion = false): void {
    const d = this.demande();
    this.redirection.set(false);
    this.erreur.set('');
    this.decision.set(decision);
    const reprogrammation = d.statut === 'ACCEPTE';
    this.texte.set(decision === 'REJETER' && d.statut === this.config().statutRejete ? d.reponse : reprogrammation ? d.reponse : '');
    // La date demandée n'est proposée que si elle n'est pas passée
    const proposee = d.rdvDate || (d.souhaitDate >= aujourdhui() ? d.souhaitDate : '');
    this.date.set(proposee);
    this.heure.set(d.rdvHeure || d.souhaitHeure);
    const demander = this.espace() === 'agent' && this.ouverte() && decision !== 'REJETER' && !sansQuestion;
    this.question.set(demander);
  }

  questionOui(): void { this.question.set(false); }
  questionAnnuler(): void { if (!this.envoi()) this.annuler(); }

  ouvrirRedirection(): void { this.annuler(); this.directionCible.set(null); this.redirection.set(true); }

  libelleDecision(): string {
    switch (this.decision()) {
      case 'VALIDER': return this.demande().statut === 'ACCEPTE' ? "Modifier la date de l'audience" : this.config().verbeValider + ' la demande';
      case 'REJETER': return 'Rejeter la demande';
      default: return 'Prendre la demande en traitement';
    }
  }

  async enregistrer(): Promise<void> {
    const decision = this.decision();
    if (!decision || this.envoi()) return;
    const texte = this.texte().trim();
    if (decision === 'REJETER' && !texte) { this.erreur.set('Indiquez le motif du rejet : il est transmis au demandeur.'); return; }
    if (decision === 'VALIDER' && this.audience() && (!this.date() || !this.heure())) { this.erreur.set("Indiquez la date et l'heure de l'audience."); return; }
    if (this.heure() && !this.date() && decision === 'VALIDER') { this.erreur.set('Indiquez aussi la date du rendez-vous, ou effacez l\'heure.'); return; }
    this.erreur.set('');
    const { nom } = this.demande();
    const ok = await this.confirm.demander({
      titre: this.libelleDecision(),
      message: decision === 'EN_TRAITEMENT' ? `La demande de ${nom} passera « En traitement ».` : `La décision sera enregistrée et ${nom} en sera informé(e).`,
      confirmer: decision === 'VALIDER' ? (this.demande().statut === 'ACCEPTE' ? 'Enregistrer' : this.config().verbeValider) : decision === 'REJETER' ? 'Rejeter' : 'Confirmer',
      danger: decision === 'REJETER',
    });
    if (ok) this.envoyer(this.corps(decision, texte), 'Décision enregistrée');
  }

  private corps(decision: Decision, texte: string): { url: string; body: Record<string, unknown> } {
    const { statutValide, statutRejete } = this.config();
    const statut = decision === 'VALIDER' ? statutValide : decision === 'REJETER' ? statutRejete : decision;
    const avecDate = decision === 'VALIDER' && !!this.date();
    const date = avecDate ? this.date() : null;
    const heure = avecDate ? this.heure() || null : null;
    if (this.audience()) {
      return { url: 'statut', body: { status: statut, commentaireAdmin: texte || null, ...(avecDate ? { dateAudienceConfirmee: date, heureAudienceConfirmee: heure } : {}) } };
    }
    const offre = this.module() === 'OFFRE';
    return {
      url: 'evaluer',
      body: {
        [offre ? 'statusOffre' : 'statusAide']: statut,
        ...(decision === 'REJETER' ? { motifRefus: texte } : {}),
        ...(avecDate ? { [offre ? 'dateEntretien' : 'dateTraitement']: date, [offre ? 'heureEntretien' : 'heureTraitement']: heure } : {}),
      },
    };
  }

  private envoyer(r: { url: string; body: Record<string, unknown> }, succes: string, ensuite?: () => void): void {
    this.envoi.set(true);
    this.http.put<any>(`${environment.apiUrl}/${this.config().api}/${this.demande().id}/${r.url}`, r.body).subscribe({
      next: () => {
        this.envoi.set(false);
        this.annuler();
        this.toast.succes(succes, this.demande().nom);
        ensuite?.();
        this.modifiee.emit();
      },
      error: (e) => {
        this.envoi.set(false);
        const message = e.error?.errors?.[0]?.message || e.error?.message || "L'enregistrement a échoué.";
        if (this.decision() || this.redirection()) this.erreur.set(message);
        else this.toast.erreur('Action impossible', message);
      },
    });
  }

  async rediriger(directionId: number | null, confirmer = true): Promise<void> {
    if (!directionId || this.envoi()) return;
    const dir = this.directions().find((d) => d.iddirection === directionId);
    if (confirmer && !(await this.confirm.demander({
      titre: 'Rediriger la demande',
      message: `La demande sera transmise à ${dir ? `${dir.accronyme} — ${dir.nom}` : 'la direction choisie'}, « En attente ». La direction et le demandeur seront prévenus.`,
      confirmer: 'Rediriger',
    }))) return;
    this.envoyer({ url: 'transferer', body: { direction_iddirection: directionId } }, 'Demande redirigée');
  }

  async revenir(): Promise<void> {
    const cible = this.demande().statut === 'EN_TRAITEMENT' ? 'En attente' : 'En traitement';
    if (!(await this.confirm.demander({
      titre: 'Revenir au statut précédent', message: `La demande repassera « ${cible} » et la décision sera effacée.`, confirmer: 'Revenir',
    }))) return;
    this.envoyer({ url: 'statut-precedent', body: {} }, `Demande repassée « ${cible} »`);
  }

  async remettreEnAttente(): Promise<void> {
    if (!(await this.confirm.demander({
      titre: 'Remettre en attente', message: "La décision et la date confirmée seront effacées ; le demandeur sera informé que sa demande est de nouveau à l'étude.", confirmer: 'Remettre en attente',
    }))) return;
    this.envoyer({ url: 'statut', body: { status: 'EN_ATTENTE' } }, 'Demande remise en attente');
  }

  async supprimer(): Promise<void> {
    if (!(await this.confirm.demander({
      titre: 'Supprimer la demande', message: 'Cette action est irréversible.', detail: this.demande().objet, confirmer: 'Supprimer', danger: true,
    }))) return;
    this.envoi.set(true);
    this.http.delete(`${environment.apiUrl}/${this.config().api}/${this.demande().id}`).subscribe({
      next: () => { this.envoi.set(false); this.toast.succes('Demande supprimée'); this.ferme.emit(); this.modifiee.emit(); },
      error: (e) => { this.envoi.set(false); this.toast.erreur('Suppression impossible', e.error?.message || ''); },
    });
  }

  private lireFichier(p: Piece): Observable<Blob> {
    return this.http.get(`${environment.apiUrl}/${this.config().api}/${this.demande().id}/${p.chemin}`, { responseType: 'blob' });
  }
  voir(p: Piece): void { this.apercu.set({ piece: p, source: this.lireFichier(p) }); }
  telecharger(p: Piece): void {
    this.lireFichier(p).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = p.nom; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      },
      error: () => this.toast.erreur('Document indisponible', p.libelle),
    });
  }

  readonly libelleStatut = libelleStatut;
  readonly age = computed(() => anciennete(this.demande()));
  classeStatut(): string { return classesStatut(this.demande().statut, 'pastilleBordure'); }
  jourFr(iso: string): string { return iso.split('-').reverse().join('/'); }
}
