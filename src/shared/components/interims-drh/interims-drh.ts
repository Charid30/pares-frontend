// interims-drh.ts — Intérims du profil DRH : liste, nomination sur une période, arrêt.
// Utilisé par le DRH titulaire (espace agent) et par l'admin (même écran, routes /admin).
import { ChangeDetectorRef, Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AgentDrh, DrhService, InterimDrh, VueDrh } from '../../../core/services/drh.service';

@Component({
  selector: 'app-interims-drh',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './interims-drh.html',
})
export class InterimsDrh implements OnInit {
  @Input({ required: true }) vue!: VueDrh;
  @Input() admin = false;
  @Output() vueChange = new EventEmitter<VueDrh>();

  agents: AgentDrh[] = [];
  formulaireOuvert = false;
  agentId: number | null = null;
  dateDebut = '';
  dateFin = '';
  erreur = '';
  envoi = false;

  readonly aujourdhui = new Date().toISOString().slice(0, 10);
  readonly statuts: Record<InterimDrh['statut'], { libelle: string; classe: string }> = {
    EN_COURS: { libelle: 'En cours', classe: 'bg-green-50 text-green-700' },
    A_VENIR:  { libelle: 'À venir', classe: 'bg-blue-50 text-blue-700' },
    TERMINE:  { libelle: 'Terminé', classe: 'bg-gray-100 text-gray-600' },
    ARRETE:   { libelle: 'Arrêté', classe: 'bg-gray-100 text-gray-600' },
  };

  constructor(private drhService: DrhService, private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.drhService.getAgents(this.admin).subscribe({
      next: (res) => {
        this.agents = res.data.filter(a => a.idagents !== this.vue.titulaire?.idagents);
        this.cdr.detectChanges();
      },
    });
  }

  nommer(): void {
    if (!this.agentId || !this.dateDebut || !this.dateFin) { this.erreur = 'Choisissez l\'agent et la période'; return; }
    this.envoi = true;
    this.erreur = '';
    this.drhService.nommerInterim({ agentId: Number(this.agentId), dateDebut: this.dateDebut, dateFin: this.dateFin }, this.admin).subscribe({
      next: (res) => {
        this.envoi = false;
        this.formulaireOuvert = false;
        this.agentId = null; this.dateDebut = ''; this.dateFin = '';
        this.vueChange.emit(res.data);
        this.cdr.detectChanges();
      },
      error: (err) => { this.envoi = false; this.erreur = err.error?.message || 'Échec'; this.cdr.detectChanges(); },
    });
  }

  arreter(interim: InterimDrh): void {
    const nom = interim.agent ? `${interim.agent.prenom} ${interim.agent.nom}` : 'cet agent';
    if (!confirm(`Arrêter l'intérim de ${nom} ? Le DRH titulaire redevient signataire.`)) return;
    this.drhService.arreterInterim(interim.id, this.admin).subscribe({
      next: (res) => { this.vueChange.emit(res.data); this.cdr.detectChanges(); },
      error: (err) => { this.erreur = err.error?.message || 'Échec'; this.cdr.detectChanges(); },
    });
  }

  formatDate(d: string | null): string {
    return d ? new Date(d).toLocaleDateString('fr-FR') : '';
  }
}
