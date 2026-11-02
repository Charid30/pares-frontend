// admin-profil-drh.ts — Administration du profil DRH : compte dédié du titulaire (en créer un nouveau supprime
// le précédent), état de la signature et du cachet (jamais les images), intérims.
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CompteDrh, DrhService, VueDrh } from '../../../../core/services/drh.service';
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
  modeCompte = false;
  modeIdentite = false;
  compte: CompteDrh = { nom: '', prenom: '', email: '', titre: '', username: '', motDePasse: '' };
  identite: Pick<CompteDrh, 'nom' | 'prenom' | 'email' | 'titre'> = { nom: '', prenom: '', email: '', titre: '' };
  erreur = '';
  envoi = false;

  private readonly confirmService = inject(ConfirmService);

  private demanderConfirmation(titre: string, message: string, confirmer: string, onConfirm: () => void, danger = false): void {
    this.confirmService.demander({ titre, message: message.replace(/<[^>]+>/g, ''), confirmer, danger }).then(ok => { if (ok) onConfirm(); });
  }

  constructor(private drhService: DrhService, private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.drhService.getVueAdmin().subscribe({
      next: (res) => { this.vue = res.data; this.cdr.detectChanges(); },
      error: (err) => { this.erreur = err.error?.message || 'Chargement impossible'; this.cdr.detectChanges(); },
    });
  }

  get signataireNom(): string {
    const s = this.vue?.signataireActif;
    if (!s) return '';
    return s.type === 'INTERIM' ? `${s.nom} (intérim)` : s.nom;
  }

  ouvrirCompte(): void {
    this.compte = { nom: '', prenom: '', email: '', titre: '', username: '', motDePasse: '' };
    this.modeCompte = true;
    this.erreur = '';
  }

  ouvrirIdentite(): void {
    const t = this.vue?.titulaire;
    if (!t) return;
    this.identite = { nom: t.nom, prenom: t.prenom, email: t.email, titre: t.titre ?? '' };
    this.modeIdentite = true;
    this.erreur = '';
  }

  creerCompte(): void {
    const c = this.compte;
    if (!c.nom.trim() || !c.prenom.trim() || !c.email.trim() || !c.username.trim()) { this.toastService.erreur('Renseignez le nom, le prénom, l\'e-mail et le nom d\'utilisateur'); return; }
    if (c.motDePasse.length < 8) { this.toastService.erreur('Mot de passe de 8 caractères au minimum'); return; }
    const ancien = this.vue?.titulaire;
    const message = ancien
      ? `Créer le compte de ${c.prenom} ${c.nom} ? Le compte de ${ancien.prenom} ${ancien.nom} sera supprimé et sa signature effacée (le cachet est conservé).`
      : `Créer le compte de ${c.prenom} ${c.nom} ? Il devra déposer sa signature et le cachet à sa première connexion.`;
    this.demanderConfirmation(ancien ? 'Changer de DRH' : 'Créer le compte DRH', message, 'Créer', () => {
      this.envoi = true;
      this.drhService.creerCompte(c).subscribe({
        next: (res) => {
          this.envoi = false; this.vue = res.data; this.modeCompte = false;
          this.toastService.succes('Compte du DRH créé.');
          this.cdr.detectChanges();
        },
        error: (err) => { this.envoi = false; this.toastService.erreur(err.error?.message || 'Échec'); this.cdr.detectChanges(); },
      });
    });
  }

  enregistrerIdentite(): void {
    const i = this.identite;
    if (!i.nom.trim() || !i.prenom.trim() || !i.email.trim()) { this.toastService.erreur('Renseignez le nom, le prénom et l\'e-mail'); return; }
    this.demanderConfirmation('Modifier l\'identité', 'Ce nom et cette distinction seront imprimés sur les prochains documents.', 'Enregistrer', () => {
      this.envoi = true;
      this.drhService.modifierIdentite(i).subscribe({
        next: (res) => {
          this.envoi = false; this.vue = res.data; this.modeIdentite = false;
          this.toastService.succes('Identité enregistrée.');
          this.cdr.detectChanges();
        },
        error: (err) => { this.envoi = false; this.toastService.erreur(err.error?.message || 'Échec'); this.cdr.detectChanges(); },
      });
    });
  }

  retirer(): void {
    const t = this.vue?.titulaire;
    if (!t) return;
    this.demanderConfirmation('Retirer le profil DRH', `Retirer ${t.prenom} ${t.nom} ? Son compte sera supprimé et sa signature effacée ; plus personne ne pourra signer.`, 'Retirer', () => {
      this.drhService.retirerTitulaire().subscribe({
        next: (res) => { this.vue = res.data; this.toastService.succes('DRH retiré.'); this.cdr.detectChanges(); },
        error: (err) => { this.toastService.erreur(err.error?.message || 'Échec'); this.cdr.detectChanges(); },
      });
    });
  }

  formatDate(d: string | null | undefined): string {
    return d ? new Date(d).toLocaleDateString('fr-FR') : '';
  }
}
