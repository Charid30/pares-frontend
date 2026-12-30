// profil-drh.ts — Espace du DRH (titulaire ou intérimaire en cours) : signature et cachet à déposer
// (étape obligatoire à la connexion, voir drhEtapeGuard), puis gestion des intérims par le titulaire.
import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService, EtatDrh } from '../../../../../core/services/auth.service';
import { DrhService, VueDrh } from '../../../../../core/services/drh.service';
import { DepotImageDrh } from '../../../../../shared/components/depot-image-drh/depot-image-drh';
import { InterimsDrh } from '../../../../../shared/components/interims-drh/interims-drh';
import { ConfirmService } from '../../../../../core/services/confirm.service';
import { ToastService } from '../../../../../core/services/toast.service';

type TypeImage = 'signature' | 'cachet';

@Component({
  selector: 'app-profil-drh',
  standalone: true,
  imports: [CommonModule, FormsModule, DepotImageDrh, InterimsDrh],
  templateUrl: './profil-drh.html',
})
export class ProfilDrh implements OnInit, OnDestroy {
  private readonly toastService = inject(ToastService);
  private readonly confirmService = inject(ConfirmService);
  etat: EtatDrh | null = null;
  vue: VueDrh | null = null;
  images: Record<TypeImage, string | null> = { signature: null, cachet: null };
  enDepot: TypeImage | null = null;
  /** Image déposée, rouverte pour la retoucher (null : nouvelle photo) */
  aRetoucher: Blob | null = null;
  enSuppression: TypeImage | null = null;
  motDePasse = '';
  envoi = false;
  private readonly fichiers: Record<TypeImage, Blob | null> = { signature: null, cachet: null };
  readonly typesImage: TypeImage[] = ['signature', 'cachet'];

  constructor(
    private authService: AuthService,
    private drhService: DrhService,
    private router: Router,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.etat = this.authService.getCurrentUser()?.drh ?? null;
    this.drhService.getMonEtat().subscribe({
      next: (res) => { this.appliquerEtat(res.data); },
      error: () => this.router.navigateByUrl(this.authService.getDashboardRoute()),
    });
  }

  get etapesRequises(): string[] { return this.etat?.etapesRequises ?? []; }

  /** Le cachet n'est modifiable que par le titulaire, ou déposable par l'intérimaire s'il manque. */
  get peutDeposerCachet(): boolean {
    return !!this.etat && (this.etat.estTitulaire || this.etapesRequises.includes('CACHET'));
  }

  aDepose(type: TypeImage): boolean {
    return !this.etapesRequises.includes(type === 'signature' ? 'SIGNATURE' : 'CACHET');
  }

  private appliquerEtat(etat: EtatDrh | null): void {
    this.etat = etat;
    this.authService.setEtatDrh(etat);
    if (!etat) { this.router.navigateByUrl(this.authService.getDashboardRoute()); return; }
    (['signature', 'cachet'] as TypeImage[]).forEach(t => this.chargerImage(t));
    if (etat.estTitulaire) {
      this.drhService.getVueDrh().subscribe({ next: (res) => { this.vue = res.data; this.cdr.detectChanges(); } });
    }
    this.cdr.detectChanges();
  }

  private chargerImage(type: TypeImage): void {
    if (!this.aDepose(type)) { this.libererImage(type); return; }
    this.drhService.getImage(type).subscribe({
      next: (blob) => {
        this.libererImage(type);
        this.fichiers[type] = blob;
        this.images[type] = URL.createObjectURL(blob);
        this.cdr.detectChanges();
      },
      error: () => { this.libererImage(type); this.cdr.detectChanges(); },
    });
  }

  ouvrirDepot(type: TypeImage, retoucher = false): void {
    this.aRetoucher = retoucher ? this.fichiers[type] : null;
    this.enSuppression = null;
    this.enDepot = type;
  }

  ouvrirSuppression(type: TypeImage): void {
    this.enDepot = null;
    this.motDePasse = '';
    this.enSuppression = type;
  }

  async supprimer(type: TypeImage): Promise<void> {
    if (!this.motDePasse) { this.toastService.erreur('Saisissez votre mot de passe pour supprimer l\'image'); return; }
    const cachet = type === 'cachet';
    if (!(await this.confirmService.demander({
      titre: cachet ? 'Supprimer le cachet' : 'Supprimer la signature',
      message: `L'image sera effacée définitivement. Aucun document ne pourra être signé tant que ${cachet ? 'le cachet n\'est pas redéposé' : 'votre signature n\'est pas redéposée'}.`,
      detail: 'Les documents déjà signés ne changent pas.', confirmer: 'Supprimer', danger: true,
    }))) return;
    this.envoi = true;
    this.drhService.supprimerImage(type, this.motDePasse).subscribe({
      next: (res) => {
        this.envoi = false; this.enSuppression = null; this.motDePasse = '';
        this.toastService.succes(cachet ? 'Cachet supprimé' : 'Signature supprimée');
        this.appliquerEtat(res.data);
      },
      error: (err) => { this.envoi = false; this.toastService.erreur(err.error?.message || 'Échec de la suppression'); this.cdr.detectChanges(); },
    });
  }

  imageEnregistree(type: TypeImage, etat: EtatDrh): void {
    this.enDepot = null;
    const restaient = this.etapesRequises.length;
    this.appliquerEtat(etat);
    if (restaient && !etat.etapesRequises.length) {
      // Étape obligatoire terminée : accès à l'espace
      this.toastService.succes('Profil DRH complet', 'Votre signature et le cachet sont enregistrés.');
      this.router.navigateByUrl(this.authService.getDashboardRoute());
      return;
    }
    this.toastService.succes(type === 'cachet' ? 'Cachet enregistré' : 'Signature enregistrée');
    this.cdr.detectChanges();
  }


  formatDate(d: string | null | undefined): string {
    return d ? new Date(d).toLocaleDateString('fr-FR') : '';
  }

  private libererImage(type: TypeImage): void {
    if (this.images[type]) URL.revokeObjectURL(this.images[type]!);
    this.images[type] = null;
    this.fichiers[type] = null;
  }

  ngOnDestroy(): void {
    this.libererImage('signature');
    this.libererImage('cachet');
  }
}
