// Offres commerciales, aides sociales, audiences — écran commun à l'admin et aux agents (2026-12-28).
// Les différences entre modules sont dans demandes.modele.ts ; la fiche et les décisions dans demande-fiche.ts.
import { Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { DatePipe, NgClass } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, forkJoin, of } from 'rxjs';
import { debounceTime, distinctUntilChanged, map, switchMap } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../../core/services/auth.service';
import { SearchService } from '../../../core/services/search.service';
import { ToastService } from '../../../core/services/toast.service';
import { classesStatut } from '../../../core/constants/statuts';
import { StatCard } from '../stat-card/stat-card';
import { DemandeFiche } from './demande-fiche';
import { DemandeFormulaire } from './demande-formulaire';
import {
  CONFIGS, Demande, DirectionInfo, ModuleDemande, anciennete, dateRetenue, estEnRetard, estOuverte, libelleStatut, libelleType, versDemande,
} from './demandes.modele';

export interface Droits {
  consulter: boolean; creer: boolean; modifier: boolean; valider: boolean; rejeter: boolean; supprimer: boolean; rediriger: boolean;
}

type Tri = 'date' | 'nom';
const PAR_PAGE = 15;
const LOT_AUDIENCES = 50; // plafond du serveur : les pages suivantes sont demandées ensuite

