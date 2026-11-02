// documents-generes.ts — Agents RH et admin : préparer les conventions et attestations, vérifier la signature
// du candidat, suivre ce qui est chez le candidat ou chez le DRH. Joindre un PDF à la main reste possible
// depuis les écrans de stage et sort le dossier de ce circuit.
import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  ChampsDocument, DocumentGenere, DocumentGenereService, DossierAPreparer, LIBELLES_STATUT_DOCUMENT, StatutDocumentGenere,
} from '../../../../../core/services/document-genere.service';
import { classesStatut } from '../../../../../core/constants/statuts';
import { ApercuPdf } from '../../../../../shared/components/apercu-pdf/apercu-pdf';
import { ConfirmService } from '../../../../../core/services/confirm.service';
import { ToastService } from '../../../../../core/services/toast.service';
import { SearchService } from '../../../../../core/services/search.service';
import { Subscription } from 'rxjs';

type Onglet = 'A_PREPARER' | StatutDocumentGenere;

@Component({
  selector: 'app-documents-generes',
  standalone: true,
  imports: [CommonModule, FormsModule, ApercuPdf],
  templateUrl: './documents-generes.html',
})
export class DocumentsGeneres implements OnInit, OnDestroy {
  private readonly confirmService = inject(ConfirmService);
  private readonly toastService = inject(ToastService);
  private readonly searchService = inject(SearchService);
  private recherche?: Subscription;

  readonly onglets: { id: Onglet; libelle: string }[] = [
    { id: 'A_PREPARER', libelle: 'À préparer' },
    { id: 'VERIFICATION_RH', libelle: LIBELLES_STATUT_DOCUMENT.VERIFICATION_RH },
    { id: 'A_CORRIGER', libelle: LIBELLES_STATUT_DOCUMENT.A_CORRIGER },
    { id: 'SIGNATURE_CANDIDAT', libelle: LIBELLES_STATUT_DOCUMENT.SIGNATURE_CANDIDAT },
    { id: 'SIGNATURE_DRH', libelle: LIBELLES_STATUT_DOCUMENT.SIGNATURE_DRH },
    { id: 'SIGNE', libelle: LIBELLES_STATUT_DOCUMENT.SIGNE },
  ];
  readonly libelles = LIBELLES_STATUT_DOCUMENT;

  onglet: Onglet = 'A_PREPARER';
  aPreparer: DossierAPreparer[] = [];
  documents: DocumentGenere[] = [];
  terme = '';
  chargement = true;
  erreur = '';
  envoi = false;

  // Formulaire : un nouveau dossier ou un document à corriger
  dossier: DossierAPreparer | null = null;
  aCorriger: DocumentGenere | null = null;
  champs: ChampsDocument = {};
  erreurFormulaire = '';

  // Lecture et vérification de la signature
  ouvert: DocumentGenere | null = null;
  motif = '';
  modeRefus = false;

  constructor(private service: DocumentGenereService, private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.charger();
    this.recherche = this.searchService.term$.subscribe((t) => { this.terme = (t || '').toLowerCase(); this.cdr.detectChanges(); });
  }

  ngOnDestroy(): void { this.recherche?.unsubscribe(); }

