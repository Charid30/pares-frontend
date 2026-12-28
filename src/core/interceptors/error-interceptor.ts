import { HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, retry, throwError, timer } from 'rxjs';
import { Router } from '@angular/router';
import { AlerteService, EN_ARRIERE_PLAN, messagePanne } from '../services/alerte.service';
import { AuthService } from '../services/auth.service';

// Coupure passagère (redémarrage, réseau) : une lecture est retentée après 1 s puis 3 s avant d'avertir l'utilisateur.
// Jamais une écriture : elle a pu être enregistrée malgré l'erreur.
const NOUVELLES_TENTATIVES_MS = [1000, 3000];
const COUPURES = [0, 502, 503, 504];

export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const alerte = inject(AlerteService);

  return next(req).pipe(
    retry({
      count: NOUVELLES_TENTATIVES_MS.length,
      delay: (error: HttpErrorResponse, essai) => req.method === 'GET' && COUPURES.includes(error.status)
        ? timer(NOUVELLES_TENTATIVES_MS[essai - 1])
        : throwError(() => error),
    }),
    catchError((error: HttpErrorResponse) => {
      // 401 sur login/register = mauvais identifiants, ne pas déconnecter
      const isAuthEndpoint = req.url.includes('/auth/login') || req.url.includes('/auth/register');

      alerte.journaliserRequete(req.method, req.url, error);
      // Panne du serveur ou du réseau ; la connexion et l'inscription l'affichent dans leur page
      const panne = messagePanne(error);
      if (panne && !isAuthEndpoint && !req.context.get(EN_ARRIERE_PLAN)) alerte.afficherPanne(panne);

      if (error.status === 401 && !isAuthEndpoint) {
        authService.logoutExpired();
      }

      // Mot de passe donné par l'administrateur pas encore changé (session ouverte avant, autre onglet…)
      if (error.status === 403 && error.error?.code === 'MOT_DE_PASSE_A_CHANGER') {
        authService.marquerMotDePasseChange(true);
        if (!router.url.startsWith('/changer-mot-de-passe')) router.navigate(['/changer-mot-de-passe']);
      }

      // Enrichir le message pour les erreurs de sécurité
      if (error.status === 400 && error.error?.message?.includes('suspect')) {
        error = { ...error, error: { ...error.error, message: '⚠️ Contenu suspect détecté. Vos actions ont été enregistrées.' } };
      }
      if (error.status === 403 && error.error?.message?.includes('banni')) {
        error = { ...error, error: { ...error.error, message: '🚫 ' + (error.error?.message || 'Accès refusé.') } };
      }

      return throwError(() => error);
    })
  );
};
