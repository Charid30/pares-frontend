// admin-interims.ts — Intérim des agents (2026-12-08, route /api/admin/interims, ADMIN seul).
// Pendant l'absence d'un agent (titulaire), un intérimaire reçoit ses rôles et ses directions sur une période :
//   - nouveau compte : compte créé pour l'intérim, actif seulement pendant ses périodes, désactivé ensuite et
//     réactivable en lui donnant une nouvelle période ;
//   - agent existant : il garde ses droits et reçoit en plus ceux du titulaire, retirés à la fin.
import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subscription, debounceTime, distinctUntilChanged } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ConfirmService } from '../../../../core/services/confirm.service';
import { ToastService } from '../../../../core/services/toast.service';
import { SearchService } from '../../../../core/services/search.service';
import { classesStatut } from '../../../../core/constants/statuts';
import { StatCard } from '../../../../shared/components/stat-card/stat-card';

type StatutInterim = 'A_VENIR' | 'EN_COURS' | 'TERMINE' | 'ARRETE';
type Mode = 'NOUVEAU_COMPTE' | 'AGENT_EXISTANT' | 'COMPTE_INTERIM';
type Onglet = 'actifs' | 'termines' | 'tous';

interface AgentResume {
  idagents: number; nom: string; prenom: string; matricule: string; email: string;
  actif: boolean; compteInterim: boolean; del?: number; users?: { username: string }[];
}
interface Interim {
  idinterim: number; type: 'COMPTE_DEDIE' | 'AGENT_EXISTANT';
  titulaire_idagents: number; interimaire_idagents: number;
  dateDebut: string; dateFin: string; motif: string | null;
  arrete: boolean; arretePar: string | null; arreteDate: string | null;
  createdBy: string | null; createdDate: string; statut: StatutInterim;
  titulaire: AgentResume | null; interimaire: AgentResume | null;
}
interface AgentChoix {
  idagents: number; nom: string; prenom: string; matricule: string; actif: boolean;
  compteInterim?: boolean; estAdmin: boolean;
}

const LIBELLES: Record<StatutInterim, string> = {
  A_VENIR: 'À venir', EN_COURS: 'En cours', TERMINE: 'Terminé', ARRETE: 'Arrêté',
};

