import { rechargerSiNouvelleVersion } from './nouvelle-version';

describe('rechargerSiNouvelleVersion — page restée ouverte pendant un déploiement', () => {
  const manquant = new TypeError('Failed to fetch dynamically imported module: https://exemple.test/chunk-ABCDEFGH.js');

  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('recharge sur la page demandée, une seule fois', () => {
    const ouvrir = vi.fn();
    expect(rechargerSiNouvelleVersion(manquant, '/dashboard/agent', ouvrir)).toBe(true);
    expect(ouvrir).toHaveBeenCalledWith('/dashboard/agent');
    expect(rechargerSiNouvelleVersion(manquant, '/dashboard/agent', ouvrir)).toBe(false);
    expect(ouvrir).toHaveBeenCalledTimes(1);
  });

  it('recharge de nouveau lors d\'un déploiement suivant', () => {
    const ouvrir = vi.fn();
    rechargerSiNouvelleVersion(manquant, '/', ouvrir);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
    expect(rechargerSiNouvelleVersion(manquant, '/', ouvrir)).toBe(true);
  });

  it('reconnaît Firefox et Safari, ignore les autres erreurs', () => {
    const ouvrir = vi.fn();
    expect(rechargerSiNouvelleVersion(new Error('Cannot read properties of undefined'), '/', ouvrir)).toBe(false);
    expect(rechargerSiNouvelleVersion(new TypeError('error loading dynamically imported module'), '/', ouvrir)).toBe(true);
    sessionStorage.clear();
    expect(rechargerSiNouvelleVersion(new TypeError('Importing a module script failed.'), '/', ouvrir)).toBe(true);
  });

  it('hors ligne : pas de rechargement', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const ouvrir = vi.fn();
    expect(rechargerSiNouvelleVersion(manquant, '/', ouvrir)).toBe(false);
    expect(ouvrir).not.toHaveBeenCalled();
  });
});
