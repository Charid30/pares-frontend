// drh.service.ts — Profil DRH : signature, cachet, intérims (espace du DRH et administration)
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { EtatDrh } from './auth.service';

export interface AgentDrh {
  idagents: number;
  nom: string;
  prenom: string;
  matricule: string;
  direction?: string | null;
  email?: string;
}

/** Agent existant pouvant devenir DRH titulaire. */
export interface CompteExistantDrh extends AgentDrh {
  username: string;
}

export interface InterimDrh {
  id: number;
  agent: AgentDrh | null;
  dateDebut: string;
  dateFin: string;
  signatureDeposee: boolean;
  nommePar: string | null;
  arreteLe: string | null;
  arretePar: string | null;
  statut: 'A_VENIR' | 'EN_COURS' | 'TERMINE' | 'ARRETE';
}

export interface TitulaireDrh {
  nom: string;
  prenom: string;
  email: string;
  titre: string | null;
  username: string | null;
  /** Agent existant nommé DRH : son compte est conservé s'il est remplacé ou retiré */
  compteAgent?: boolean;
}

export interface CompteDrh {
  nom: string;
  prenom: string;
  email: string;
  titre: string;
  username: string;
  motDePasse: string;
}

export interface VueDrh {
  titulaire: TitulaireDrh | null;
  nommePar: string | null;
  nommeLe: string | null;
  signatureDeposeeLe: string | null;
  cachetDeposeLe: string | null;
  signataireActif: { type: 'TITULAIRE' | 'INTERIM'; nom: string; pret: boolean } | null;
  interims: InterimDrh[];
}

interface Reponse<T> { success: boolean; message?: string; data: T }

@Injectable({ providedIn: 'root' })
export class DrhService {
  private apiUrl = `${environment.apiUrl}/drh`;

  constructor(private http: HttpClient) {}

  // ── Espace du DRH (titulaire ou intérimaire) ──────────────────────────────
  getMonEtat(): Observable<Reponse<EtatDrh | null>> {
    return this.http.get<Reponse<EtatDrh | null>>(`${this.apiUrl}/moi`);
  }

  getVueDrh(): Observable<Reponse<VueDrh>> {
    return this.http.get<Reponse<VueDrh>>(`${this.apiUrl}/profil`);
  }

  /** Image déposée (PNG) — passe par HttpClient pour envoyer le JWT. */
  getImage(type: 'signature' | 'cachet'): Observable<Blob> {
    return this.http.get(`${this.apiUrl}/${type}`, { responseType: 'blob' });
  }

  deposerImage(type: 'signature' | 'cachet', image: Blob, motDePasse?: string): Observable<Reponse<EtatDrh>> {
    const form = new FormData();
    form.append('image', image, `${type}.png`);
    if (motDePasse) form.append('motDePasse', motDePasse);
    return this.http.post<Reponse<EtatDrh>>(`${this.apiUrl}/${type}`, form);
  }

  supprimerImage(type: 'signature' | 'cachet', motDePasse: string): Observable<Reponse<EtatDrh>> {
    return this.http.put<Reponse<EtatDrh>>(`${this.apiUrl}/${type}/supprimer`, { motDePasse });
  }

  /** Admin : supprime sans la voir la signature du titulaire ou le cachet. */
  supprimerImageAdmin(type: 'signature' | 'cachet'): Observable<Reponse<VueDrh>> {
    return this.http.put<Reponse<VueDrh>>(`${this.apiUrl}/admin/${type}/supprimer`, {});
  }

  getAgents(admin = false): Observable<Reponse<AgentDrh[]>> {
    return this.http.get<Reponse<AgentDrh[]>>(`${this.apiUrl}${admin ? '/admin' : ''}/agents`);
  }

  nommerInterim(data: { agentId: number; dateDebut: string; dateFin: string }, admin = false): Observable<Reponse<VueDrh>> {
    return this.http.post<Reponse<VueDrh>>(`${this.apiUrl}${admin ? '/admin' : ''}/interims`, data);
  }

  arreterInterim(id: number, admin = false): Observable<Reponse<VueDrh>> {
    return this.http.put<Reponse<VueDrh>>(`${this.apiUrl}${admin ? '/admin' : ''}/interims/${id}/arreter`, {});
  }

  // ── Administration ────────────────────────────────────────────────────────
  getVueAdmin(): Observable<Reponse<VueDrh>> {
    return this.http.get<Reponse<VueDrh>>(`${this.apiUrl}/admin`);
  }

  creerCompte(compte: CompteDrh): Observable<Reponse<VueDrh>> {
    return this.http.post<Reponse<VueDrh>>(`${this.apiUrl}/admin/titulaire`, compte);
  }

  getComptes(): Observable<Reponse<CompteExistantDrh[]>> {
    return this.http.get<Reponse<CompteExistantDrh[]>>(`${this.apiUrl}/admin/comptes`);
  }

  nommerExistant(data: { agentId: number; titre: string }): Observable<Reponse<VueDrh>> {
    return this.http.post<Reponse<VueDrh>>(`${this.apiUrl}/admin/titulaire/existant`, data);
  }

  modifierIdentite(identite: Pick<CompteDrh, 'nom' | 'prenom' | 'email' | 'titre'>): Observable<Reponse<VueDrh>> {
    return this.http.put<Reponse<VueDrh>>(`${this.apiUrl}/admin/titulaire`, identite);
  }

  retirerTitulaire(): Observable<Reponse<VueDrh>> {
    return this.http.delete<Reponse<VueDrh>>(`${this.apiUrl}/admin/titulaire`);
  }
}
