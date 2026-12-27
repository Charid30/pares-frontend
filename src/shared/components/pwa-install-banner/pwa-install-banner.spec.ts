import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { PwaInstallBanner } from './pwa-install-banner';
import { lienOuvertureApp, pageDepuisLien } from '../../../core/guards/ouvrir-app-guard';

describe('PwaInstallBanner — application déjà installée', () => {
  const matchMediaInitial = window.matchMedia;

  const ouvrirEn = (modeAffichage: string) => {
    window.matchMedia = ((q: string) => ({ matches: q === `(display-mode: ${modeAffichage})` })) as any;
    const fixture = TestBed.createComponent(PwaInstallBanner);
    const lancer = vi.spyOn(fixture.componentInstance as any, 'lancer').mockImplementation(() => {});
    fixture.detectChanges();
    vi.advanceTimersByTime(4000);
    return { fixture, banniere: fixture.componentInstance, lancer };
  };

  beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
    window.matchMedia = matchMediaInitial;
    localStorage.clear();
  });

  for (const mode of ['standalone', 'window-controls-overlay', 'minimal-ui']) {
    it(`aucun bandeau dans l'application (${mode}), qui note qu'elle est installée`, () => {
      localStorage.setItem('pwa_installed', 'true');
      expect(ouvrirEn(mode).banniere.visible).toBe(false);
      localStorage.clear();
      ouvrirEn(mode);
      expect(localStorage.getItem('pwa_installed')).toBe('true');
    });
  }

  it('dans le navigateur : bandeau avec le bouton « Ouvrir », seulement si elle est installée', () => {
    expect(ouvrirEn('browser').banniere.visible).toBe(false);
    localStorage.setItem('pwa_installed', 'true');
    const { fixture, banniere } = ouvrirEn('browser');
    expect(banniere.visible).toBe(true);
    expect(banniere.mode).toBe('use-app');
    expect(fixture.nativeElement.textContent).toContain('Ouvrir');
  });

  it('« Ouvrir » lance l\'application puis se ferme quand elle prend le focus', () => {
    localStorage.setItem('pwa_installed', 'true');
    const { banniere, lancer } = ouvrirEn('browser');
    banniere.ouvrirApplication();
    expect(lancer).toHaveBeenCalledWith(lienOuvertureApp(window.location.pathname + window.location.search));
    window.dispatchEvent(new Event('blur'));
    expect(banniere.visible).toBe(false);
  });

  it('« Ouvrir » sans effet : le bandeau reste et explique où trouver l\'application', () => {
    localStorage.setItem('pwa_installed', 'true');
    const { fixture, banniere } = ouvrirEn('browser');
    banniere.ouvrirApplication();
    vi.advanceTimersByTime(2500);
    expect(banniere.visible).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('menu Démarrer');
  });
});

describe('pageDepuisLien', () => {
  it('retrouve la page demandée, paramètres compris', () => {
    const page = '/admin/stages?statut=EN_COURS&x=1';
    expect(pageDepuisLien(lienOuvertureApp(page))).toBe(page);
  });

  it('refuse tout ce qui n\'est pas une page du portail', () => {
    const refuses = [
      null, '', 'https://exemple.com', 'web+sonabhy:ouvrir', 'web+sonabhy:ouvrir?page=%',
      lienOuvertureApp('//exemple.com'), lienOuvertureApp('/\\exemple.com'),
      lienOuvertureApp('https://exemple.com'), lienOuvertureApp('/ouvrir-app?lien=x'),
    ];
    for (const lien of refuses) expect(pageDepuisLien(lien)).toBe('/');
  });
});
