// document-genere.service.ts — Circuit des conventions et attestations générées
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export type TypeDocumentGenere = 'CONVENTION' | 'ATTESTATION';
export type StatutDocumentGenere = 'SIGNATURE_CANDIDAT' | 'VERIFICATION_RH' | 'SIGNATURE_DRH' | 'A_CORRIGER' | 'SIGNE';

export const LIBELLES_STATUT_DOCUMENT: Record<StatutDocumentGenere, string> = {
  SIGNATURE_CANDIDAT: 'Chez le candidat',
  VERIFICATION_RH: 'Signature à vérifier',
  SIGNATURE_DRH: 'Chez le DRH',
  A_CORRIGER: 'À corriger',
  SIGNE: 'Signé',
};

export interface DocumentGenere {
  id: number;
  typeDocument: TypeDocumentGenere;
  statut: StatutDocumentGenere;
  renouvellement: boolean;
  stageId: number;
  rapportId: number | null;
  candidat: string;
  direction: string | null;
  domaine: string;
  diplome: string | null;
  optionDiplome: string | null;
  telephone: string | null;
  maitreStage: string | null;
  genreMaitre: 'HOMME' | 'FEMME' | null;
  fonctionMaitre: string | null;
  numeroAttestation: string | null;
  dateDebut: string;
  dateFin: string;
  dureeMois: number | null;
  motifRetour: string | null;
  signeLe: string | null;
  signePar: string | null;
}

export interface DossierAPreparer {
  typeDocument: TypeDocumentGenere;
  renouvellement: boolean;
  stageId: number;
  rapportId: number | null;
  candidat: string;
  telephone: string;
  direction: string | null;
  domaine: string;
  niveau: string | null;
  maitreStage: string;
  dateDebut: string;
  dateFin: string;
  dureeMois: number | null;
}

export interface ChampsDocument {
  diplome?: string;
  optionDiplome?: string;
  telephone?: string;
  maitreStage?: string;
  genreMaitre?: 'HOMME' | 'FEMME' | null;
  fonctionMaitre?: string;
  numeroAttestation?: string;
  dateDebut?: string;
  dateFin?: string;
  dureeMois?: number | null;
}

interface Reponse<T> { success: boolean; message?: string; data: T }

@Injectable({ providedIn: 'root' })
export class DocumentGenereService {
  private apiUrl = `${environment.apiUrl}/documents-generes`;

  constructor(private http: HttpClient) {}

  /** Projet ou document final — passe par HttpClient pour envoyer le JWT. */
  apercu(id: number): Observable<Blob> {
    return this.http.get(`${this.apiUrl}/${id}/apercu`, { responseType: 'blob' });
  }

  // ── Agents RH et admin ────────────────────────────────────────────────────
  lister(): Observable<Reponse<{ aPreparer: DossierAPreparer[]; documents: DocumentGenere[] }>> {
    return this.http.get<Reponse<{ aPreparer: DossierAPreparer[]; documents: DocumentGenere[] }>>(this.apiUrl);
  }

  preparer(dossier: DossierAPreparer, champs: ChampsDocument): Observable<Reponse<{ id: number }>> {
    return this.http.post<Reponse<{ id: number }>>(this.apiUrl, {
      ...champs, typeDocument: dossier.typeDocument, stageId: dossier.stageId, rapportId: dossier.rapportId,
    });
  }

  corriger(id: number, champs: ChampsDocument): Observable<Reponse<null>> {
    return this.http.put<Reponse<null>>(`${this.apiUrl}/${id}/corriger`, champs);
  }

  verifier(id: number, accepter: boolean, motif?: string): Observable<Reponse<null>> {
    return this.http.put<Reponse<null>>(`${this.apiUrl}/${id}/verifier`, { accepter, motif });
  }

  // ── DRH ───────────────────────────────────────────────────────────────────
  listerDrh(): Observable<Reponse<{ estSignataireActif: boolean; documents: DocumentGenere[] }>> {
    return this.http.get<Reponse<{ estSignataireActif: boolean; documents: DocumentGenere[] }>>(`${this.apiUrl}/drh`);
  }

  signer(id: number): Observable<Reponse<null>> {
    return this.http.put<Reponse<null>>(`${this.apiUrl}/${id}/signer`, {});
  }

  retourner(id: number, motif: string): Observable<Reponse<null>> {
    return this.http.put<Reponse<null>>(`${this.apiUrl}/${id}/retourner`, { motif });
  }

  // ── Candidat ──────────────────────────────────────────────────────────────
  listerCandidat(): Observable<Reponse<DocumentGenere[]>> {
    return this.http.get<Reponse<DocumentGenere[]>>(`${this.apiUrl}/candidat`);
  }

  deposerSignature(id: number, image: Blob): Observable<Reponse<null>> {
    const form = new FormData();
    form.append('image', image, 'signature.png');
    return this.http.post<Reponse<null>>(`${this.apiUrl}/${id}/signature`, form);
  }
}
