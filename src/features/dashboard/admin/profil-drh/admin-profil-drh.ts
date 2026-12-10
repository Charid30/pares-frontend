// admin-profil-drh.ts — Administration du profil DRH : titulaire unique (le nommer sur un autre agent le
// retire du précédent), état de la signature et du cachet (jamais les images), intérims.
import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AgentDrh, DrhService, VueDrh } from '../../../../core/services/drh.service';
import { InterimsDrh } from '../../../../shared/components/interims-drh/interims-drh';

@Component({
  selector: 'app-admin-profil-drh',
  standalone: true,
  imports: [CommonModule, FormsModule, InterimsDrh],
  templateUrl: './admin-profil-drh.html',
})
export class AdminProfilDrh implements OnInit {
  vue: VueDrh | null = null;
  agents: AgentDrh[] = [];
  agentChoisi: number | null = null;
  modeNomination = false;
  erreur = '';
  succes = '';
  envoi = false;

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
    if (!this.agentChoisi) { this.erreur = 'Choisissez un agent'; return; }
    const agent = this.agents.find(a => a.idagents === Number(this.agentChoisi));
    const ancien = this.vue?.titulaire;
    const message = ancien
      ? `Nommer ${agent?.prenom} ${agent?.nom} DRH ? Le profil sera retiré à ${ancien.prenom} ${ancien.nom} et sa signature effacée (le cachet est conservé).`
      : `Nommer ${agent?.prenom} ${agent?.nom} DRH ? Il devra déposer sa signature à sa prochaine connexion.`;
    if (!confirm(message)) return;
    this.envoi = true;
    this.erreur = '';
    this.drhService.nommerTitulaire(Number(this.agentChoisi)).subscribe({
      next: (res) => {
        this.envoi = false; this.vue = res.data; this.modeNomination = false; this.agentChoisi = null;
        this.succes = 'DRH titulaire nommé. Il devra se reconnecter pour déposer sa signature.';
        this.cdr.detectChanges();
      },
      error: (err) => { this.envoi = false; this.erreur = err.error?.message || 'Échec'; this.cdr.detectChanges(); },
    });
  }

  retirer(): void {
    const t = this.vue?.titulaire;
    if (!t || !confirm(`Retirer le profil DRH à ${t.prenom} ${t.nom} ? Sa signature sera effacée ; plus personne ne pourra signer.`)) return;
    this.drhService.retirerTitulaire().subscribe({
      next: (res) => { this.vue = res.data; this.succes = 'Profil DRH retiré.'; this.cdr.detectChanges(); },
      error: (err) => { this.erreur = err.error?.message || 'Échec'; this.cdr.detectChanges(); },
    });
  }

  formatDate(d: string | null | undefined): string {
    return d ? new Date(d).toLocaleDateString('fr-FR') : '';
  }
}
