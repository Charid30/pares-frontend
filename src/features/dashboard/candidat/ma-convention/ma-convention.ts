// ma-convention.ts — Le candidat lit sa convention, signe une feuille (« Lu et approuvé » + signature),
// la prend en photo et la joint. La photo est préparée dans le navigateur : fond rendu transparent, recadrage.
import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DocumentGenere, DocumentGenereService } from '../../../../core/services/document-genere.service';
import { chargerImage, preparerImage } from '../../../../shared/utils/image-signature';
import { ApercuPdf } from '../../../../shared/components/apercu-pdf/apercu-pdf';
import { ConfirmService } from '../../../../core/services/confirm.service';
import { ToastService } from '../../../../core/services/toast.service';

const TAILLE_MAX_PNG = 1024 * 1024; // 1 Mo, contrôlé aussi par le serveur

@Component({
  selector: 'app-ma-convention',
  standalone: true,
  imports: [CommonModule, FormsModule, ApercuPdf],
  templateUrl: './ma-convention.html',
})
export class MaConvention implements OnInit, OnDestroy {
  private readonly confirmService = inject(ConfirmService);
  private readonly toastService = inject(ToastService);

  documents: DocumentGenere[] = [];
  chargement = true;
  erreur = '';
  ouvert: DocumentGenere | null = null;

  // Photo en cours de préparation
  enDepot: DocumentGenere | null = null;
  photo: HTMLImageElement | null = null;
  seuil = 170;
  apercuUrl: string | null = null;
  preparee: Blob | null = null;
  messagePhoto = '';
  envoi = false;

  constructor(private service: DocumentGenereService, private cdr: ChangeDetectorRef) {}

  ngOnInit(): void { this.charger(); }

  charger(): void {
    this.service.listerCandidat().subscribe({
      next: (res) => { this.documents = res.data; this.chargement = false; this.cdr.detectChanges(); },
      error: (err) => { this.erreur = err.error?.message || 'Chargement impossible'; this.chargement = false; this.cdr.detectChanges(); },
    });
  }

  etape(d: DocumentGenere): string {
    switch (d.statut) {
      case 'SIGNATURE_CANDIDAT': return 'À signer';
      case 'VERIFICATION_RH': return 'Signature en vérification';
      case 'SIGNATURE_DRH': return 'Chez le DRH';
      case 'A_CORRIGER': return 'En correction';
      default: return 'Signée';
    }
  }

  commencer(d: DocumentGenere): void {
    this.reinitialiser();
    this.enDepot = d;
  }

  annuler(): void {
    this.reinitialiser();
    this.enDepot = null;
  }

  private reinitialiser(): void {
    if (this.apercuUrl) URL.revokeObjectURL(this.apercuUrl);
    this.apercuUrl = null;
    this.preparee = null;
    this.photo = null;
    this.messagePhoto = '';
    this.seuil = 170;
  }

  async choisirPhoto(event: Event): Promise<void> {
    const fichier = (event.target as HTMLInputElement).files?.[0];
    if (!fichier) return;
    if (!fichier.type.startsWith('image/')) { this.messagePhoto = 'Choisissez une photo.'; this.cdr.detectChanges(); return; }
    try {
      this.photo = await chargerImage(fichier);
      await this.preparer();
    } catch {
      this.messagePhoto = 'Photo illisible : essayez avec une autre photo.';
      this.cdr.detectChanges();
    }
  }

  async preparer(): Promise<void> {
    if (!this.photo) return;
    const blob = await preparerImage(this.photo, Number(this.seuil));
    if (this.apercuUrl) URL.revokeObjectURL(this.apercuUrl);
    this.apercuUrl = null;
    this.preparee = null;
    if (!blob) {
      this.messagePhoto = 'Rien de lisible sur la photo : augmentez le réglage ou reprenez la photo.';
    } else if (blob.size > TAILLE_MAX_PNG) {
      this.messagePhoto = 'Photo trop lourde : reprenez-la de plus près, sur une feuille blanche bien éclairée.';
    } else {
      this.messagePhoto = '';
      this.preparee = blob;
      this.apercuUrl = URL.createObjectURL(blob);
    }
    this.cdr.detectChanges();
  }

  async envoyer(): Promise<void> {
    if (!this.enDepot || !this.preparee) return;
    const ok = await this.confirmService.demander({
      titre: 'Envoyer ma signature',
      message: 'Votre signature sera placée sur la convention, qui sera vérifiée par les agents RH.',
      detail: 'Vérifiez que la mention « Lu et approuvé » et votre signature sont lisibles sur l\'aperçu.',
      confirmer: 'Envoyer',
    });
    if (!ok) return;
    this.envoi = true;
    this.service.deposerSignature(this.enDepot.id, this.preparee).subscribe({
      next: () => {
        this.envoi = false;
        this.annuler();
        this.toastService.succes('Signature envoyée');
        this.charger();
      },
      error: (err) => {
        this.envoi = false;
        this.toastService.erreur(err.error?.message || 'Échec de l\'envoi');
        this.cdr.detectChanges();
      },
    });
  }

  formatDate(d: string | null | undefined): string {
    return d ? new Date(d).toLocaleDateString('fr-FR') : '';
  }

  ngOnDestroy(): void { this.reinitialiser(); }
}
