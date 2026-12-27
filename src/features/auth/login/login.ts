import { Component, ChangeDetectorRef, NgZone } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { timeout } from 'rxjs';
import { AlerteService, messagePanne } from '../../../core/services/alerte.service';
import { AuthService } from '../../../core/services/auth.service';
import { PushNotificationService } from '../../../core/services/push-notification.service';

@Component({
  selector: 'app-login',
  imports: [CommonModule, ReactiveFormsModule, RouterModule],
  templateUrl: './login.html',
  styleUrl: './login.css',
})
export class Login {

  loginForm!: FormGroup;
  isLoading = false;
  errorMessage: string | null = null;
  showPassword = false;
  isLocked = false;

  constructor(
    private fb: FormBuilder,
    private authService: AuthService,
    private router: Router,
    private cdr: ChangeDetectorRef,
    private ngZone: NgZone,
    private pushService: PushNotificationService,
    private alerte: AlerteService,
  ) { }

  ngOnInit(): void {
    this.loginForm = this.fb.group({
      username: ['', [Validators.required]],
      password: ['', [Validators.required]],
      rememberMe: [false]
    });

    // Rediriger si déjà connecté (formulaire déjà créé : la page reste utilisable si la redirection échoue)
    if (this.authService.isLoggedIn()) this.redirectToDashboard();
  }

  onSubmit(): void {
    if (this.loginForm.invalid || this.isLocked) return;
    if (this.loginForm.valid) {
      this.isLoading = true;
      this.errorMessage = null;

      const { username, password, rememberMe } = this.loginForm.value;

      this.authService.login(username, password, !!rememberMe).pipe(timeout(30_000)).subscribe({
        next: (response) => {
          this.ngZone.run(() => {
            if (response.success) {
              this.redirectToDashboard();
              // Demander la permission push après login (non bloquant)
              if (this.pushService.isSupported && this.pushService.permission === 'default') {
                this.pushService.subscribe().catch(() => { });
              }
            } else {
              this.isLoading = false;
              this.errorMessage = response.message || 'Une erreur est survenue lors de la connexion';
            }
            this.cdr.detectChanges();
          });
        },
        error: (error) => {
          this.ngZone.run(() => {
            this.isLoading = false;
            if (error.status === 401) {
              const msg: string = error.error?.message || '';
              if (msg.includes('verrouillé') || msg.includes('tentatives')) {
                this.isLocked = true;
                this.errorMessage = msg;
              } else {
                this.errorMessage = 'Nom d\'utilisateur ou mot de passe incorrect';
              }
            } else if (error.status === 400 && error.error?.message?.includes('suspect')) {
              this.errorMessage = '⚠️ Contenu suspect détecté. Vos actions ont été enregistrées et votre IP surveillée.';
            } else if (error.status === 403 && error.error?.message?.includes('banni')) {
              this.errorMessage = error.error.message;
            } else {
              this.errorMessage = messagePanne(error) || error.error?.message || 'Une erreur est survenue lors de la connexion';
            }
            this.cdr.detectChanges();
          });
        }
      });
    }
  }

  togglePasswordVisibility(): void {
    this.showPassword = !this.showPassword;
  }

  /** Connecté, mais l'espace ne s'ouvre pas (fichier manquant après une mise à jour, accès refusé…) : le dire. */
  private async redirectToDashboard(): Promise<void> {
    this.isLoading = true;
    const route = this.authService.getDashboardRoute();
    let erreur: unknown;
    await this.router.navigate([route]).catch((e) => { erreur = e; });
    if (!erreur && !this.router.url.startsWith('/auth/login')) return;

    this.isLoading = false;
    this.errorMessage = 'Vous êtes connecté, mais votre espace ne s\'est pas ouvert. Actualisez la page (Ctrl + F5).';
    this.alerte.journaliser(`Connexion réussie, mais ${route} ne s'ouvre pas`, erreur);
    this.cdr.detectChanges();
  }

}
