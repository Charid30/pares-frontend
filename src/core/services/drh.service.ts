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

export interface VueDrh {
  titulaire: AgentDrh | null;
  nommePar: string | null;
  nommeLe: string | null;
  signatureDeposeeLe: string | null;
  cachetDeposeLe: string | null;
  signataireActif: { type: 'TITULAIRE' | 'INTERIM'; agentId: number; pret: boolean } | null;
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

  nommerTitulaire(agentId: number): Observable<Reponse<VueDrh>> {
    return this.http.put<Reponse<VueDrh>>(`${this.apiUrl}/admin/titulaire`, { agentId });
  }

  retirerTitulaire(): Observable<Reponse<VueDrh>> {
    return this.http.delete<Reponse<VueDrh>>(`${this.apiUrl}/admin/titulaire`);
  }
}