@Component({
  selector: 'app-admin-interims',
  standalone: true,
  imports: [CommonModule, FormsModule, StatCard],
  templateUrl: './admin-interims.html',
})
export class AdminInterims implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly confirmService = inject(ConfirmService);
  private readonly toastService = inject(ToastService);
  private readonly searchService = inject(SearchService);
  private readonly apiUrl = `${environment.apiUrl}/admin/interims`;
  private searchSub?: Subscription;

  interims: Interim[] = [];
  agents: AgentChoix[] = [];
  chargement = true;
  erreurChargement = '';
  onglet: Onglet = 'actifs';
  recherche = '';

  // Fenêtre de création / réactivation
  formOuvert = false;
  envoi = false;
  erreurForm = '';
  form = this.formVide();

  // Fenêtre de modification
  edition: Interim | null = null;
  editForm = { dateDebut: '', dateFin: '', motif: '' };
  erreurEdition = '';

  readonly classesStatut = classesStatut;
  readonly aujourdhui = this.jour(new Date());

  ngOnInit(): void {
    this.searchService.activer();
    this.searchSub = this.searchService.term$.pipe(debounceTime(200), distinctUntilChanged()).subscribe((t) => {
      this.recherche = (t || '').trim().toLowerCase();
      this.cdr.detectChanges();
    });
    this.charger();
    this.chargerAgents();
  }

  ngOnDestroy(): void { this.searchSub?.unsubscribe(); }

  private jour(d: Date): string {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  private formVide() {
    return {
      mode: 'NOUVEAU_COMPTE' as Mode,
      titulaire_idagents: null as number | null,
      interimaire_idagents: null as number | null,
      dateDebut: '', dateFin: '', motif: '',
      compte: { nom: '', prenom: '', matricule: '', email: '', username: '', password: '' },
      afficherMotDePasse: false,
    };
  }

  charger(): void {
    this.http.get<any>(this.apiUrl).subscribe({
      next: (res) => { this.interims = res.data || []; this.chargement = false; this.erreurChargement = ''; this.cdr.detectChanges(); },
      error: (err) => {
        this.erreurChargement = err.error?.message || 'Impossible de charger les intérims';
        this.chargement = false;
        this.cdr.detectChanges();
      },
    });
  }

  chargerAgents(): void {
    this.http.get<any>(`${environment.apiUrl}/users/agents`, { params: { limit: '1000' } }).subscribe({
      next: (res) => {
        const items = res.data?.items || [];
        this.agents = items.map((a: any) => {
          const user = a.users?.[0];
          const roles = [user?.role, ...(user?.additionalRoles || [])].filter(Boolean);
          return {
            idagents: a.idagents, nom: a.nom, prenom: a.prenom, matricule: a.matricule, actif: a.actif !== false,
            compteInterim: !!a.compteInterim, estAdmin: roles.some((r: any) => r.accronyme === 'ADMIN'),
          };
        }).sort((x: AgentChoix, y: AgentChoix) => `${x.nom} ${x.prenom}`.localeCompare(`${y.nom} ${y.prenom}`, 'fr'));
        this.cdr.detectChanges();
      },
      error: () => {},
    });
  }

  // ─── Liste ────────────────────────────────────────────────

  get titulairesPossibles(): AgentChoix[] { return this.agents.filter((a) => !a.compteInterim && !a.estAdmin); }

  get interimairesPossibles(): AgentChoix[] {
    return this.agents.filter((a) => !a.compteInterim && !a.estAdmin && a.actif && a.idagents !== this.form.titulaire_idagents);
  }

  compter(statuts: StatutInterim[]): number { return this.interims.filter((i) => statuts.includes(i.statut)).length; }

  get nbComptesInterim(): number {
    return new Set(this.interims.filter((i) => i.type === 'COMPTE_DEDIE').map((i) => i.interimaire_idagents)).size;
  }

  get interimsAffiches(): Interim[] {
    let liste = this.interims;
    if (this.onglet === 'actifs') liste = liste.filter((i) => i.statut === 'EN_COURS' || i.statut === 'A_VENIR');
    if (this.onglet === 'termines') liste = liste.filter((i) => i.statut === 'TERMINE' || i.statut === 'ARRETE');
    if (this.recherche) {
      liste = liste.filter((i) => [i.titulaire, i.interimaire]
        .some((a) => a && `${a.nom} ${a.prenom} ${a.matricule} ${a.users?.[0]?.username || ''}`.toLowerCase().includes(this.recherche)));
    }
    return liste;
  }

  libelleStatut(s: StatutInterim): string { return LIBELLES[s] || s; }
  nom(a: AgentResume | AgentChoix | null): string { return a ? `${a.prenom} ${a.nom}`.trim() : '—'; }
  identifiant(i: Interim): string { return i.interimaire?.users?.[0]?.username || ''; }
  formatJour(d: string | null): string { return d ? d.split('-').reverse().join('/') : ''; }

  peutModifier(i: Interim): boolean { return i.statut === 'A_VENIR' || i.statut === 'EN_COURS'; }

  /** Un compte d'intérim se réactive par une nouvelle période, s'il n'en a pas déjà une en cours ou à venir. */
  peutReactiver(i: Interim): boolean {
    return i.type === 'COMPTE_DEDIE' && (i.statut === 'TERMINE' || i.statut === 'ARRETE')
      && !!i.interimaire && !i.interimaire.del
      && !this.interims.some((x) => x.interimaire_idagents === i.interimaire_idagents && (x.statut === 'EN_COURS' || x.statut === 'A_VENIR'));
  }

  // ─── Création / réactivation ──────────────────────────────

  ouvrirCreation(): void {
    this.form = this.formVide();
    this.form.dateDebut = this.aujourdhui;
    this.erreurForm = '';
    this.formOuvert = true;
  }

  ouvrirReactivation(i: Interim): void {
    this.form = this.formVide();
    this.form.mode = 'COMPTE_INTERIM';
    this.form.titulaire_idagents = i.titulaire_idagents;
    this.form.interimaire_idagents = i.interimaire_idagents;
    this.form.dateDebut = this.aujourdhui;
    this.erreurForm = '';
    this.formOuvert = true;
  }

  fermerForm(): void { if (!this.envoi) this.formOuvert = false; }

  get compteReactive(): AgentResume | null {
    return this.interims.find((i) => i.interimaire_idagents === this.form.interimaire_idagents)?.interimaire || null;
  }

  private controleForm(): string {
    const f = this.form;
    if (!f.titulaire_idagents) return 'Choisissez le titulaire absent.';
    if (f.mode === 'AGENT_EXISTANT' && !f.interimaire_idagents) return 'Choisissez l\'agent qui assure l\'intérim.';
    if (f.mode === 'NOUVEAU_COMPTE') {
      const c = f.compte;
      if (![c.nom, c.prenom, c.matricule, c.email, c.username, c.password].every((v) => v.trim())) {
        return 'Renseignez tous les champs du compte d\'intérim.';
      }
      if (/\s/.test(c.username.trim())) return 'L\'identifiant doit être en un seul mot.';
      if (c.password.length < 8) return 'Le mot de passe doit contenir au moins 8 caractères.';
    }
    if (!f.dateDebut || !f.dateFin) return 'Indiquez la date de début et la date de fin.';
    if (f.dateFin < f.dateDebut) return 'La date de fin doit être postérieure ou égale à la date de début.';
    if (f.dateFin < this.aujourdhui) return 'La période est déjà passée.';
    return '';
  }

  async enregistrer(): Promise<void> {
    this.erreurForm = this.controleForm();
    if (this.erreurForm || this.envoi) return;
    const f = this.form;
    const titulaire = this.agents.find((a) => a.idagents === f.titulaire_idagents);
    const qui = f.mode === 'NOUVEAU_COMPTE'
      ? `un nouveau compte (${f.compte.prenom.trim()} ${f.compte.nom.trim()}, identifiant ${f.compte.username.trim()})`
      : f.mode === 'COMPTE_INTERIM'
        ? `le compte d'intérim ${this.nom(this.compteReactive)}`
        : this.nom(this.agents.find((a) => a.idagents === f.interimaire_idagents) || null);
    if (!(await this.confirmService.demander({
      titre: f.mode === 'COMPTE_INTERIM' ? 'Réactiver le compte d\'intérim' : 'Enregistrer l\'intérim',
      message: `${qui} recevra les droits de ${this.nom(titulaire || null)} du ${this.formatJour(f.dateDebut)} au ${this.formatJour(f.dateFin)} inclus.`,
      detail: f.mode === 'AGENT_EXISTANT'
        ? 'L\'agent garde ses propres droits ; ceux du titulaire lui sont retirés à la fin.'
        : 'Le compte n\'est actif que pendant la période et se désactive à la fin.',
      confirmer: f.mode === 'COMPTE_INTERIM' ? 'Réactiver' : 'Enregistrer',
    }))) return;

    const corps: any = {
      mode: f.mode, titulaire_idagents: f.titulaire_idagents, dateDebut: f.dateDebut, dateFin: f.dateFin, motif: f.motif,
    };
    if (f.mode === 'NOUVEAU_COMPTE') corps.compte = { ...f.compte };
    else corps.interimaire_idagents = f.interimaire_idagents;

    this.envoi = true;
    this.http.post<any>(this.apiUrl, corps).subscribe({
      next: (res) => {
        this.envoi = false;
        this.formOuvert = false;
        this.toastService.succes(f.mode === 'COMPTE_INTERIM' ? 'Compte d\'intérim réactivé' : (res.message || 'Intérim enregistré'));
        this.charger();
        if (f.mode === 'NOUVEAU_COMPTE') this.chargerAgents();
      },
      error: (err) => {
        this.envoi = false;
        this.erreurForm = err.error?.message || 'Échec de l\'enregistrement';
        this.cdr.detectChanges();
      },
    });
  }

  // ─── Modification / arrêt ─────────────────────────────────

  ouvrirEdition(i: Interim): void {
    this.edition = i;
    this.editForm = { dateDebut: i.dateDebut, dateFin: i.dateFin, motif: i.motif || '' };
    this.erreurEdition = '';
  }

  fermerEdition(): void { if (!this.envoi) this.edition = null; }

  async enregistrerEdition(): Promise<void> {
    const i = this.edition;
    if (!i || this.envoi) return;
    const e = this.editForm;
    this.erreurEdition = '';
    if (!e.dateDebut || !e.dateFin) { this.erreurEdition = 'Indiquez la date de début et la date de fin.'; return; }
    if (e.dateFin < e.dateDebut) { this.erreurEdition = 'La date de fin doit être postérieure ou égale à la date de début.'; return; }
    if (e.dateFin < this.aujourdhui) { this.erreurEdition = 'La date de fin ne peut pas être passée.'; return; }
    if (!(await this.confirmService.demander({
      titre: 'Modifier l\'intérim',
      message: `Intérim de ${this.nom(i.titulaire)} par ${this.nom(i.interimaire)} : du ${this.formatJour(e.dateDebut)} au ${this.formatJour(e.dateFin)} inclus.`,
      confirmer: 'Enregistrer',
    }))) return;

    this.envoi = true;
    const corps: any = { dateFin: e.dateFin, motif: e.motif };
    if (i.statut === 'A_VENIR') corps.dateDebut = e.dateDebut;
    this.http.put<any>(`${this.apiUrl}/${i.idinterim}`, corps).subscribe({
      next: () => {
        this.envoi = false;
        this.edition = null;
        this.toastService.succes('Intérim modifié');
        this.charger();
      },
      error: (err) => {
        this.envoi = false;
        this.erreurEdition = err.error?.message || 'Échec de la modification';
        this.cdr.detectChanges();
      },
    });
  }

  async arreter(i: Interim): Promise<void> {
    if (!(await this.confirmService.demander({
      titre: 'Arrêter l\'intérim',
      message: `${this.nom(i.interimaire)} perd dès maintenant les droits de ${this.nom(i.titulaire)}${i.statut === 'EN_COURS' ? ' et sa session est fermée' : ''}.`,
      detail: i.type === 'COMPTE_DEDIE'
        ? 'Le compte d\'intérim est désactivé ; il reste visible ici et peut être réactivé pour une nouvelle période.'
        : 'L\'agent garde ses propres droits.',
      confirmer: 'Arrêter',
      danger: true,
    }))) return;
    this.http.put<any>(`${this.apiUrl}/${i.idinterim}/arreter`, {}).subscribe({
      next: () => { this.toastService.succes('Intérim arrêté'); this.charger(); },
      error: (err) => this.toastService.erreur(err.error?.message || 'Échec de l\'arrêt'),
    });
  }
}
