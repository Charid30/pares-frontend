// depot-image-drh.ts — Dépôt d'une signature ou d'un cachet en photo (profil DRH) :
// photo (appareil photo du téléphone ou fichier) → fond rendu transparent (réglable) → gomme → aperçu → envoi.
// Avec `existante` : retouche de l'image déjà déposée (gomme seulement, le fond est déjà retiré).
import { ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, OnInit, Output, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DrhService } from '../../../core/services/drh.service';
import { EtatDrh } from '../../../core/services/auth.service';
import { Effacement, ImagePreparee, appliquerEffacement, chargerImage, enPng, preparerToile } from '../../utils/image-signature';
import { ToastService } from '../../../core/services/toast.service';
import { ConfirmService } from '../../../core/services/confirm.service';

@Component({
  selector: 'app-depot-image-drh',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './depot-image-drh.html',
})
export class DepotImageDrh implements OnInit {
  private readonly confirmService = inject(ConfirmService);
  private readonly toastService = inject(ToastService);
  @Input({ required: true }) type!: 'signature' | 'cachet';
  /** Une image existe déjà : le remplacement demande le mot de passe */
  @Input() remplacement = false;
  /** Retouche : image déjà déposée, à corriger sans reprendre de photo */
  @Input() existante: Blob | null = null;
  @Output() enregistre = new EventEmitter<EtatDrh>();
  @Output() annule = new EventEmitter<void>();

  seuil = 170;
  motDePasse = '';
  envoi = false;
  outil: 'trait' | 'zone' = 'trait';
  taille = 12;
  effacements: Effacement[] = [];
  prete: ImagePreparee | null = null;
  image: HTMLImageElement | null = null;
  private enCours: Effacement | null = null;
  private depart = { x: 0, y: 0 };
  @ViewChild('toile') private toile?: ElementRef<HTMLCanvasElement>;

  constructor(private drhService: DrhService, private cdr: ChangeDetectorRef) {}

  async ngOnInit(): Promise<void> {
    if (!this.existante) return;
    try {
      this.image = await chargerImage(this.existante);
      this.actualiser();
    } catch {
      this.toastService.erreur('Image illisible : remplacez-la par une nouvelle photo');
    }
  }

  get libelle(): string { return this.type === 'cachet' ? 'le cachet' : 'votre signature'; }

  async choisirFichier(event: Event): Promise<void> {
    const fichier = (event.target as HTMLInputElement).files?.[0];
    if (!fichier) return;
    if (!fichier.type.startsWith('image/')) { this.toastService.erreur('Choisissez une photo (JPG, PNG…)'); this.cdr.detectChanges(); return; }
    try {
      this.image = await chargerImage(fichier);
      this.existante = null; // nouvelle photo : le fond est de nouveau à retirer
      this.effacements = [];
      this.actualiser();
    } catch {
      this.toastService.erreur('Image illisible : reprenez la photo');
      this.cdr.detectChanges();
    }
  }

  actualiser(): void {
    if (!this.image) return;
    const preparer = () => preparerToile(this.image!, this.existante ? null : Number(this.seuil), this.effacements);
    this.prete = preparer();
    if (!this.prete && this.effacements.length) {
      this.effacements = this.effacements.slice(0, -1);
      this.prete = preparer();
      this.toastService.erreur('Tout serait effacé : il doit rester une partie de l\'image');
    } else if (!this.prete) {
      this.toastService.erreur('Plus rien n\'apparaît : augmentez le réglage du fond');
    }
    this.cdr.detectChanges();
    this.dessiner();
  }

  private dessiner(): void {
    const toile = this.toile?.nativeElement;
    if (!toile || !this.prete) return;
    toile.width = this.prete.toile.width; // vide aussi la toile
    toile.height = this.prete.toile.height;
    const ctx = toile.getContext('2d')!;
    ctx.drawImage(this.prete.toile, 0, 0);
    if (!this.enCours) return;
    ctx.translate(-this.prete.x0, -this.prete.y0);
    if (this.enCours.type === 'trait') { appliquerEffacement(ctx, this.enCours); return; }
    const z = this.enCours;
    ctx.fillStyle = 'rgba(192, 57, 43, 0.15)';
    ctx.strokeStyle = '#c0392b';
    ctx.fillRect(z.x, z.y, z.l, z.h);
    ctx.strokeRect(z.x, z.y, z.l, z.h);
  }

  /** Position du doigt ou de la souris dans l'image réduite. */
  private position(e: PointerEvent): { x: number; y: number } {
    const toile = this.toile!.nativeElement;
    const cadre = toile.getBoundingClientRect();
    return {
      x: (e.clientX - cadre.left) * (toile.width / cadre.width) + this.prete!.x0,
      y: (e.clientY - cadre.top) * (toile.height / cadre.height) + this.prete!.y0,
    };
  }

  commencer(e: PointerEvent): void {
    if (!this.prete || this.envoi || e.button) return;
    e.preventDefault();
    const toile = this.toile!.nativeElement;
    toile.setPointerCapture?.(e.pointerId);
    const p = this.depart = this.position(e);
    // Gomme de la taille affichée, quelle que soit la réduction de l'image à l'écran
    const echelle = toile.width / toile.getBoundingClientRect().width;
    this.enCours = this.outil === 'zone'
      ? { type: 'zone', x: p.x, y: p.y, l: 0, h: 0 }
      : { type: 'trait', rayon: (Number(this.taille) / 2) * echelle, points: [p] };
    this.dessiner();
  }

  continuer(e: PointerEvent): void {
    if (!this.enCours) return;
    const p = this.position(e);
    if (this.enCours.type === 'trait') this.enCours.points.push(p);
    else {
      Object.assign(this.enCours, {
        x: Math.min(p.x, this.depart.x), y: Math.min(p.y, this.depart.y),
        l: Math.abs(p.x - this.depart.x), h: Math.abs(p.y - this.depart.y),
      });
    }
    this.dessiner();
  }

  terminer(annuler = false): void {
    const e = this.enCours;
    if (!e) return;
    this.enCours = null;
    if (!annuler && (e.type === 'trait' || (e.l > 1 && e.h > 1))) this.effacements = [...this.effacements, e];
    this.actualiser();
  }

  annulerEffacement(tout = false): void {
    this.effacements = tout ? [] : this.effacements.slice(0, -1);
    this.actualiser();
  }

  async enregistrer(): Promise<void> {
    if (!this.prete) { this.toastService.erreur('Prenez d\'abord une photo'); return; }
    if (this.remplacement && !this.motDePasse) { this.toastService.erreur('Saisissez votre mot de passe pour modifier l\'image'); return; }
    if (!(await this.confirmService.demander({ titre: this.type === 'cachet' ? 'Enregistrer le cachet' : 'Enregistrer la signature', message: 'Cette image sera apposée sur les conventions et attestations que vous signerez.', confirmer: 'Enregistrer' }))) return;
    const png = await enPng(this.prete.toile);
    if (!png) { this.toastService.erreur('Image impossible à préparer : reprenez la photo'); return; }
    this.envoi = true;
    this.drhService.deposerImage(this.type, png, this.remplacement ? this.motDePasse : undefined).subscribe({
      next: (res) => { this.envoi = false; this.enregistre.emit(res.data); this.cdr.detectChanges(); },
      error: (err) => {
        this.envoi = false;
        this.toastService.erreur(err.error?.message || 'Échec de l\'enregistrement');
        this.cdr.detectChanges();
      },
    });
  }
}
