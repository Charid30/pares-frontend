// decoration-fete.ts — Calque 3D des fêtes, monté une seule fois dans app.html. Décoratif : aucun clic n'est intercepté,
// il passe sous les fenêtres et les menus, et le code 3D n'est téléchargé que si une fête est active.
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DecorationService } from '../../../core/services/decoration.service';
import type { SceneFetes } from './scene-fetes';

interface Zone { x: number; y: number; w: number; h: number; vitrine: boolean; }

/** Pages publiques et connexion : grand décor possible ; ailleurs, une guirlande discrète sous l'en-tête. */
export const estPagePublique = (url: string): boolean => /^\/(accueil|a-propos|services|carrieres|contact|auth\/|$|\?|#)/.test(url);

@Component({
  selector: 'app-decoration-fete',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<canvas #calque aria-hidden="true" class="fixed pointer-events-none z-[35] print:hidden" [hidden]="!visible()"></canvas>`,
})
export class DecorationFete {
  private readonly service = inject(DecorationService);
  private readonly router = inject(Router);
  private readonly calque = viewChild.required<ElementRef<HTMLCanvasElement>>('calque');
  readonly visible = signal(false);

  private scene: SceneFetes | null = null;
  private indisponible = false; // WebGL absent : pas de décoration, le portail fonctionne normalement
  private lent = false;         // pas de carte graphique : décor immobile
  private affiche = '';
  private attente?: ReturnType<typeof setTimeout>;

  constructor() {
    this.service.actualiser();
    effect(() => { this.service.fete(); untracked(() => this.planifier(0)); });

    this.router.events.pipe(takeUntilDestroyed()).subscribe((e) => {
      if (e instanceof NavigationEnd) { this.service.actualiser(); this.planifier(250); }
    });
    const taille = () => this.planifier(200);
    const defilement = () => this.scene?.redessiner();
    addEventListener('resize', taille);
    addEventListener('scroll', defilement, { passive: true });
    // Barre latérale repliée ou dépliée : la largeur de la page change sans que la fenêtre change
    const observateur = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(taille);
    observateur?.observe(document.body);
    const clicMenu = () => this.planifier(400);
    addEventListener('click', clicMenu);
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.attente); removeEventListener('resize', taille); removeEventListener('scroll', defilement);
      removeEventListener('click', clicMenu); observateur?.disconnect(); this.scene?.detruire();
    });
  }

  private planifier(ms: number): void {
    clearTimeout(this.attente);
    this.attente = setTimeout(() => void this.appliquer(), ms);
  }

  /** Emplacement du calque : sous l'en-tête et à droite de la barre latérale, sans jamais les recouvrir. */
  private mesurer(): Zone | null {
    const publique = estPagePublique(this.router.url);
    // Connexion et inscription : le décor reste dans le panneau de gauche, le formulaire n'est jamais recouvert
    const panneau = document.querySelector<HTMLElement>('[data-zone-decor]');
    if (panneau) {
      const p = panneau.getBoundingClientRect();
      return p.width ? { x: 0, y: 0, w: Math.round(p.width), h: innerHeight, vitrine: true } : { x: 0, y: 0, w: innerWidth, h: innerHeight, vitrine: false };
    }
    const entete = document.querySelector<HTMLElement>('app-navbar nav, header.sticky, nav.fixed');
    const page = document.querySelector<HTMLElement>('main');
    const y = Math.max(0, Math.round(entete?.getBoundingClientRect().bottom ?? 0));
    const x = publique ? 0 : Math.max(0, Math.round(page?.getBoundingClientRect().left ?? 0));
    const vitrine = this.router.url.startsWith('/accueil') || this.service.apercu() !== null;
    const w = document.documentElement.clientWidth - x, h = innerHeight - y;
    return w > 50 && h > 50 ? { x, y: publique ? y : Math.max(0, y - 8), w, h, vitrine } : null;
  }

  private async appliquer(): Promise<void> {
    const fete = this.service.fete();
    const zone = this.mesurer();
    const voulu = fete && zone && !this.indisponible
      && (fete.portee === 'PARTOUT' || estPagePublique(this.router.url) || this.service.apercu());
    if (!voulu) { this.arreter(); return; }
    // Hauteur arrondie : sur téléphone, la barre d'adresse qui apparaît ou disparaît ne relance pas le décor
    const cle = [fete.code, zone.vitrine, zone.x, zone.y, zone.w, Math.round(zone.h / 120)].join('|');
    if (cle === this.affiche) return;

    try {
      const canvas = this.calque().nativeElement;
      if (!this.scene) {
        const { SceneFetes, carteGraphiqueDisponible } = await import('./scene-fetes');
        if (this.scene) return;
        this.lent = !carteGraphiqueDisponible();
        this.scene = new SceneFetes(canvas);
      }
      Object.assign(canvas.style, { left: `${zone.x}px`, top: `${zone.y}px`, width: `${zone.w}px`, height: `${zone.h}px` });
      this.scene.montrer({
        fete: fete.code, vitrine: zone.vitrine, largeur: zone.w, hauteur: zone.h,
        fixe: this.lent || matchMedia('(prefers-reduced-motion: reduce)').matches,
      });
      this.affiche = cle; this.visible.set(true);
    } catch (e) {
      console.warn('[PORTAIL] Décoration indisponible sur cet appareil', e);
      this.indisponible = true; this.arreter();
    }
  }

  private arreter(): void {
    this.scene?.pause(); this.affiche = ''; this.visible.set(false);
  }
}
