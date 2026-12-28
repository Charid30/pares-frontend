import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { Loader } from '../../../shared/components/loader/loader';
import { DecorationService } from '../../../core/services/decoration.service';
import { AuthService } from '../../../core/services/auth.service';
import { ScrollRevealDirective } from '../../../shared/directives/scroll-reveal.directive';

@Component({
  selector: 'app-home',
  imports: [CommonModule, Loader, RouterModule, ScrollRevealDirective],
  templateUrl: './home.html',
  styleUrl: './home.css',
})
export class Home implements OnInit {

  isLoading = false;
  readonly decoration = inject(DecorationService); // vœux de la fête du jour

  constructor(
    private cdr: ChangeDetectorRef,
    private authService: AuthService,
    private router: Router
  ) {}

  ngOnInit(): void {
    setTimeout(() => {
      this.cdr.detectChanges();
    }, 2000);
  }

  /**
   * Navigation intelligente : redirige vers authPath si connecté,
   * sinon vers guestPath (défaut : page de connexion).
   */
  go(authPath: string, guestPath: string = '/auth/login'): void {
    if (this.authService.isLoggedIn()) {
      this.router.navigate([authPath]);
    } else {
      this.router.navigate([guestPath]);
    }
  }
}
