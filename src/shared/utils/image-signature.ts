// image-signature.ts — Prépare une photo de signature ou de cachet pour l'apposer sur un document :
// réduction (800 px au plus), fond clair rendu transparent, recadrage au plus près du tracé, export PNG.
// Tout se fait dans le navigateur : le serveur ne reçoit que le PNG final.

const TAILLE_MAX = 800;
const MARGE = 8;

export function chargerImage(fichier: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(fichier);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image illisible')); };
    img.src = url;
  });
}

/** Partie effacée à la gomme, en pixels de l'image réduite (avant recadrage) : elle reste valable si le seuil change. */
export type Effacement =
  | { type: 'trait'; rayon: number; points: { x: number; y: number }[] }
  | { type: 'zone'; x: number; y: number; l: number; h: number };

/** Image prête : toile recadrée et position de son coin dans l'image réduite. */
export interface ImagePreparee { toile: HTMLCanvasElement; x0: number; y0: number }

export function appliquerEffacement(ctx: CanvasRenderingContext2D, e: Effacement): void {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  if (e.type === 'zone') {
    ctx.fillRect(e.x, e.y, e.l, e.h);
  } else if (e.points.length) {
    const [p, ...suite] = e.points;
    ctx.beginPath();
    ctx.arc(p.x, p.y, e.rayon, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = e.rayon * 2;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    suite.forEach(q => ctx.lineTo(q.x, q.y));
    ctx.stroke();
  }
  ctx.restore();
}

export const enPng = (toile: HTMLCanvasElement): Promise<Blob | null> => new Promise(resolve => toile.toBlob(b => resolve(b), 'image/png'));

/**
 * @param img    Photo d'origine
 * @param seuil  0–255 : un pixel plus clair que ce seuil devient transparent (fond du papier)
 * @returns PNG (fond transparent, recadré) ou null si rien ne reste (seuil trop bas)
 */
export function preparerImage(img: HTMLImageElement, seuil: number): Promise<Blob | null> {
  const prete = preparerToile(img, seuil);
  return prete ? enPng(prete.toile) : Promise.resolve(null);
}

/** Même préparation, avec les parties effacées. `seuil` null : image déjà détourée, le fond n'est pas retraité. */
export function preparerToile(img: HTMLImageElement, seuil: number | null, effacements: Effacement[] = []): ImagePreparee | null {
  const echelle = Math.min(1, TAILLE_MAX / Math.max(img.naturalWidth, img.naturalHeight));
  const l = Math.max(1, Math.round(img.naturalWidth * echelle));
  const h = Math.max(1, Math.round(img.naturalHeight * echelle));

  const source = document.createElement('canvas');
  source.width = l;
  source.height = h;
  const ctx = source.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, l, h);
  effacements.forEach(e => appliquerEffacement(ctx, e));
  const donnees = ctx.getImageData(0, 0, l, h);
  const px = donnees.data;

  let minX = l, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < l; x++) {
      const i = (y * l + x) * 4;
      if (!px[i + 3]) continue; // déjà transparent (gomme, image détourée)
      const luminance = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      if (seuil !== null && luminance >= seuil) {
        px[i + 3] = 0;
      } else {
        // Bord adouci : les pixels proches du seuil restent semi-transparents
        const ecart = seuil === null ? 40 : seuil - luminance;
        if (ecart < 40) px[i + 3] = Math.round(px[i + 3] * (ecart / 40));
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  ctx.putImageData(donnees, 0, 0);

  const x0 = Math.max(0, minX - MARGE), y0 = Math.max(0, minY - MARGE);
  const x1 = Math.min(l, maxX + MARGE + 1), y1 = Math.min(h, maxY + MARGE + 1);
  const sortie = document.createElement('canvas');
  sortie.width = x1 - x0;
  sortie.height = y1 - y0;
  sortie.getContext('2d')!.drawImage(source, x0, y0, sortie.width, sortie.height, 0, 0, sortie.width, sortie.height);
  return { toile: sortie, x0, y0 };
}
