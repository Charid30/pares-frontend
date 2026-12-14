import { Component, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';

const KEY_DISMISSED = 'pwa_install_dismissed_at';
const KEY_INSTALLED = 'pwa_installed';
const DELAY_MS = 24 * 60 * 60 * 1000; // 24 heures

@Component({
  selector: 'app-pwa-install-banner',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './pwa-install-banner.html',
})
export class PwaInstallBanner implements OnInit, OnDestroy {
  visible = false;
  // 'install' = proposer l'installation | 'use-app' = déjà installée, ouvrir l'app
  mode: 'install' | 'use-app' = 'install';

  private deferredPrompt: any = null;
  private attenteUseApp: ReturnType<typeof setTimeout> | null = null;

  // Le navigateur n'envoie « beforeinstallprompt » que si l'application N'EST PAS installée :
  // c'est la seule source fiable. Le témoin pwa_installed ne survit pas à une désinstallation
  // (rien ne prévient le site), il est donc effacé dès que cet événement arrive.
  private handler = (e: Event) => {
    e.preventDefault();
    if (this.attenteUseApp) { clearTimeout(this.attenteUseApp); this.attenteUseApp = null; }
    localStorage.removeItem(KEY_INSTALLED);
    if (this.isRunningStandalone() || this.isInCooldown()) return;
    this.deferredPrompt = e;
    this.mode = 'install';
    this.visible = true;
    this.cdr.detectChanges();
  };

  // Installation faite par le menu du navigateur (sans passer par le bouton « Installer »)
  private surInstallation = () => {
    localStorage.setItem(KEY_INSTALLED, 'true');
    this.deferredPrompt = null;
    this.visible = false;
    this.cdr.detectChanges();
  };

  constructor(private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    if (typeof window === 'undefined') return;
    this.registerServiceWorker();

    // App déjà ouverte en standalone → rien à faire
    if (this.isRunningStandalone()) return;

    window.addEventListener('beforeinstallprompt', this.handler);
    window.addEventListener('appinstalled', this.surInstallation);

    // Témoin « installée » : on attend quelques secondes ; si le navigateur propose l'installation
    // entre-temps, c'est que l'application a été désinstallée et la bannière propose de la réinstaller.
    if (localStorage.getItem(KEY_INSTALLED) === 'true' && !this.isInCooldown()) {
      this.attenteUseApp = setTimeout(() => {
        this.attenteUseApp = null;
        if (this.deferredPrompt || localStorage.getItem(KEY_INSTALLED) !== 'true') return;
        this.mode = 'use-app';
        this.visible = true;
        this.cdr.detectChanges();
      }, 4000);
    }
  }

  ngOnDestroy(): void {
    window.removeEventListener('beforeinstallprompt', this.handler);
    window.removeEventListener('appinstalled', this.surInstallation);
    if (this.attenteUseApp) clearTimeout(this.attenteUseApp);
  }

  private isRunningStandalone(): boolean {
    return window.matchMedia('(display-mode: standalone)').matches ||
           (window.navigator as any).standalone === true ||
           document.referrer.includes('android-app://');
  }

  private isInCooldown(): boolean {
    const ts = localStorage.getItem(KEY_DISMISSED);
    if (!ts) return false;
    return Date.now() - parseInt(ts, 10) < DELAY_MS;
  }

  private registerServiceWorker(): void {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }

  async install(): Promise<void> {
    if (!this.deferredPrompt) return;
    this.deferredPrompt.prompt();
    const { outcome } = await this.deferredPrompt.userChoice;
    this.deferredPrompt = null;
    this.visible = false;
    if (outcome === 'accepted') {
      localStorage.setItem(KEY_INSTALLED, 'true');
    } else {
      localStorage.setItem(KEY_DISMISSED, Date.now().toString());
    }
    this.cdr.detectChanges();
  }

  dismiss(): void {
    this.visible = false;
    this.deferredPrompt = null;
    localStorage.setItem(KEY_DISMISSED, Date.now().toString());
  }
}
