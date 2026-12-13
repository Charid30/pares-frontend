// Première connexion avec un mot de passe donné par l'administrateur (2026-12-13) : l'utilisateur choisit
// son propre mot de passe avant d'accéder à son espace. espaceGuard l'envoie ici tant que
// user.doitChangerMotDePasse est vrai ; le serveur refuse le reste (403 MOT_DE_PASSE_A_CHANGER).
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../../core/services/auth.service';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'app-changer-mot-de-passe',
  imports: [FormsModule],
  template: `
    <div class="min-h-screen flex items-center justify-center p-4">
      <form class="w-full max-w-md bg-white rounded-2xl shadow-xl overflow-hidden" (ngSubmit)="enregistrer()" novalidate>
        <div class="px-6 py-5" style="background: linear-gradient(135deg, #c0392b, #96281b)">
          <h1 class="text-lg font-bold text-white">Choisissez votre mot de passe</h1>
          <p class="text-sm text-white/90 mt-1">
            Bienvenue{{ prenom ? ' ' + prenom : '' }}. Le mot de passe reçu de l'administrateur est provisoire :
            remplacez-le par un mot de passe connu de vous seul pour accéder à votre espace.
          </p>
        </div>

        <div class="p-6 space-y-4">
          <div>
            <label for="mdp-actuel" class="block text-xs font-semibold text-gray-700 mb-1">Mot de passe reçu de l'administrateur</label>
            <input id="mdp-actuel" name="currentPassword" [type]="afficher ? 'text' : 'password'" autocomplete="current-password"
                   [(ngModel)]="form.currentPassword" required
                   class="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#c0392b]">
          </div>
          <div>
            <label for="mdp-nouveau" class="block text-xs font-semibold text-gray-700 mb-1">Nouveau mot de passe</label>
            <input id="mdp-nouveau" name="newPassword" [type]="afficher ? 'text' : 'password'" autocomplete="new-password"
                   [(ngModel)]="form.newPassword" required minlength="8"
                   class="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#c0392b]">
            <p class="text-xs text-gray-500 mt-1">8 caractères au moins, différent du mot de passe reçu.</p>
          </div>
          <div>
            <label for="mdp-confirmation" class="block text-xs font-semibold text-gray-700 mb-1">Confirmer le nouveau mot de passe</label>
            <input id="mdp-confirmation" name="confirmPassword" [type]="afficher ? 'text' : 'password'" autocomplete="new-password"
                   [(ngModel)]="form.confirmPassword" required
                   class="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#c0392b]">
          </div>
          <label class="flex items-center gap-2 text-xs text-gray-600">
            <input type="checkbox" [(ngModel)]="afficher" name="afficher" class="accent-[#c0392b]"> Afficher les mots de passe
          </label>

          @if (erreur) {
            <p class="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2" role="alert">{{ erreur }}</p>
          }

          <div class="flex items-center justify-between gap-3 pt-2">
            <button type="button" (click)="seDeconnecter()"
                    class="py-2 px-3 min-h-[44px] lg:min-h-[36px] text-xs font-semibold text-gray-600 rounded-xl border border-gray-200 [@media(hover:hover)]:hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-[#c0392b]">
              Se déconnecter
            </button>
            <button type="submit" [disabled]="enCours"
                    class="py-2 px-4 min-h-[44px] lg:min-h-[36px] text-xs font-semibold text-white rounded-xl bg-[#c0392b] [@media(hover:hover)]:hover:bg-[#96281b] disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#c0392b] focus-visible:ring-offset-2">
              {{ enCours ? 'Enregistrement…' : 'Enregistrer et continuer' }}
            </button>
          </div>
        </div>
      </form>
    </div>
  `,
})
export class ChangerMotDePasse implements OnInit {
  private http = inject(HttpClient);
  private authService = inject(AuthService);
  private toast = inject(ToastService);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  form = { currentPassword: '', newPassword: '', confirmPassword: '' };
  afficher = false;
  enCours = false;
  erreur = '';
  prenom = this.authService.getCurrentUser()?.prenom || '';

  ngOnInit(): void {
    // Rien à changer : retour à l'espace de l'utilisateur
    if (!this.authService.getCurrentUser()?.doitChangerMotDePasse) {
      this.router.navigateByUrl(this.authService.getDashboardRoute());
    }
  }

  async enregistrer(): Promise<void> {
    const { currentPassword, newPassword, confirmPassword } = this.form;
    this.erreur = '';
    if (!currentPassword || !newPassword || !confirmPassword) this.erreur = 'Remplissez les trois champs.';
    else if (newPassword.length < 8) this.erreur = 'Le nouveau mot de passe doit contenir au moins 8 caractères.';
    else if (newPassword !== confirmPassword) this.erreur = 'Les deux nouveaux mots de passe ne correspondent pas.';
    else if (newPassword === currentPassword) this.erreur = 'Choisissez un mot de passe différent de celui reçu.';
    if (this.erreur) { this.cdr.markForCheck(); return; }

    this.enCours = true;
    this.cdr.markForCheck();
    try {
      await firstValueFrom(this.http.put(`${environment.apiUrl}/admin/settings/change-password`, this.form));
      this.authService.marquerMotDePasseChange();
      this.toast.succes('Mot de passe enregistré', 'Utilisez-le à vos prochaines connexions.');
      this.router.navigateByUrl(this.authService.getDashboardRoute());
    } catch (e: any) {
      this.erreur = e?.error?.message || 'Le mot de passe n\'a pas pu être changé.';
    } finally {
      this.enCours = false;
      this.cdr.markForCheck();
    }
  }

  seDeconnecter(): void {
    this.authService.logout();
  }
}
