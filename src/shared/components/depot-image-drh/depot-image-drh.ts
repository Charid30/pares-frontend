// depot-image-drh.ts — Dépôt d'une signature ou d'un cachet en photo (profil DRH) :
// photo (appareil photo du téléphone ou fichier) → fond rendu transparent (réglable) → aperçu → envoi.
import { ChangeDetectorRef, Component, EventEmitter, Input, OnDestroy, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DrhService } from '../../../core/services/drh.service';
import { EtatDrh } from '../../../core/services/auth.service';
import { chargerImage, preparerImage } from '../../utils/image-signature';
import { ToastService } from '../../../core/services/toast.service';
import { ConfirmService } from '../../../core/services/confirm.service';

@Component({
  selector: 'app-depot-image-drh',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './depot-image-drh.html',
})
export class DepotImageDrh implements OnDestroy {
  private readonly confirmService = inject(ConfirmService);
  private readonly toastService = inject(ToastService);
  @Input({ required: true }) type!: 'signature' | 'cachet';
  /** Une image existe déjà : le remplacement demande le mot de passe */
  @Input() remplacement = false;
  @Output() enregistre = new EventEmitter<EtatDrh>();
  @Output() annule = new EventEmitter<void>();

  seuil = 170;
  motDePasse = '';
  apercuUrl: string | null = null;
  envoi = false;
  private image: HTMLImageElement | null = null;
  private resultat: Blob | null = null;

  constructor(private drhService: DrhService, private cdr: ChangeDetectorRef) {}

  get libelle(): string { return this.type === 'cachet' ? 'le cachet' : 'votre signature'; }

  async choisirFichier(event: Event): Promise<void> {
    const fichier = (event.target as HTMLInputElement).files?.[0];
    if (!fichier) return;
    if (!fichier.type.startsWith('image/')) { this.toastService.erreur('Choisissez une photo (JPG, PNG…)'); this.cdr.detectChanges(); return; }
    try {
      this.image = await chargerImage(fichier);
      await this.actualiser();
    } catch {
      this.toastService.erreur('Image illisible : reprenez la photo');
      this.cdr.detectChanges();
    }
  }

  async actualiser(): Promise<void> {
    if (!this.image) return;
    this.resultat = await preparerImage(this.image, Number(this.seuil));
    this.libererApercu();
    this.apercuUrl = this.resultat ? URL.createObjectURL(this.resultat) : null;
    if (!this.resultat) this.toastService.erreur('Plus rien n\'apparaît : augmentez le réglage du fond');

    this.cdr.detectChanges();
  }

  async enregistrer(): Promise<void> {
    if (!this.resultat) { this.toastService.erreur('Prenez d\'abord une photo'); return; }
    if (this.remplacement && !this.motDePasse) { this.toastService.erreur('Saisissez votre mot de passe pour remplacer l\'image'); return; }
    if (!(await this.confirmService.demander({ titre: this.type === 'cachet' ? 'Enregistrer le cachet' : 'Enregistrer la signature', message: 'Cette image sera apposée sur les conventions et attestations que vous signerez.', confirmer: 'Enregistrer' }))) return;
    this.envoi = true;
    this.drhService.deposerImage(this.type, this.resultat, this.remplacement ? this.motDePasse : undefined).subscribe({
      next: (res) => { this.envoi = false; this.enregistre.emit(res.data); this.cdr.detectChanges(); },
      error: (err) => {
        this.envoi = false;
        this.toastService.erreur(err.error?.message || 'Échec de l\'enregistrement');
        this.cdr.detectChanges();
      },
    });
  }

  private libererApercu(): void {
    if (this.apercuUrl) URL.revokeObjectURL(this.apercuUrl);
    this.apercuUrl = null;
  }

  ngOnDestroy(): void { this.libererApercu(); }
}
