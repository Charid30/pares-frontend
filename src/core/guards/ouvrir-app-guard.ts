import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

/** Lien qui ouvre l'application installée (« protocol_handlers » de manifest.webmanifest). */
export const PROTOCOLE_APP = 'web+sonabhy';

/** Lien d'ouverture de l'application installée sur une page du portail. */
export const lienOuvertureApp = (page: string): string => `${PROTOCOLE_APP}:ouvrir?page=${encodeURIComponent(page)}`;

/** Page du portail demandée par un lien d'ouverture ; accueil si le lien est absent, étranger ou mal formé. */
export function pageDepuisLien(lien: string | null): string {
  if (!lien?.startsWith(`${PROTOCOLE_APP}:`)) return '/';
  const page = /[?&]page=([^&]*)/.exec(lien)?.[1];
  if (!page) return '/';
  try {
    const chemin = decodeURIComponent(page);
    // Chemin interne seulement : ni autre site (« //… »), ni boucle sur cette même route
    return /^\/(?![/\\])/.test(chemin) && !chemin.startsWith('/ouvrir-app') ? chemin : '/';
  } catch {
    return '/';
  }
}

/** /ouvrir-app?lien=web+sonabhy:… : l'application installée s'ouvre sur la page que l'utilisateur consultait. */
export const ouvrirAppGuard: CanActivateFn = (route) =>
  inject(Router).parseUrl(pageDepuisLien(route.queryParamMap.get('lien')));