@Component({
  selector: 'app-demandes-gestion',
  standalone: true,
  imports: [NgClass, DatePipe, FormsModule, StatCard, DemandeFiche, DemandeFormulaire],
  templateUrl: './demandes-gestion.html',
})
export class DemandesGestion implements OnInit {
  readonly module = input.required<ModuleDemande>();
  readonly espace = input<'admin' | 'agent'>('admin');

  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly recherches = inject(SearchService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly config = computed(() => CONFIGS[this.module()]);
  readonly droits = computed<Droits>(() => {
    const p = this.config().permission;
    const a = (action: string) => this.auth.hasPermission(p, action);
    const agent = this.espace() === 'agent';
    return {
      consulter: a('CONSULTER'), valider: a('VALIDER'), rejeter: a('REJETER'),
      // Création, modification et suppression : espace agent seulement, et jamais pour une audience
      creer: agent && this.module() !== 'AUDIENCE' && a('CREER'),
      modifier: agent && this.module() !== 'AUDIENCE' && a('MODIFIER'),
      supprimer: agent && this.module() !== 'AUDIENCE' && a('SUPPRIMER'),
      rediriger: a('TRANSFERER') || a('VALIDER') || (this.module() !== 'OFFRE' && a('MODIFIER')),
    };
  });

  readonly demandes = signal<Demande[]>([]);
  readonly directions = signal<DirectionInfo[]>([]);
  readonly chargement = signal(false);
  readonly erreur = signal('');

  // Vue, recherche et filtres
  readonly vue = signal('A_TRAITER');
  readonly recherche = signal('');
  readonly filtreStatut = signal('');
  readonly filtreType = signal('');
  readonly filtreDirection = signal<number | null>(null);
  readonly filtreDu = signal('');
  readonly filtreAu = signal('');
  readonly showFiltres = signal(false);
  readonly showExport = signal(false);
  readonly exportEnCours = signal(false);

  readonly tri = signal<Tri>('date');
  readonly croissant = signal(false);
  readonly page = signal(1);

  // Fenêtres
  readonly ouverteId = signal<number | null>(null);
  readonly ouverte = computed(() => this.demandes().find((d) => d.id === this.ouverteId()) ?? null);
  readonly formulaire = signal<{ demande: Demande | null } | null>(null);
  private lienDemande: number | null = null;

  readonly vues = computed(() => this.config().vues.map((v) => ({ ...v, nombre: this.demandes().filter(v.garde).length })));
  readonly types = computed(() =>
    [...new Set(this.demandes().map((d) => d.type).filter(Boolean))].map((cle) => ({ cle, libelle: libelleType(cle) }))
      .sort((a, b) => a.libelle.localeCompare(b.libelle)));
  readonly statuts = computed(() => this.config().statuts.filter((s) => this.demandes().some((d) => d.statut === s)));
  readonly directionsPresentes = computed(() => {
    const vues = new Map<number, DirectionInfo>();
    for (const d of this.demandes()) if (d.direction) vues.set(d.direction.iddirection, d.direction);
    return [...vues.values()].sort((a, b) => a.accronyme.localeCompare(b.accronyme));
  });

  readonly filtresActifs = computed(() => {
    const f: { libelle: string; retirer: () => void }[] = [];
    if (this.filtreStatut()) f.push({ libelle: libelleStatut(this.filtreStatut()), retirer: () => this.filtreStatut.set('') });
    if (this.filtreType()) f.push({ libelle: libelleType(this.filtreType()), retirer: () => this.filtreType.set('') });
    const dir = this.directionsPresentes().find((d) => d.iddirection === this.filtreDirection());
    if (dir) f.push({ libelle: `Direction ${dir.accronyme}`, retirer: () => this.filtreDirection.set(null) });
    if (this.filtreDu()) f.push({ libelle: `Depuis le ${this.jourFr(this.filtreDu())}`, retirer: () => this.filtreDu.set('') });
    if (this.filtreAu()) f.push({ libelle: `Jusqu'au ${this.jourFr(this.filtreAu())}`, retirer: () => this.filtreAu.set('') });
    return f;
  });

  readonly liste = computed(() => {
    const garde = this.config().vues.find((v) => v.cle === this.vue())!.garde;
    const terme = this.recherche().toLowerCase();
    const sens = this.croissant() ? 1 : -1;
    return this.demandes().filter((d) => {
      if (!garde(d)) return false;
      if (this.filtreStatut() && d.statut !== this.filtreStatut()) return false;
      if (this.filtreType() && d.type !== this.filtreType()) return false;
      if (this.filtreDirection() && d.direction?.iddirection !== this.filtreDirection()) return false;
      const date = this.dateFiltree(d);
      if (this.filtreDu() && date < this.filtreDu()) return false;
      if (this.filtreAu() && date > this.filtreAu()) return false;
      return !terme || `${d.nom} ${d.email} ${d.telephone} ${d.ifu} ${d.objet} ${d.typeLibelle} ${d.description} ${d.direction?.accronyme ?? ''}`
        .toLowerCase().includes(terme);
    }).sort((a, b) => sens * (this.tri() === 'nom' ? a.nom.localeCompare(b.nom) : a.creeLe.localeCompare(b.creeLe)));
  });

  readonly nbPages = computed(() => Math.max(1, Math.ceil(this.liste().length / PAR_PAGE)));
  readonly pageVue = computed(() => Math.min(this.page(), this.nbPages()));
  readonly lignes = computed(() => this.liste().slice((this.pageVue() - 1) * PAR_PAGE, this.pageVue() * PAR_PAGE));
  readonly etendue = computed(() => {
    const debut = (this.pageVue() - 1) * PAR_PAGE;
    return `${this.liste().length ? debut + 1 : 0}–${Math.min(debut + PAR_PAGE, this.liste().length)}`;
  });

  ngOnInit(): void {
    this.recherches.term$.pipe(debounceTime(200), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((t) => { this.recherche.set(t.trim()); this.page.set(1); });
    // Lien d'une notification ou d'un e-mail : …?open=12
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((p) => {
      this.recherches.activer();
      this.lienDemande = Number(p.get('open')) || null;
      if (this.demandes().length) this.suivreLien();
    });
    if (!this.droits().consulter) return;
    this.charger();
    this.http.get<any>(`${environment.apiUrl}/stages/directions`)
      .subscribe({ next: (r) => this.directions.set(r.data || []), error: () => {} });
  }

  charger(): void {
    this.chargement.set(true);
    this.erreur.set('');
    this.lire().subscribe({
      next: (lignes) => {
        this.demandes.set(lignes);
        this.chargement.set(false);
        this.suivreLien();
      },
      error: (e) => {
        this.erreur.set(e.error?.message || 'Les demandes n\'ont pas pu être chargées.');
        this.chargement.set(false);
      },
    });
  }

  private lire(): Observable<Demande[]> {
    const url = `${environment.apiUrl}/${this.config().api}`;
    const versListe = (lignes: any[]) => {
      const vues = new Map(lignes.map((b) => versDemande(this.module(), b)).map((d) => [d.id, d]));
      return [...vues.values()];
    };
    if (this.module() !== 'AUDIENCE') return this.http.get<any>(url).pipe(map((r) => versListe(r.data || [])));
    const lot = (page: number) => this.http.get<any>(url, { params: { limit: LOT_AUDIENCES, page } });
    return lot(1).pipe(
      switchMap((premier) => {
        const reste = Array.from({ length: Math.max(0, (premier.pagination?.totalPages ?? 1) - 1) }, (_, i) => lot(i + 2));
        return reste.length ? forkJoin(reste).pipe(map((suite) => [premier, ...suite])) : of([premier]);
      }),
      map((lots) => versListe(lots.flatMap((l) => l.data || []))),
    );
  }

  private suivreLien(): void {
    const id = this.lienDemande;
    if (!id) return;
    this.lienDemande = null;
    if (this.demandes().some((d) => d.id === id)) this.ouverteId.set(id);
    else this.toast.info('Demande introuvable', 'Elle a été supprimée ou redirigée vers une autre direction.');
  }

  choisirVue(cle: string): void { this.vue.set(cle); this.filtreStatut.set(''); this.page.set(1); }

  /** Un statut précis peut ne pas exister dans l'onglet ouvert : on cherche alors dans toutes les demandes. */
  choisirStatut(statut: string): void {
    this.filtreStatut.set(statut);
    if (statut) this.vue.set('TOUTES');
    this.page.set(1);
  }

  effacerFiltres(): void {
    this.filtreStatut.set(''); this.filtreType.set(''); this.filtreDirection.set(null); this.filtreDu.set(''); this.filtreAu.set('');
    this.page.set(1);
  }

  trier(par: Tri): void {
    if (this.tri() === par) this.croissant.update((c) => !c);
    else { this.tri.set(par); this.croissant.set(par === 'nom'); }
    this.page.set(1);
  }

  exporter(format: 'csv' | 'pdf'): void {
    this.showExport.set(false);
    if (this.exportEnCours()) return;
    this.exportEnCours.set(true);
    const { api } = this.config();
    this.http.get(`${environment.apiUrl}/${api}/export${format === 'pdf' ? '/pdf' : ''}`, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${this.config().titre.toLowerCase().replace(/\s+/g, '_')}.${format}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        this.exportEnCours.set(false);
      },
      error: () => { this.exportEnCours.set(false); this.toast.erreur('Export impossible', 'Réessayez dans un instant.'); },
    });
  }

