// admin-profil-drh.ts — Administration du profil DRH : titulaire (agent existant, qui garde son compte, ou compte
// dédié, supprimé au changement de titulaire), état de la signature et du cachet (jamais les images), intérims.
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CompteDrh, CompteExistantDrh, DrhService, VueDrh } from '../../../../core/services/drh.service';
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
  /** Désignation du titulaire : un agent existant ou un nouveau compte. */
  source: 'EXISTANT' | 'NOUVEAU' = 'EXISTANT';
  comptes: CompteExistantDrh[] = [];
  chargementComptes = false;
  choisi: CompteExistantDrh | null = null;
  recherche = '';
  titreExistant = '';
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
    this.source = 'EXISTANT';
    this.choisi = null;
    this.recherche = '';
    this.titreExistant = '';
    this.chargementComptes = true;
    this.drhService.getComptes().subscribe({
      next: (res) => { this.comptes = res.data; this.chargementComptes = false; this.cdr.detectChanges(); },
      error: (err) => { this.chargementComptes = false; this.toastService.erreur(err.error?.message || 'Liste des agents indisponible'); this.cdr.detectChanges(); },
    });
  }

  /** Recherche sans tenir compte des accents ni des majuscules. */
  get comptesProposes(): CompteExistantDrh[] {
    const simplifier = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const mots = simplifier(this.recherche).split(/\s+/).filter(Boolean);
    return this.comptes.filter(c => {
      const texte = simplifier([c.nom, c.prenom, c.matricule, c.username, c.email, c.direction].join(' '));
      return mots.every(m => texte.includes(m));
    });
  }

  /** Ce que devient le titulaire remplacé ou retiré. */
  private sortDuTitulaire(): string {
    const t = this.vue?.titulaire;
    if (!t) return '';
    return t.compteAgent
      ? `${t.prenom} ${t.nom} garde son compte d'agent, mais ne signe plus ; sa signature est effacée.`
      : `Le compte de ${t.prenom} ${t.nom} sera supprimé et sa signature effacée.`;
  }

  nommerExistant(): void {
    const c = this.choisi;
    if (!c) return;
    const message = [`Nommer ${c.prenom} ${c.nom} DRH ? Son compte, son mot de passe et ses droits d'agent restent les mêmes. Sa signature (et le cachet s'il manque) sera demandée à sa prochaine connexion.`,
      this.sortDuTitulaire()].filter(Boolean).join(' ');
    this.demanderConfirmation(this.vue?.titulaire ? 'Changer de DRH' : 'Désigner le DRH', message, 'Nommer', () => {
      this.envoi = true;
      this.drhService.nommerExistant({ agentId: c.idagents, titre: this.titreExistant }).subscribe({
        next: (res) => {
          this.envoi = false; this.vue = res.data; this.modeCompte = false;
          this.toastService.succes(`${c.prenom} ${c.nom} est DRH titulaire.`);
          this.cdr.detectChanges();
        },
        error: (err) => { this.envoi = false; this.toastService.erreur(err.error?.message || 'Échec'); this.cdr.detectChanges(); },
      });
    });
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
      ? `Créer le compte de ${c.prenom} ${c.nom} ? ${this.sortDuTitulaire()} Le cachet est conservé.`
      : `Créer le compte de ${c.prenom} ${c.nom} ? La signature et le cachet seront demandés à la première connexion.`;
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

  supprimerImage(type: 'signature' | 'cachet'): void {
    const cachet = type === 'cachet';
    this.demanderConfirmation(cachet ? 'Supprimer le cachet' : 'Supprimer la signature du titulaire',
      `L'image sera effacée définitivement et redemandée au DRH titulaire. ${cachet ? 'Aucun document ne pourra être signé' : 'Le titulaire ne pourra signer aucun document'} d'ici là. Les documents déjà signés ne changent pas.`,
      'Supprimer', () => {
        this.drhService.supprimerImageAdmin(type).subscribe({
          next: (res) => { this.vue = res.data; this.toastService.succes(cachet ? 'Cachet supprimé.' : 'Signature supprimée.'); this.cdr.detectChanges(); },
          error: (err) => { this.toastService.erreur(err.error?.message || 'Échec'); this.cdr.detectChanges(); },
        });
      }, true);
  }

  retirer(): void {
    const t = this.vue?.titulaire;
    if (!t) return;
    this.demanderConfirmation('Retirer le profil DRH', `Retirer ${t.prenom} ${t.nom} ? ${this.sortDuTitulaire()} Plus personne ne pourra signer.`, 'Retirer', () => {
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
