// apercu-pdf.ts — Fenêtre de lecture d'un PDF protégé (projet ou document signé). Sur téléphone, où un PDF
// ne s'affiche pas toujours dans la page, le bouton Télécharger reste disponible.
import { ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, OnDestroy, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { Observable } from 'rxjs';
import { DocumentGenereService } from '../../../core/services/document-genere.service';

@Component({
  selector: 'app-apercu-pdf',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-3" role="dialog" aria-modal="true" [attr.aria-label]="titre">
      <div class="bg-white rounded-2xl shadow-xl w-full max-w-4xl h-[92vh] flex flex-col overflow-hidden">
        <div class="px-4 py-3 flex items-center justify-between gap-3 text-white" style="background: linear-gradient(135deg, #c0392b, #96281b);">
          <h3 class="text-sm font-bold text-white truncate">{{ titre }}</h3>
          <div class="flex items-center gap-2 flex-shrink-0">
            @if (url) {
              <a [href]="lien" [attr.download]="nomFichier" class="text-xs py-2 px-3 rounded-lg bg-white/15 text-white font-semibold focus-visible:ring-2 focus-visible:ring-white">Télécharger</a>
            }
            <button type="button" (click)="ferme.emit()" class="text-xs py-2 px-3 rounded-lg bg-white/15 text-white font-semibold focus-visible:ring-2 focus-visible:ring-white">Fermer</button>
          </div>
        </div>
        <div class="flex-1 min-h-0 bg-gray-100">
          @if (url) {
            <iframe [src]="url" [title]="titre" class="w-full h-full border-0"></iframe>
          } @else if (erreur) {
            <p class="p-6 text-sm text-red-600">{{ erreur }}</p>
          } @else {
            <p class="p-6 text-sm text-gray-500">Chargement du document…</p>
          }
        </div>
        <ng-content></ng-content>
      </div>
    </div>
  `,
})
export class ApercuPdf implements OnChanges, OnDestroy {
  /** Document généré (convention, attestation)… */
  @Input() documentId?: number;
  /** … ou tout autre PDF protégé : la requête qui le lit. */
  @Input() source?: Observable<Blob>;
  @Input() titre = 'Document';
  @Input() nomFichier = 'document.pdf';
  @Output() ferme = new EventEmitter<void>();

  url: SafeResourceUrl | null = null;
  lien: SafeResourceUrl | null = null;
  erreur = '';
  private blobUrl: string | null = null;

  constructor(private service: DocumentGenereService, private sanitizer: DomSanitizer, private cdr: ChangeDetectorRef) {}

  ngOnChanges(): void {
    const lecture = this.source ?? (this.documentId ? this.service.apercu(this.documentId) : null);
    lecture?.subscribe({
      next: (blob) => {
        this.liberer();
        this.blobUrl = URL.createObjectURL(blob);
        this.url = this.sanitizer.bypassSecurityTrustResourceUrl(this.blobUrl);
        this.lien = this.sanitizer.bypassSecurityTrustUrl(this.blobUrl);
        this.cdr.detectChanges();
      },
      error: () => { this.erreur = 'Document indisponible.'; this.cdr.detectChanges(); },
    });
  }

  private liberer(): void {
    if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
    this.blobUrl = null;
  }

  ngOnDestroy(): void { this.liberer(); }
}