  // Après une décision, la liste est relue sans être vidée ; la fiche reste ouverte si la demande est toujours visible.
  actualiser(): void { this.formulaire.set(null); this.charger(); }

  // Affichage
  readonly libelleStatut = libelleStatut;
  readonly ouverteEncore = estOuverte;
  readonly age = anciennete;
  readonly dateRetenue = dateRetenue;
  classeStatut(d: Demande): string { return classesStatut(d.statut, 'pastilleBordure'); }
  classePoint(d: Demande): string { return classesStatut(d.statut, 'point'); }
  enRetard(d: Demande): boolean { return estEnRetard(d, this.module()); }
  /** Audience : la date qui compte est celle de l'audience ; ailleurs, celle du dépôt. */
  dateFiltree(d: Demande): string { return this.module() === 'AUDIENCE' ? dateRetenue(d) : d.creeLe.slice(0, 10); }
  jourFr(iso: string): string { return iso.split('-').reverse().join('/'); }
  ageTexte(d: Demande): string {
    const j = anciennete(d);
    return j === 0 ? "aujourd'hui" : j === 1 ? 'hier' : `il y a ${j} jours`;
  }
  aDecider(d: Demande): boolean { return d.deCandidat && estOuverte(d) && (this.droits().valider || this.droits().rejeter); }
}
