// profil-drh.ts — Espace du DRH (titulaire ou intérimaire en cours) : signature et cachet à déposer
// (étape obligatoire à la connexion, voir drhEtapeGuard), puis gestion des intérims par le titulaire.
import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { AuthService, EtatDrh } from '../../../../../core/services/auth.service';
import { DrhService, VueDrh } from '../../../../../core/services/drh.service';
import { DepotImageDrh } from '../../../../../shared/components/depot-image-drh/depot-image-drh';
import { InterimsDrh } from '../../../../../shared/components/interims-drh/interims-drh';

type TypeImage = 'signature' | 'cachet';

@Component({
  selector: 'app-profil-drh',
  standalone: true,
  imports: [CommonModule, DepotImageDrh, InterimsDrh],
  templateUrl: './profil-drh.html',
})
export class ProfilDrh implements OnInit, OnDestroy {
  etat: EtatDrh | null = null;
  vue: VueDrh | null = null;
  images: Record<TypeImage, string | null> = { signature: null, cachet: null };
  enDepot: TypeImage | null = null;
  readonly typesImage: TypeImage[] = ['signature', 'cachet'];
  messageSucces = '';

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
      error: () => this.router.navigate(['/dashboard/agent']),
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
    if (!etat) { this.router.navigate(['/dashboard/agent']); return; }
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
        this.images[type] = URL.createObjectURL(blob);
        this.cdr.detectChanges();
      },
      error: () => { this.libererImage(type); this.cdr.detectChanges(); },
    });
  }

  imageEnregistree(type: TypeImage, etat: EtatDrh): void {
    this.enDepot = null;
    const restaient = this.etapesRequises.length;
    this.appliquerEtat(etat);
    this.messageSucces = type === 'cachet' ? 'Cachet enregistré.' : 'Signature enregistrée.';
    if (restaient && !etat.etapesRequises.length) {
      this.messageSucces += ' Votre profil DRH est complet : vous pouvez accéder à votre espace.';
    }
    this.cdr.detectChanges();
  }

  allerAuTableauDeBord(): void { this.router.navigate(['/dashboard/agent']); }

  formatDate(d: string | null | undefined): string {
    return d ? new Date(d).toLocaleDateString('fr-FR') : '';
  }

  private libererImage(type: TypeImage): void {
    if (this.images[type]) URL.revokeObjectURL(this.images[type]!);
    this.images[type] = null;
  }

  ngOnDestroy(): void {
    this.libererImage('signature');
    this.libererImage('cachet');
  }
}
