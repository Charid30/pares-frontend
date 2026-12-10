// drh-documents.ts — Documents à signer par le DRH (compte dédié, ou intérimaire depuis son espace agent).
// Le titulaire garde la consultation pendant un intérim, mais seul le signataire en fonction agit.
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DocumentGenere, DocumentGenereService } from '../../../core/services/document-genere.service';
import { ApercuPdf } from '../../../shared/components/apercu-pdf/apercu-pdf';
import { ConfirmService } from '../../../core/services/confirm.service';
import { ToastService } from '../../../core/services/toast.service';

type Onglet = 'A_SIGNER' | 'SIGNES';

@Component({
  selector: 'app-drh-documents',
  standalone: true,
  imports: [CommonModule, FormsModule, ApercuPdf],
  templateUrl: './drh-documents.html',
})
export class DrhDocuments implements OnInit {
  private readonly confirmService = inject(ConfirmService);
  private readonly toastService = inject(ToastService);

  documents: DocumentGenere[] = [];
  estSignataireActif = false;
  chargement = true;
  erreur = '';
  envoi = false;
  onglet: Onglet = 'A_SIGNER';
  ouvert: DocumentGenere | null = null;
  motif = '';
  modeRenvoi = false;

  constructor(private service: DocumentGenereService, private cdr: ChangeDetectorRef) {}

  ngOnInit(): void { this.charger(); }

  charger(): void {
    this.service.listerDrh().subscribe({
      next: (res) => {
        this.documents = res.data.documents;
        this.estSignataireActif = res.data.estSignataireActif;
        this.chargement = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.erreur = err.error?.message || 'Chargement impossible';
        this.chargement = false;
        this.cdr.detectChanges();
      },
    });
  }

  get aSigner(): DocumentGenere[] { return this.documents.filter(d => d.statut === 'SIGNATURE_DRH'); }
  get signes(): DocumentGenere[] { return this.documents.filter(d => d.statut === 'SIGNE'); }
  get liste(): DocumentGenere[] { return this.onglet === 'A_SIGNER' ? this.aSigner : this.signes; }

  libelle(d: DocumentGenere): string {
    if (d.typeDocument === 'ATTESTATION') return 'Attestation';
    return d.renouvellement ? 'Convention (renouvellement)' : 'Convention';
  }

  ouvrir(d: DocumentGenere): void {
    this.ouvert = d;
    this.modeRenvoi = false;
    this.motif = '';
  }

  async signer(): Promise<void> {
    const d = this.ouvert;
    if (!d) return;
    const ok = await this.confirmService.demander({
      titre: 'Signer le document',
      message: `Apposer votre signature et le cachet sur le document de ${d.candidat} ?`,
      detail: 'Le document partira aussitôt vers le dossier du candidat.',
      confirmer: 'Signer',
    });
    if (!ok) return;
    this.envoi = true;
    this.service.signer(d.id).subscribe({
      next: () => this.terminer('Document signé'),
      error: (err) => this.echec(err),
    });
  }

  async renvoyer(): Promise<void> {
    const d = this.ouvert;
    if (!d) return;
    if (!this.motif.trim()) { this.toastService.erreur('Indiquez le motif du renvoi'); return; }
    const ok = await this.confirmService.demander({
      titre: 'Renvoyer aux agents RH',
      message: `Renvoyer le document de ${d.candidat} pour correction ?`,
      confirmer: 'Renvoyer',
      danger: true,
    });
    if (!ok) return;
    this.envoi = true;
    this.service.retourner(d.id, this.motif.trim()).subscribe({
      next: () => this.terminer('Document renvoyé aux agents RH'),
      error: (err) => this.echec(err),
    });
  }

  private terminer(message: string): void {
    this.envoi = false;
    this.ouvert = null;
    this.toastService.succes(message);
    this.charger();
  }

  private echec(err: { error?: { message?: string } }): void {
    this.envoi = false;
    this.toastService.erreur(err.error?.message || 'Échec');
    this.cdr.detectChanges();
  }

  formatDate(d: string | null | undefined): string {
    return d ? new Date(d).toLocaleDateString('fr-FR') : '';
  }
}
