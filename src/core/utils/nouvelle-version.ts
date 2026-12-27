// Après un déploiement, une page restée ouverte réclame des fichiers chunk-XXXXXXXX.js qui n'existent plus sur le serveur :
// l'écran demandé ne s'ouvre pas. On recharge alors l'application, directement sur la page demandée.
import { NavigationError } from '@angular/router';

const CLE = 'rechargement-nouvelle-version';
const DELAI_MS = 30_000; // un seul rechargement par période : jamais de boucle si le fichier manque vraiment

/** Messages de Chrome / Edge, Firefox et Safari quand un fichier de l'application ne se charge pas. */
export const estFichierManquant = (erreur: unknown): boolean =>
  /dynamically imported module|importing a module script failed/i.test((erreur as Error)?.message ?? '');

/** Vrai si l'application est rechargée sur `url`. */
export function rechargerSiNouvelleVersion(
  erreur: unknown, url: string, ouvrir: (url: string) => void = (u) => window.location.assign(u),
): boolean {
  // Hors ligne, recharger remplacerait l'application par la page d'erreur du navigateur
  if (!estFichierManquant(erreur) || !navigator.onLine) return false;
  try {
    if (Date.now() - Number(sessionStorage.getItem(CLE) ?? 0) < DELAI_MS) return false;
    sessionStorage.setItem(CLE, String(Date.now()));
  } catch {
    return false; // sans mémoire de session, impossible d'éviter une boucle
  }
  ouvrir(url);
  return true;
}

/** Gestionnaire d'erreur de navigation du routeur ; sans rechargement, GestionErreurs (alerte.service.ts) affiche le message. */
export function gererErreurNavigation(e: NavigationError): void {
  rechargerSiNouvelleVersion(e.error, e.url);
}
