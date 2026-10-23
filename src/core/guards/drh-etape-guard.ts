// src/core/guards/drh-etape-guard.ts
// Profil DRH : tant que le DRH titulaire (ou son intérimaire en cours) n'a pas déposé sa signature et le
// cachet, toute page de l'espace agent le renvoie vers « Profil DRH » pour les déposer.
import { inject } from '@angular/core';
import { CanActivateChildFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

export const ROUTE_PROFIL_DRH = '/dashboard/agent/profil-drh';

export const drhEtapeGuard: CanActivateChildFn = (_route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const etapes = authService.getCurrentUser()?.drh?.etapesRequises ?? [];
  if (!etapes.length || state.url.startsWith(ROUTE_PROFIL_DRH)) return true;
  return router.parseUrl(ROUTE_PROFIL_DRH);
};
