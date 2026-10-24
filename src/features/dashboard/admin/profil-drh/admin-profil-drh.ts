// admin-profil-drh.ts — Administration du profil DRH : titulaire unique (le nommer sur un autre agent le
// retire du précédent), état de la signature et du cachet (jamais les images), intérims.
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AgentDrh, DrhService, VueDrh } from '../../../../core/services/drh.service';
import { InterimsDrh } from '../../../../shared/components/interims-drh/interims-drh';
import { ConfirmService } from '../../../../core/services/confirm.service';
import { ToastService } from '../../../../core/services/toast.service';

@Component({
  selector: 'app-admin-profil-drh',
  standalone: true,
  imports: [CommonModule, FormsModule, InterimsDrh],
  templateUrl: './admin-profil-drh.html',
})
export class AdminProfilDrh implements OnInit {
  private readonly toastService = inject(ToastService);
  vue: VueDrh | null = null;
  agents: AgentDrh[] = [];
  agentChoisi: number | null = null;
  modeNomination = false;
  erreur = '';
  envoi = false;

  private readonly confirmService = inject(ConfirmService);

  private demanderConfirmation(titre: string, message: string, confirmer: string, onConfirm: () => void, danger = false): void {
    this.confirmService.demander({ titre, message: message.replace(/<[^>]+>/g, ''), confirmer, danger }).then(ok => { if (ok) onConfirm(); });
  }

  constructor(private drhService: DrhService, private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.charger();
    this.drhService.getAgents(true).subscribe({ next: (res) => { this.agents = res.data; this.cdr.detectChanges(); } });
  }

  charger(): void {
    this.drhService.getVueAdmin().subscribe({
      next: (res) => { this.vue = res.data; this.cdr.detectChanges(); },
      error: (err) => { this.erreur = err.error?.message || 'Chargement impossible'; this.cdr.detectChanges(); },
    });
  }

  get signataireNom(): string {
    const s = this.vue?.signataireActif;
    if (!s || !this.vue) return '';
    if (s.type === 'TITULAIRE') return `${this.vue.titulaire?.prenom} ${this.vue.titulaire?.nom}`;
    const i = this.vue.interims.find(x => x.statut === 'EN_COURS');
    return i?.agent ? `${i.agent.prenom} ${i.agent.nom} (intérim)` : 'Intérimaire';
  }

  nommer(): void {
    if (!this.agentChoisi) { this.toastService.erreur('Choisissez un agent'); return; }
    const agent = this.agents.find(a => a.idagents === Number(this.agentChoisi));
    const ancien = this.vue?.titulaire;
    const message = ancien
      ? `Nommer <strong>${agent?.prenom} ${agent?.nom}</strong> DRH ? Le profil sera retiré à <strong>${ancien.prenom} ${ancien.nom}</strong> et sa signature effacée (le cachet est conservé).`
      : `Nommer <strong>${agent?.prenom} ${agent?.nom}</strong> DRH ? Il devra déposer sa signature et le cachet à sa prochaine connexion.`;
    this.demanderConfirmation(ancien ? 'Changer de DRH' : 'Nommer le DRH', message, 'Nommer', () => this.executerNomination());
  }

  private executerNomination(): void {
    this.envoi = true;
    this.erreur = '';
    this.drhService.nommerTitulaire(Number(this.agentChoisi)).subscribe({
      next: (res) => {
        this.envoi = false; this.vue = res.data; this.modeNomination = false; this.agentChoisi = null;
        this.toastService.succes('DRH titulaire nommé. Il devra se reconnecter pour déposer sa signature.');
        this.cdr.detectChanges();
      },
      error: (err) => { this.envoi = false; this.toastService.erreur(err.error?.message || 'Échec'); this.cdr.detectChanges(); },
    });
  }

  retirer(): void {
    const t = this.vue?.titulaire;
    if (!t) return;
    this.demanderConfirmation('Retirer le profil DRH', `Retirer le profil DRH à <strong>${t.prenom} ${t.nom}</strong> ? Sa signature sera effacée ; plus personne ne pourra signer.`, 'Retirer', () => {
      this.drhService.retirerTitulaire().subscribe({
        next: (res) => { this.vue = res.data; this.toastService.succes('Profil DRH retiré.'); this.cdr.detectChanges(); },
        error: (err) => { this.toastService.erreur(err.error?.message || 'Échec'); this.cdr.detectChanges(); },
      });
    });
  }

  formatDate(d: string | null | undefined): string {
    return d ? new Date(d).toLocaleDateString('fr-FR') : '';
  }
}
