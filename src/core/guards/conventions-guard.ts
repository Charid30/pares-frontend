// src/core/guards/conventions-guard.ts
// Page « Conventions et attestations » : réservée à l'admin et aux agents RH
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

export const conventionsGuard: CanActivateFn = () =>
  inject(AuthService).peutGererConventions() || inject(Router).createUrlTree(['/access-denied']);
