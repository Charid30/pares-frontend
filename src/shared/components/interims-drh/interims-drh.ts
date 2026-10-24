// interims-drh.ts — Intérims du profil DRH : liste, nomination sur une période, arrêt.
// Utilisé par le DRH titulaire (espace agent) et par l'admin (même écran, routes /admin).
import { ChangeDetectorRef, Component, EventEmitter, Input, OnInit, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AgentDrh, DrhService, InterimDrh, VueDrh } from '../../../core/services/drh.service';
import { ConfirmService } from '../../../core/services/confirm.service';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'app-interims-drh',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './interims-drh.html',
})
export class InterimsDrh implements OnInit {
  private readonly toastService = inject(ToastService);
  @Input({ required: true }) vue!: VueDrh;
  @Input() admin = false;
  @Output() vueChange = new EventEmitter<VueDrh>();

  agents: AgentDrh[] = [];
  formulaireOuvert = false;
  agentId: number | null = null;
  dateDebut = '';
  dateFin = '';
  envoi = false;

  readonly aujourdhui = new Date().toISOString().slice(0, 10);
  readonly statuts: Record<InterimDrh['statut'], { libelle: string; classe: string }> = {
    EN_COURS: { libelle: 'En cours', classe: 'bg-green-50 text-green-700' },
    A_VENIR:  { libelle: 'À venir', classe: 'bg-blue-50 text-blue-700' },
    TERMINE:  { libelle: 'Terminé', classe: 'bg-gray-100 text-gray-600' },
    ARRETE:   { libelle: 'Arrêté', classe: 'bg-gray-100 text-gray-600' },
  };

  private readonly confirmService = inject(ConfirmService);

  private demanderConfirmation(titre: string, message: string, confirmer: string, onConfirm: () => void, danger = false): void {
    this.confirmService.demander({ titre, message: message.replace(/<[^>]+>/g, ''), confirmer, danger }).then(ok => { if (ok) onConfirm(); });
  }

  constructor(private drhService: DrhService, private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.drhService.getAgents(this.admin).subscribe({
      next: (res) => {
        this.agents = res.data.filter(a => a.idagents !== this.vue.titulaire?.idagents);
        this.cdr.detectChanges();
      },
    });
  }

  async nommer(): Promise<void> {
    if (!this.agentId || !this.dateDebut || !this.dateFin) { this.toastService.erreur('Choisissez l\'agent et la période'); return; }
    if (!(await this.confirmService.demander({ titre: 'Nommer l\'intérimaire', message: 'Pendant la période choisie, seul l\'intérimaire signera les conventions et attestations.', confirmer: 'Nommer' }))) return;
    this.envoi = true;
    this.drhService.nommerInterim({ agentId: Number(this.agentId), dateDebut: this.dateDebut, dateFin: this.dateFin }, this.admin).subscribe({
      next: (res) => {
        this.envoi = false;
        this.formulaireOuvert = false;
        this.agentId = null; this.dateDebut = ''; this.dateFin = '';
        this.vueChange.emit(res.data);
        this.cdr.detectChanges();
      },
      error: (err) => { this.envoi = false; this.toastService.erreur(err.error?.message || 'Échec'); this.cdr.detectChanges(); },
    });
  }

  arreter(interim: InterimDrh): void {
    const nom = interim.agent ? `${interim.agent.prenom} ${interim.agent.nom}` : 'cet agent';
    this.demanderConfirmation('Arrêter l\'intérim', `Arrêter l'intérim de <strong>${nom}</strong> ? Le DRH titulaire redevient signataire.`, 'Arrêter', () => {
      this.drhService.arreterInterim(interim.id, this.admin).subscribe({
        next: (res) => { this.vueChange.emit(res.data); this.cdr.detectChanges(); },
        error: (err) => { this.toastService.erreur(err.error?.message || 'Échec'); this.cdr.detectChanges(); },
      });
    });
  }

  formatDate(d: string | null): string {
    return d ? new Date(d).toLocaleDateString('fr-FR') : '';
  }
}
