// src/core/guards/drh-etape-guard.ts
// Profil DRH : tant que le DRH titulaire (ou son intérimaire en cours) n'a pas déposé sa signature et le
// cachet, toute page de l'espace agent le renvoie vers « Profil DRH » pour les déposer.
import { inject } from '@angular/core';
import { CanActivateChildFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

const ROUTE_PROFIL_AGENT = '/dashboard/agent/profil-drh';
const ROUTE_PROFIL_COMPTE_DRH = '/dashboard/drh/profil';

export const drhEtapeGuard: CanActivateChildFn = (_route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const etapes = authService.getCurrentUser()?.drh?.etapesRequises ?? [];
  // Le compte DRH a son interface ; l'intérimaire reste dans l'espace agent
  const profil = authService.getDashboardRoute().startsWith('/dashboard/drh') ? ROUTE_PROFIL_COMPTE_DRH : ROUTE_PROFIL_AGENT;
  if (!etapes.length || state.url.startsWith(profil)) return true;
  return router.parseUrl(profil);
};
