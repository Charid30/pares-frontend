// alerte.service.ts — Quand quelque chose bloque : un message clair à l'écran et une ligne « [PORTAIL] » dans la console (F12).
import { HttpContext, HttpContextToken, HttpErrorResponse } from '@angular/common/http';
import { ErrorHandler, Injectable, inject } from '@angular/core';
import { estFichierManquant } from '../utils/nouvelle-version';
import { ToastService } from './toast.service';

const DELAI_REPETITION_MS = 60_000; // les écrans interrogent le serveur en boucle : un même message, une fois par minute
const DELAI_REPETITION_PANNE_MS = 5 * 60_000; // panne du serveur : toute l'application est touchée, un rappel toutes les 5 minutes suffit

/** Rafraîchissement automatique (badges, cloche) : l'échec est tracé dans la console, sans déranger l'utilisateur. */
export const EN_ARRIERE_PLAN = new HttpContextToken<boolean>(() => false);
export const enArrierePlan = (): HttpContext => new HttpContext().set(EN_ARRIERE_PLAN, true);

/** Message pour une panne qui ne vient pas de l'utilisateur ; null si l'erreur a sa propre explication (identifiants, droits…). */
export function messagePanne(erreur: any): string | null {
  if (erreur?.name === 'TimeoutError') return 'Le serveur met trop de temps à répondre. Réessayez dans un instant.';
  if (typeof erreur?.status !== 'number') return null;
  if (erreur.status === 0) return 'Impossible de contacter le serveur. Vérifiez votre connexion.';
  // 200 en erreur : une page HTML (maintenance) reçue à la place des données
  if ([200, 502, 503, 504].includes(erreur.status)) {
    return 'Le portail est momentanément indisponible (mise à jour ou maintenance). Réessayez dans quelques minutes.'
      + (erreur.status === 200 ? '' : ` (erreur ${erreur.status})`);
  }
  return null;
}

/** Adresse sans paramètres ni jeton : rien de confidentiel dans la console. */
const adresse = (url: string): string => url.split(/[?#]/)[0].replace(/\/[\w.-]{32,}/g, '/…');

const heure = (): string => new Date().toLocaleTimeString('fr-FR');

@Injectable({ providedIn: 'root' })
export class AlerteService {
  private toast = inject(ToastService);
  private derniers = new Map<string, number>();

  /** Affiche le message, sauf s'il vient de l'être. */
  afficher(titre: string, message = '', delaiRepetition = DELAI_REPETITION_MS): void {
    const maintenant = Date.now();
    if (maintenant - (this.derniers.get(titre) ?? -Infinity) < delaiRepetition) return;
    this.derniers.set(titre, maintenant);
    this.toast.erreur(titre, message);
  }

  afficherPanne(message: string): void {
    this.afficher('Connexion au serveur', message, DELAI_REPETITION_PANNE_MS);
  }

  /** Requête refusée ou échouée : toujours tracée, même quand l'écran ignore l'erreur. */
  journaliserRequete(methode: string, url: string, erreur: HttpErrorResponse): void {
    const detail = erreur.error?.message || messagePanne(erreur) || erreur.statusText || '';
    const ligne = `[PORTAIL] ${heure()} — ${methode} ${adresse(url)} → ${erreur.status || 'pas de réponse'} ${detail}`;
    if (erreur.status >= 400 && erreur.status < 500) console.warn(ligne);
    else console.error(ligne);
  }

  journaliser(contexte: string, erreur?: unknown): void {
    console.error(`[PORTAIL] ${heure()} — ${contexte}`, erreur ?? '');
  }
}

/** Erreurs que personne n'a traitées : l'écran restait figé sans explication. */
@Injectable()
export class GestionErreurs implements ErrorHandler {
  private alerte = inject(AlerteService);

  handleError(erreur: any): void {
    const cause = erreur?.rejection ?? erreur;
    if (cause?.name === 'HttpErrorResponse') {
      // Déjà tracée par l'intercepteur, qui affiche aussi les pannes du serveur ; 401 : retour à la connexion
      if (!messagePanne(cause) && cause.status !== 401) {
        this.alerte.afficher('Action impossible', cause.error?.message || 'Le serveur a rencontré un problème. Réessayez.');
      }
      return;
    }
    this.alerte.journaliser('Erreur inattendue', cause);
    if (estFichierManquant(cause)) {
      this.alerte.afficher('Chargement impossible', 'Un fichier du portail n\'a pas pu être chargé. Actualisez la page (Ctrl + F5).');
    } else if (cause instanceof TypeError || cause instanceof ReferenceError) {
      // Erreurs du code seulement : les refus du navigateur (notifications, lecture annulée…) restent dans la console
      this.alerte.afficher('Un problème est survenu', 'Si l\'écran ne répond plus, actualisez la page (Ctrl + F5).');
    }
  }
}
