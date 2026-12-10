// drh-layout.ts — Interface du compte DRH dédié : ni menu agent ni menu admin, seulement ses tâches et son profil.
import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-drh-layout',
  standalone: true,
  imports: [CommonModule, RouterModule, RouterOutlet],
  template: `
    <div class="min-h-screen bg-gray-50">
      <header class="bg-white border-b border-gray-100">
        <div class="max-w-5xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-bold text-gray-900 truncate">{{ nom }}</p>
            <p class="text-xs text-gray-500">Directeur des Ressources Humaines</p>
          </div>
          <nav class="flex items-center gap-1" aria-label="Espace DRH">
            <a routerLink="/dashboard/drh" [routerLinkActiveOptions]="{ exact: true }" routerLinkActive="bg-red-50 text-[#c0392b]"
              class="text-xs font-semibold py-2 px-3 min-h-[44px] lg:min-h-[36px] inline-flex items-center rounded-lg text-gray-600 focus-visible:ring-2 focus-visible:ring-[#c0392b]">Documents</a>
            <a routerLink="/dashboard/drh/profil" routerLinkActive="bg-red-50 text-[#c0392b]"
              class="text-xs font-semibold py-2 px-3 min-h-[44px] lg:min-h-[36px] inline-flex items-center rounded-lg text-gray-600 focus-visible:ring-2 focus-visible:ring-[#c0392b]">Mon profil</a>
            <button type="button" (click)="deconnecter()"
              class="text-xs font-semibold py-2 px-3 min-h-[44px] lg:min-h-[36px] rounded-lg text-gray-600 focus-visible:ring-2 focus-visible:ring-[#c0392b]">Déconnexion</button>
          </nav>
        </div>
      </header>
      <main class="max-w-5xl mx-auto px-4 py-5"><router-outlet></router-outlet></main>
    </div>
  `,
})
export class DrhLayout implements OnInit {
  private readonly authService = inject(AuthService);
  nom = '';

  ngOnInit(): void {
    const u = this.authService.getCurrentUser();
    this.nom = `${u?.prenom ?? ''} ${u?.nom ?? ''}`.trim() || (u?.username ?? '');
  }

  deconnecter(): void {
    this.authService.logout();
  }
}