  charger(): void {
    this.service.lister().subscribe({
      next: (res) => {
        this.aPreparer = res.data.aPreparer;
        this.documents = res.data.documents;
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

  private correspond(candidat: string): boolean {
    return !this.terme || candidat.toLowerCase().includes(this.terme);
  }

  nombre(o: Onglet): number {
    return o === 'A_PREPARER' ? this.aPreparer.length : this.documents.filter(d => d.statut === o).length;
  }

  get dossiersAffiches(): DossierAPreparer[] { return this.aPreparer.filter(d => this.correspond(d.candidat)); }
  get documentsAffiches(): DocumentGenere[] {
    return this.documents.filter(d => d.statut === this.onglet && this.correspond(d.candidat));
  }

  libelleType(d: { typeDocument: string; renouvellement: boolean }): string {
    if (d.typeDocument === 'ATTESTATION') return 'Attestation';
    return d.renouvellement ? 'Convention (renouvellement)' : 'Convention';
  }

  classeStatut(statut: string): string { return classesStatut(statut, 'pastille'); }

  // ── Préparation ────────────────────────────────────────────────────────────
  preparer(d: DossierAPreparer): void {
    this.dossier = d;
    this.aCorriger = null;
    this.erreurFormulaire = '';
    this.champs = { telephone: d.telephone, maitreStage: d.maitreStage, genreMaitre: null, dateDebut: d.dateDebut, dateFin: d.dateFin, dureeMois: d.dureeMois };
  }

  corriger(d: DocumentGenere): void {
    this.aCorriger = d;
    this.dossier = null;
    this.erreurFormulaire = '';
    this.champs = {
      diplome: d.diplome ?? '', optionDiplome: d.optionDiplome ?? '', telephone: d.telephone ?? '', maitreStage: d.maitreStage ?? '',
      genreMaitre: d.genreMaitre, fonctionMaitre: d.fonctionMaitre ?? '', numeroAttestation: d.numeroAttestation ?? '',
      dateDebut: d.dateDebut, dateFin: d.dateFin, dureeMois: d.dureeMois,
    };
  }

  fermerFormulaire(): void {
    this.dossier = null;
    this.aCorriger = null;
  }

  get typeFormulaire(): string { return this.dossier?.typeDocument ?? this.aCorriger?.typeDocument ?? ''; }
  get candidatFormulaire(): string { return this.dossier?.candidat ?? this.aCorriger?.candidat ?? ''; }

  private controler(): string {
    const c = this.champs;
    if (this.typeFormulaire === 'ATTESTATION') return c.numeroAttestation?.trim() ? '' : 'Indiquez le numéro d\'attestation.';
    if (!c.diplome?.trim() || !c.optionDiplome?.trim() || !c.telephone?.trim()) return 'Indiquez le diplôme, l\'option et le téléphone.';
    if (!c.maitreStage?.trim() || !c.genreMaitre || !c.fonctionMaitre?.trim()) return 'Indiquez le maître de stage, son genre et sa fonction.';
    return c.dateDebut ? '' : 'Indiquez la date de début.';
  }

  async enregistrer(): Promise<void> {
    this.erreurFormulaire = this.controler();
    if (this.erreurFormulaire) return;
    const estConvention = this.typeFormulaire === 'CONVENTION';
    const ok = await this.confirmService.demander({
      titre: this.aCorriger ? 'Enregistrer la correction' : 'Préparer le document',
      message: estConvention
        ? `La convention de ${this.candidatFormulaire} sera envoyée au candidat pour signature.`
        : `L'attestation de ${this.candidatFormulaire} sera envoyée au DRH pour signature.`,
      confirmer: 'Envoyer',
    });
    if (!ok) return;

    this.envoi = true;
    const suite = {
      next: () => { this.fermerFormulaire(); this.terminer('Document envoyé'); },
      error: (err: { error?: { message?: string } }) => {
        this.envoi = false;
        this.erreurFormulaire = err.error?.message || 'Échec';
        this.cdr.detectChanges();
      },
    };
    if (this.aCorriger) this.service.corriger(this.aCorriger.id, this.champs).subscribe(suite);
    else this.service.preparer(this.dossier!, this.champs).subscribe(suite);
  }

  // ── Lecture et vérification ────────────────────────────────────────────────
  ouvrir(d: DocumentGenere): void {
    this.ouvert = d;
    this.motif = '';
    this.modeRefus = false;
  }

  async accepterSignature(): Promise<void> {
    const d = this.ouvert;
    if (!d) return;
    const ok = await this.confirmService.demander({
      titre: 'Envoyer au DRH', message: `La signature de ${d.candidat} est correcte : envoyer la convention au DRH ?`, confirmer: 'Envoyer',
    });
    if (!ok) return;
    this.envoi = true;
    this.service.verifier(d.id, true).subscribe({
      next: () => { this.ouvert = null; this.terminer('Convention envoyée au DRH'); },
      error: (err) => this.echec(err),
    });
  }

  async refuserSignature(): Promise<void> {
    const d = this.ouvert;
    if (!d) return;
    if (!this.motif.trim()) { this.toastService.erreur('Indiquez le motif du refus'); return; }
    const ok = await this.confirmService.demander({
      titre: 'Refuser la photo', message: `${d.candidat} devra joindre une nouvelle photo.`, confirmer: 'Refuser', danger: true,
    });
    if (!ok) return;
    this.envoi = true;
    this.service.verifier(d.id, false, this.motif.trim()).subscribe({
      next: () => { this.ouvert = null; this.terminer('Photo refusée, le candidat est prévenu'); },
      error: (err) => this.echec(err),
    });
  }

  private terminer(message: string): void {
    this.envoi = false;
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
