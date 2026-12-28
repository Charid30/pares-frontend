// scene-fetes.ts — Scènes 3D des décorations de fêtes (Three.js) : calque transparent, sans interaction.
// Chargé à la demande par decoration-fete.ts, seulement quand une fête est active. 1 unité = 100 px à l'écran.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { FontLoader, type FontData } from 'three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import { CHIFFRES_POLICE } from './chiffres-police';

export type CodeFete = 'NOEL' | 'FIN_ANNEE' | 'TABASKI';
export interface OptionsScene {
  fete: CodeFete;
  /** Pages publiques : grand décor (sapin, année, mosquée) en plus de la guirlande. */
  vitrine: boolean;
  largeur: number;
  hauteur: number;
  /** Une seule image, sans mouvement (préférence « réduire les animations » ou ordinateur sans carte graphique). */
  fixe: boolean;
}
interface Pose { p: THREE.Vector3; d: THREE.Vector3; e?: number; neige?: number; ombre?: number; }
type Animation = (t: number, dt: number) => void;

/** Faux si le navigateur dessine la 3D sans carte graphique : le décor est alors affiché immobile. */
export function carteGraphiqueDisponible(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return gl !== null;
}

const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
const alea = (a: number, b: number) => a + Math.random() * (b - a);
const choix = <T>(t: T[]): T => t[Math.floor(Math.random() * t.length)];

function textureHalo() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!; const d = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  d.addColorStop(0, 'rgba(255,255,255,1)'); d.addColorStop(.18, 'rgba(255,255,255,.55)'); d.addColorStop(.5, 'rgba(255,255,255,.12)'); d.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = d; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
}
function textureFlocon() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  g.translate(64, 64); g.lineCap = 'round'; g.strokeStyle = '#fff'; g.shadowColor = 'rgba(255,255,255,.9)'; g.shadowBlur = 6;
  for (let i = 0; i < 6; i++) {
    g.rotate(Math.PI / 3); g.lineWidth = 5; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -52);
    for (const [y, l] of [[-20, 12], [-34, 13]]) { g.moveTo(0, y); g.lineTo(l, y - l); g.moveTo(0, y); g.lineTo(-l, y - l); }
    g.stroke();
  }
  return new THREE.CanvasTexture(c);
}
/** Grain (terre, écorce) pour le relief des matières. */
function textureGrain(n = 256) {
  const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d')!;
  g.fillStyle = '#808080'; g.fillRect(0, 0, n, n);
  for (let i = 0; i < 5200; i++) { const v = Math.floor(alea(70, 190)); g.fillStyle = `rgba(${v},${v},${v},.35)`; g.beginPath(); g.arc(alea(0, n), alea(0, n), alea(.5, 5), 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); return t;
}

export class SceneFetes {
  private readonly r: THREE.WebGLRenderer;
  private readonly env: THREE.Texture;
  private readonly halo = textureHalo();
  private readonly flocon = textureFlocon();
  private readonly grain = textureGrain();
  private readonly cam = new THREE.PerspectiveCamera(28, 1, .1, 200);
  private scene = new THREE.Scene();
  private bande = new THREE.Group(); // guirlande du haut
  private fond = new THREE.Group();  // grand décor des pages publiques
  private anims: Animation[] = [];
  private vitrine = false; private mobile = false; private fixe = false;
  private L = 0; private H = 0; private haut = 0; private l = 0;
  private t = 0; private derniere = 0; private requete = 0; private images = 0; private lentes = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.05;
    const p = new THREE.PMREMGenerator(this.r);
    this.env = p.fromScene(new RoomEnvironment(), .03).texture; p.dispose();
  }

  montrer({ fete, vitrine, largeur: w, hauteur: h, fixe }: OptionsScene): void {
    cancelAnimationFrame(this.requete); this.vider();
    this.vitrine = vitrine; this.fixe = fixe; this.images = 0; this.lentes = 0;
    this.L = w / 100; this.H = h / 100; this.mobile = w < 768;
    this.r.setPixelRatio(Math.min(devicePixelRatio, this.mobile ? 1.5 : 2)); this.r.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.position.set(0, 0, this.H / 2 / Math.tan(THREE.MathUtils.degToRad(14))); this.cam.updateProjectionMatrix();
    this.haut = this.H / 2;
    this.scene = new THREE.Scene(); this.scene.environment = this.env; this.scene.environmentIntensity = .75;
    const cle = new THREE.DirectionalLight('#fff1dc', 2.6); cle.position.set(-4, 7, 9);
    const contre = new THREE.DirectionalLight('#bcd4ff', 1.1); contre.position.set(6, 2, 4); this.scene.add(cle, contre);
    const e = !vitrine ? .36 : this.L < 8 ? .5 : 1; // discret dans les espaces de travail et sur les petites zones
    this.bande = new THREE.Group(); this.bande.scale.setScalar(e); this.bande.position.y = this.haut; this.l = this.L / e;
    this.fond = new THREE.Group(); this.scene.add(this.bande, this.fond);
    if (fete === 'NOEL') this.noel(); else if (fete === 'FIN_ANNEE') this.finAnnee(); else this.tabaski();
    this.t = 2; this.dessiner(0);
    if (!fixe) this.requete = requestAnimationFrame(this.boucle);
  }

  detruire(): void {
    cancelAnimationFrame(this.requete); this.vider();
    this.env.dispose(); this.halo.dispose(); this.flocon.dispose(); this.grain.dispose();
    this.r.dispose();
  }

  pause(): void { cancelAnimationFrame(this.requete); }

  /** Décor immobile : à rappeler quand la page défile. */
  redessiner(): void { if (this.fixe) this.dessiner(0); }

  private readonly boucle = (ms: number): void => {
    this.requete = requestAnimationFrame(this.boucle);
    if (document.hidden || ms - this.derniere < 24) return; // 40 images par seconde au plus, rien si l'onglet est caché
    const ecart = ms - this.derniere; this.derniere = ms;
    this.dessiner(Math.min(ecart / 1000, .05));
    // Ordinateur qui peine (moins de 12 images par seconde pendant 3 secondes) : la décoration devient immobile
    if (ecart < 1000 && ++this.images > 10) this.lentes = ecart > 83 ? this.lentes + 1 : 0;
    if (this.lentes > 24) { cancelAnimationFrame(this.requete); this.fixe = true; }
  };

  private dessiner(dt: number): void {
    this.t += dt;
    for (const a of this.anims) a(this.t, dt);
    const defile = window.scrollY / 100;
    this.fond.position.y = defile; this.fond.visible = defile < this.H; // le grand décor défile avec la page
    this.r.render(this.scene, this.cam);
  }

  private vider(): void {
    this.anims = [];
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh; m.geometry?.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat?.dispose();
    });
  }

  // ───────── éléments communs
  private or(p: THREE.MeshPhysicalMaterialParameters = {}): THREE.MeshPhysicalMaterial { return new THREE.MeshPhysicalMaterial({ color: '#e2ab3f', metalness: 1, roughness: .2, clearcoat: .6, clearcoatRoughness: .15, emissive: '#7a4a08', emissiveIntensity: .45, ...p }); }
  private lueur(couleur: string, taille: number, o = .8): THREE.Sprite {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.halo, color: couleur, transparent: true, opacity: o, depthWrite: false }));
    s.scale.setScalar(taille); return s;
  }
  /** Suspend un objet à un fil et le fait se balancer. */
  private suspendre(objet: THREE.Object3D, x: number, y: number, fil: number, z = 0, amp = .05): void {
    const g = new THREE.Group(); g.position.set(x, y, z);
    const f = new THREE.Mesh(new THREE.CylinderGeometry(.008, .008, fil, 6), new THREE.MeshStandardMaterial({ color: '#b98a35', metalness: .8, roughness: .4 }));
    f.position.y = -fil / 2; objet.position.y = -fil; g.add(f, objet); this.bande.add(g);
    const ph = alea(0, 6), v = 1.5 / Math.sqrt(fil + .5);
    this.anims.push((t) => { g.rotation.z = Math.sin(t * v + ph) * amp; g.rotation.x = Math.cos(t * v * .8 + ph) * amp * .6; objet.rotation.y = Math.sin(t * .35 + ph) * .7; });
  }
  /** Guirlandes en festons sur toute la largeur. */
  private festons(pas: number, fleche: number, y: number): THREE.QuadraticBezierCurve3[] {
    const n = Math.max(2, Math.round(this.l / pas)), l = this.l / n, out: THREE.QuadraticBezierCurve3[] = [];
    for (let i = 0; i < n; i++) {
      const x = -this.l / 2 + i * l;
      out.push(new THREE.QuadraticBezierCurve3(V(x, y), V(x + l / 2, y - fleche * 2), V(x + l, y)));
    }
    return out;
  }
  private ampoules(courbes: THREE.QuadraticBezierCurve3[], parCourbe: number, couleurs: string[], taille = .045, retombee = .1): void {
    for (const c of courbes) for (let i = 0; i < parCourbe; i++) {
      const p = c.getPoint((i + .5) / parCourbe), k = choix(couleurs);
      const m = new THREE.Mesh(new THREE.SphereGeometry(taille, 14, 14), new THREE.MeshStandardMaterial({ color: k, emissive: k, emissiveIntensity: 1.6, roughness: .25 }));
      m.scale.y = 1.35; m.position.set(p.x, p.y - retombee, p.z + .14); const s = this.lueur(k, taille * 9, .5); s.position.copy(m.position); this.bande.add(m, s);
      const ph = alea(0, 6.3), v = alea(1, 2.4);
      this.anims.push((t) => { const a = .55 + .45 * Math.sin(t * v + ph); m.material.emissiveIntensity = .5 + 1.7 * a; s.material.opacity = .12 + .5 * a; });
    }
  }
  /** Aiguilles de sapin : une seule géométrie répétée des milliers de fois. */
  private aiguilles(poses: Pose[], long = .17): THREE.InstancedMesh {
    const g = new THREE.ConeGeometry(.0075, long, 4, 1); g.translate(0, long / 2, 0);
    const m = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: .75, envMap: this.env, envMapIntensity: .16 }), poses.length);
    const o = new THREE.Object3D(), haut = V(0, 1, 0), k = new THREE.Color();
    poses.forEach(({ p, d, e = 1, neige = 0, ombre = 1 }, i) => {
      o.position.copy(p); o.quaternion.setFromUnitVectors(haut, d.normalize()); o.scale.set(1, e, 1); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
      if (Math.random() < neige) k.set('#eef5fb'); else k.setHSL(alea(.34, .4), alea(.5, .7), alea(.05, .15) * ombre); m.setColorAt(i, k);
    });
    return m;
  }
  private boule(couleur: string, r = .24, mat = false): THREE.Group {
    const g = new THREE.Group();
    const s = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 48), new THREE.MeshPhysicalMaterial({ color: couleur, metalness: mat ? .35 : .85, roughness: mat ? .42 : .1, clearcoat: 1, clearcoatRoughness: .06 }));
    s.position.y = -r - .06; const c = new THREE.Mesh(new THREE.CylinderGeometry(r * .24, r * .26, .07, 20), this.or()); c.position.y = -.045;
    const a = new THREE.Mesh(new THREE.TorusGeometry(.03, .008, 8, 20), this.or()); g.add(s, c, a); return g;
  }
  private etoile(r: number, ep = .06, mat = this.or()): THREE.Mesh {
    const f = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * .45 : r; if (i) f.lineTo(Math.cos(a) * q, Math.sin(a) * q); else f.moveTo(Math.cos(a) * q, Math.sin(a) * q); }
    const g = new THREE.ExtrudeGeometry(f, { depth: ep, bevelEnabled: true, bevelSize: r * .12, bevelThickness: r * .16, bevelSegments: 5 }); g.translate(0, 0, -ep / 2);
    return new THREE.Mesh(g, mat);
  }
  /** Particules qui tombent (vitesse négative : qui montent). */
  private chute(nb: number, creer: (nb: number) => THREE.InstancedMesh, vit: number, balancement: number): void {
    const m = creer(nb), o = new THREE.Object3D(), P: { x: number; y: number; z: number; v: number; ph: number; rx: number; ry: number; e: number }[] = [];
    const prof = 6;
    for (let i = 0; i < nb; i++) P.push({ x: alea(-.6, .6) * this.L, y: alea(-.6, .6) * this.H, z: alea(-prof, 3), v: alea(vit * .6, vit * 1.4), ph: alea(0, 6.3), rx: alea(-2, 2), ry: alea(-2, 2), e: alea(.55, 1.2) });
    this.scene.add(m);
    this.anims.push((t, dt) => {
      P.forEach((p, i) => {
        p.y -= p.v * dt; if (Math.abs(p.y) > this.H * .62) { p.y = Math.sign(vit) * this.H * .62; p.x = alea(-.6, .6) * this.L; }
        o.position.set(p.x + Math.sin(t * .7 + p.ph) * balancement, p.y, p.z); o.rotation.set(t * p.rx + p.ph, t * p.ry, p.ph); o.scale.setScalar(p.e); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
      });
      m.instanceMatrix.needsUpdate = true;
    });
  }

  // ───────── NOËL
  private noel(): void {
    const y = .02, courbes = this.festons(this.mobile ? 2.2 : 3.4, .3, y), poses: Pose[] = [];
    for (const c of courbes) { const n = Math.round(c.getLength() * 400);
      for (let i = 0; i < n; i++) { const u = Math.random(), a = alea(0, 6.3), t = c.getTangent(u);
        poses.push({ p: c.getPoint(u), d: V(t.x * .9 * choix([1, 1, -1]) , Math.sin(a), Math.cos(a)), e: alea(.8, 1.5), neige: Math.sin(a) > .5 ? .35 : .04 }); } }
    this.bande.add(this.aiguilles(poses, .2));
    this.ampoules(courbes, this.mobile ? 5 : 8, ['#ffc46b', '#ffb347', '#ffd9a0'], .036, .12);
    const k = ['#b3121d', '#d9a032', '#0f5c3a', '#b3121d', '#c9ced6'];
    courbes.forEach((c, i) => {
      const p = c.getPoint(1); if (i < courbes.length - 1) this.suspendre(this.boule(k[i % 5], .25), p.x, p.y - .1, alea(.3, .55), .2);
      const q = c.getPoint(.5); this.suspendre(this.boule(k[(i + 2) % 5], .17, true), q.x - .3, q.y - .08, alea(.18, .3), .2);
    });
    this.chute(!this.vitrine ? 35 : this.mobile ? 60 : 130, (nb) => new THREE.InstancedMesh(new THREE.PlaneGeometry(.15, .15), new THREE.MeshBasicMaterial({ map: this.flocon, color: this.vitrine ? '#dbe9f6' : '#9dbbd8', transparent: true, opacity: .9, side: THREE.DoubleSide, depthWrite: false }), nb), .55, .4);
    if (this.vitrine) this.sapin();
  }
  private sapin(): void {
    const g = new THREE.Group(), h = Math.min(4.6, this.H * .56, this.L * .5), poses: Pose[] = [], accroches: THREE.Vector3[] = [], etages = 17;
    for (let e = 0; e < etages; e++) {
      const f = e / etages, y = f * h * .95, R = h * .37 * (1 - f) ** .92 + .07, nb = Math.max(6, Math.round(20 * (1 - f) + 5));
      for (let b = 0; b < nb; b++) {
        const a = (b + (e % 2) * .5) / nb * 6.283 + alea(-.1, .1), dir = V(Math.cos(a), -.32, Math.sin(a)), l = R * alea(.88, 1.1), n = Math.round(l * 62) + 10;
        for (let i = 0; i < n; i++) {
          const u = alea(.12, 1), p = dir.clone().multiplyScalar(l * u); p.y += y + u * u * l * .16; const c = alea(0, 6.3);
          poses.push({ p, d: V(dir.x * 1.1 + Math.cos(c) * .7 * -dir.z, Math.sin(c) * .75, dir.z * 1.1 + Math.cos(c) * .7 * dir.x), e: alea(.7, 1.25), neige: Math.sin(c) > .55 ? .34 * u : .02, ombre: .35 + u * .8 });
        }
        if (Math.random() < .42) accroches.push(dir.clone().multiplyScalar(l * .98).add(V(0, y - .02, 0)));
      }
    }
    const vert = this.aiguilles(poses, .19); g.add(vert);
    const tronc = new THREE.Mesh(new THREE.CylinderGeometry(.02, .14, h, 12), new THREE.MeshStandardMaterial({ color: '#2f1c10', roughness: 1, envMap: this.env, envMapIntensity: .2, bumpMap: this.grain, bumpScale: 2 })); tronc.position.y = h / 2 - .45; g.add(tronc);
    const k = ['#b3121d', '#d9a032', '#c9ced6', '#8f0f19', '#e0b659'];
    for (const p of accroches) {
      if (Math.random() < .5) { const b = this.boule(choix(k), alea(.075, .115), Math.random() < .35); b.position.copy(p); g.add(b); }
      else { const c = choix(['#ffd08a', '#ffc15e']), m = new THREE.Mesh(new THREE.SphereGeometry(.026, 10, 10), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 2 })), s = this.lueur(c, .42, .6); m.position.copy(p); s.position.copy(p); g.add(m, s);
        const ph = alea(0, 6), v = alea(.8, 2); this.anims.push((t) => { s.material.opacity = .2 + .5 * (.5 + .5 * Math.sin(t * v + ph)); }); }
    }
    const et = this.etoile(.24, .05, this.or({ emissive: '#ffb52e', emissiveIntensity: .35 })); et.position.y = h * .95 + .27; const ls = this.lueur('#ffce6a', 1.5, .55); ls.position.y = et.position.y; g.add(et, ls);
    // cadeaux
    const boite = (c: string, r: string, l: number, h2: number, x: number, z: number, ry: number) => {
      const b = new THREE.Group(), pap = new THREE.Mesh(new RoundedBoxGeometry(l, h2, l, 4, .02), new THREE.MeshPhysicalMaterial({ color: c, roughness: .38, clearcoat: .5, metalness: .05 })), mr = new THREE.MeshPhysicalMaterial({ color: r, roughness: .25, metalness: .45, clearcoat: .7 });
      b.add(pap, new THREE.Mesh(new THREE.BoxGeometry(l * 1.012, h2 * 1.012, l * .16), mr), new THREE.Mesh(new THREE.BoxGeometry(l * .16, h2 * 1.012, l * 1.012), mr));
      for (const s of [-1, 1]) { const n = new THREE.Mesh(new THREE.TorusGeometry(l * .15, l * .035, 10, 26), mr); n.position.set(s * l * .14, h2 / 2 + l * .09, 0); n.rotation.set(.3, 0, s * -.5); n.scale.set(1, .7, 2.2); b.add(n); }
      b.position.set(x, -.5 + h2 / 2, z); b.rotation.y = ry; g.add(b);
    };
    boite('#a3131d', '#e0b04a', .72, .5, -.85, .75, .4); boite('#174c36', '#e9e2d0', .5, .62, .55, 1.05, -.3); boite('#ede4d3', '#b3121d', .56, .36, 1.12, .45, .7); boite('#c79a3b', '#7d0e16', .36, .3, -.12, 1.25, .1);
    g.position.set(this.L / 2 - h * .37 - .45, -this.haut + .62, 0); g.rotation.x = .1; this.fond.add(g);
    this.anims.push((t) => { g.rotation.y = Math.sin(t * .12) * .35; });
  }

  // ───────── FIN D'ANNÉE
  private finAnnee(): void {
    const y = .02, or = this.or(), arg = this.or({ color: '#d7dbe2', roughness: .16 }), n = Math.round(this.l / (this.mobile ? .85 : 1.15));
    for (let i = 0; i < n; i++) {
      const x = -this.l / 2 + (i + .5) * this.l / n + alea(-.15, .15), type = i % 4;
      if (type === 0) this.suspendre(this.etoile(alea(.15, .22), .05, or), x, y, alea(.55, 1), alea(-.3, .3), .07);
      else if (type === 2) this.suspendre(this.boule(choix(['#e2ab3f', '#d7dbe2', '#1c1c22']), alea(.14, .2)), x, y, alea(.25, .7), 0, .06);
      else { // serpentin métallisé
        const pts: THREE.Vector3[] = [], l = alea(.7, 1.25); for (let k = 0; k <= 90; k++) { const u = k / 90; pts.push(V(Math.cos(u * 30) * .075, -u * l, Math.sin(u * 30) * .075)); }
        const s = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 220, .017, 6), type === 1 ? or : arg); this.suspendre(s, x, y, .05, 0, .06);
      }
    }
    const coul = ['#e2ab3f', '#f0cf7d', '#d7dbe2', '#c0392b', '#e2ab3f'];
    this.chute(!this.vitrine ? 35 : this.mobile ? 60 : 150, (nb) => { const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(.085, .13), new THREE.MeshStandardMaterial({ metalness: .8, roughness: .26, side: THREE.DoubleSide }), nb); const k = new THREE.Color(); for (let i = 0; i < nb; i++) m.setColorAt(i, k.set(choix(coul))); return m; }, .75, .3);
    if (!this.vitrine) return;
    // Année en ballons dorés
    const an = new Date().getMonth() > 5 ? new Date().getFullYear() + 1 : new Date().getFullYear(), g = new THREE.Group(), f = new FontLoader().parse(CHIFFRES_POLICE as unknown as FontData), t0 = Math.min(1.5, this.L / 7);
    let x = 0;
    for (const ch of String(an)) {
      const geo = new TextGeometry(ch, { font: f, size: t0, depth: t0 * .1, curveSegments: 20, bevelEnabled: true, bevelThickness: t0 * .15, bevelSize: t0 * .075, bevelSegments: 14 }); geo.computeBoundingBox(); const b = geo.boundingBox!; geo.translate(-b.min.x, 0, 0);
      const m = new THREE.Mesh(geo, this.or({ roughness: .13, color: '#eab74a' })); m.position.x = x; x += b.max.x - b.min.x + t0 * .08; g.add(m);
      const ph = alea(0, 6); this.anims.push((t) => { m.position.y = Math.sin(t * .8 + ph) * .06; m.rotation.y = Math.sin(t * .5 + ph) * .13; });
    }
    g.position.set(this.mobile ? -x / 2 : this.L / 2 - x - .7, -this.haut + .75, 0); this.fond.add(g);
    this.artifices();
  }
  private artifices(): void {
    interface Tir { m: THREE.Points; o: THREE.Vector3; age: number; c: THREE.Color; v: THREE.Vector3[]; }
    const N = 170, tirs: Tir[] = [];
    const tirer = (s: Tir) => {
      s.o = V(alea(-.05, .42) * this.L, alea(.02, .32) * this.H, alea(-4, -1)); s.age = -alea(0, 2.4); s.c = new THREE.Color(choix(['#ffd27a', '#ff8a5c', '#ffffff', '#ff5d5d', '#9fd0ff', '#ffe9b0']));
      s.v = Array.from({ length: N }, () => { const a = alea(0, 6.283), z = alea(-1, 1), q = Math.sqrt(1 - z * z), v = alea(1.35, 1.75); return V(Math.cos(a) * q * v, Math.sin(a) * q * v, z * v); });
    };
    const TR = 7;
    for (let k = 0; k < (this.mobile ? 2 : 4); k++) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * TR * 3), 3)); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * TR * 4), 4));
      const m = new THREE.Points(geo, new THREE.PointsMaterial({ size: .13, map: this.halo, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false })); m.frustumCulled = false; this.fond.add(m);
      const s: Tir = { m, o: V(0, 0), age: 0, c: new THREE.Color(), v: [] }; tirer(s); s.age = this.fixe ? .9 : -k * 1.1; tirs.push(s);
    }
    this.anims.push((t, dt) => { for (const s of tirs) {
      s.age += dt; if (s.age > 2.9) tirer(s); const P = s.m.geometry.getAttribute('position'), C = s.m.geometry.getAttribute('color'); s.m.visible = s.age > 0; if (s.age <= 0) continue;
      for (let i = 0; i < N; i++) for (let j = 0; j < TR; j++) {
        const a = Math.max(0, s.age - j * .05), d = (1 - Math.exp(-a * 1.7)) / 1.35, id = i * TR + j;
        P.setXYZ(id, s.o.x + s.v[i].x * d, s.o.y + s.v[i].y * d - .16 * a * a, s.o.z + s.v[i].z * d);
        const o = Math.max(0, 1 - s.age / 2.7) * (1 - j / TR) ** .7 * 1.5 * (s.age > 1.5 ? .55 + .45 * Math.sin(s.age * 40 + i) : 1); C.setXYZW(id, s.c.r, s.c.g, s.c.b, o);
      }
      P.needsUpdate = C.needsUpdate = true;
    } });
  }

  // ───────── TABASKI
  private tabaski(): void {
    const y = .02, courbes = this.festons(this.mobile ? 2.2 : 3.6, .26, y);
    for (const c of courbes) this.bande.add(new THREE.Mesh(new THREE.TubeGeometry(c, 40, .012, 6), this.or({ roughness: .35 })));
    this.ampoules(courbes, this.mobile ? 5 : 9, ['#ffc873', '#ffb84d'], .034, .05);
    courbes.forEach((c, i) => {
      if (i < courbes.length - 1) { const p = c.getPoint(1); this.suspendre(this.lanterne(['#1c7a5a', '#b0302a', '#b5792a'][i % 3], this.mobile ? .75 : 1), p.x, p.y, alea(.15, .4), .1, .045); }
      const q = c.getPoint(.5); this.suspendre(i % 2 ? this.etoile(.12, .04) : this.croissant(.2), q.x, q.y, .22, .1, .07);
    });
    this.chute(!this.vitrine ? 25 : this.mobile ? 30 : 70, (nb) => new THREE.InstancedMesh(new THREE.OctahedronGeometry(.022), this.or(), nb), -.16, .5);
    if (this.vitrine) this.mosquee();
  }
  private croissant(r: number): THREE.Mesh {
    const f = new THREE.Shape(), a = .72; f.absarc(0, 0, r, a, 6.283 - a, false); const x = Math.cos(a) * r, dy = Math.sin(a) * r, cx = r * .42, q = Math.hypot(x - cx, dy), b = Math.atan2(dy, x - cx); f.absarc(cx, 0, q, -b, b, true);
    const g = new THREE.ExtrudeGeometry(f, { depth: r * .12, bevelEnabled: true, bevelSize: r * .05, bevelThickness: r * .13, bevelSegments: 8, curveSegments: 48 }); g.translate(0, -r, -r * .06);
    return new THREE.Mesh(g, this.or());
  }
  private lanterne(couleur: string, e = 1): THREE.Group {
    const g = new THREE.Group(), or = this.or({ color: '#c9943a', roughness: .3 });
    const tour = (pts: number[][], m: THREE.Material = or, seg = 8) => new THREE.Mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg), m);
    g.add(tour([[0, 0], [.02, -.02], [.025, -.07], [.05, -.09], [.09, -.13], [.17, -.2], [.215, -.27], [.23, -.3], [.23, -.33]]));
    const verre = new THREE.MeshPhysicalMaterial({ color: couleur, emissive: '#ff9d3c', emissiveIntensity: .55, transparent: true, opacity: .74, roughness: .12, clearcoat: 1, side: THREE.DoubleSide });
    g.add(tour([[.2, -.33], [.235, -.45], [.235, -.62], [.17, -.75]], verre));
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, c = new THREE.CatmullRomCurve3([[.205, -.33], [.243, -.45], [.243, -.62], [.175, -.755]].map(([r, h]) => V(Math.sin(a) * r, h, Math.cos(a) * r))); g.add(new THREE.Mesh(new THREE.TubeGeometry(c, 16, .011, 6), or));
      const l = new THREE.Mesh(new THREE.TorusGeometry(.045, .006, 6, 18), or), b = a + .3927; l.position.set(Math.sin(b) * .226, -.535, Math.cos(b) * .226); l.rotation.y = b; g.add(l); }
    for (const [r, h] of [[.232, -.33], [.246, -.45], [.246, -.62], [.18, -.755]]) { const t = new THREE.Mesh(new THREE.TorusGeometry(r, .013, 8, 8), or); t.rotation.set(Math.PI / 2, 0, 0.0); t.rotation.z = Math.PI / 2; t.position.y = h; g.add(t); }
    g.add(tour([[.18, -.755], [.12, -.81], [.05, -.84], [.03, -.88], [.012, -.95], [0, -.96]]));
    const l1 = this.lueur('#ffb24d', 1.25, .5), l2 = this.lueur('#ffe2a8', .42, .9); l1.position.y = l2.position.y = -.54; g.add(l1, l2); g.scale.setScalar(e);
    const ph = alea(0, 6); this.anims.push((t) => { const v = .8 + .12 * Math.sin(t * 5 + ph) + .08 * Math.sin(t * 13 + ph * 2); l1.material.opacity = .5 * v; verre.emissiveIntensity = .6 * v; });
    const boite = new THREE.Group(); boite.add(g); return boite;
  }
  /** Mosquée de terre de style soudano-sahélien (inspirée de Bobo-Dioulasso). */
  private mosquee(): void {
    const g = new THREE.Group(), terre = new THREE.MeshStandardMaterial({ color: '#a8693a', roughness: 1, bumpMap: this.grain, bumpScale: 5, envMap: this.env, envMapIntensity: .22 }), bois = new THREE.MeshStandardMaterial({ color: '#2e1a0d', roughness: 1, envMap: this.env, envMapIntensity: .2 }), noir = new THREE.MeshStandardMaterial({ color: '#2a1509', emissive: '#ff9a3a', emissiveIntensity: .75, roughness: 1 });
    const tour = (x: number, z: number, r: number, h: number, piques = 5) => {
      const pts = [[r, 0], [r * .96, h * .25], [r * .8, h * .55], [r * .58, h * .8], [r * .34, h * .94], [r * .12, h], [0, h * 1.005]].map(([a, b]) => new THREE.Vector2(a, b));
      const m = new THREE.Mesh(new THREE.LatheGeometry(new THREE.SplineCurve(pts).getPoints(30).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y)), 30), terre); m.position.set(x, 0, z); g.add(m);
      for (let e = 0; e < piques; e++) { const u = .22 + e * .62 / piques, ry = r * (1 - u * u * .72), nb = 7; for (let i = 0; i < nb; i++) { const a = (i + (e % 2) * .5) / nb * 6.283, b = new THREE.Mesh(new THREE.CylinderGeometry(.013, .016, ry * 2 + .26, 6), bois); if (Math.sin(a) < -.2) continue; b.scale.y = .55; b.position.set(x + Math.cos(a) * ry * .75, h * u, z + Math.sin(a) * ry * .75); b.quaternion.setFromUnitVectors(V(0, 1, 0), V(Math.cos(a), 0, Math.sin(a))); g.add(b); } }
      const o = new THREE.Mesh(new THREE.SphereGeometry(.05, 16, 16), new THREE.MeshStandardMaterial({ color: '#f3e8d6', roughness: .4 })); o.scale.y = 1.4; o.position.set(x, h + .05, z); g.add(o);
    };
    const mur = new THREE.Mesh(new RoundedBoxGeometry(4, 1.15, 1.2, 6, .14), terre); mur.position.set(0, .56, -.5); g.add(mur);
    for (let i = 0; i < 9; i++) if (i !== 2 && i !== 6) tour(-2 + i * .5, .12, .17, 1.5, 3);
    tour(-1, .05, .46, 2.75, 6); tour(1, .05, .4, 2.25, 5);
    for (const x of [-.25, .25]) { const f = new THREE.Shape(); f.moveTo(-.1, 0); f.lineTo(-.1, .36); f.quadraticCurveTo(-.1, .5, 0, .56); f.quadraticCurveTo(.1, .5, .1, .36); f.lineTo(.1, 0); const p = new THREE.Mesh(new THREE.ShapeGeometry(f, 12), noir); p.position.set(x, 0, .115); g.add(p); }
    const sol = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.9, .16, 60), terre); sol.position.set(0, -.08, .2); g.add(sol);
    const lu = this.croissant(.95); lu.rotation.z = .45; const L = new THREE.Group(); L.add(lu); L.position.set(.95, 5.1, -1.6); const hl = this.lueur('#ffd98c', 4.6, .38); hl.position.set(0, -.95, -.3); L.add(hl); const e = this.etoile(.2, .05); e.position.set(.75, -.8, .1); L.add(e); g.add(L);
    this.anims.push((t) => { L.rotation.y = Math.sin(t * .35) * .4; });
    const s = this.mobile ? .72 : Math.min(1.05, this.H / 8.6, this.L / 11); g.scale.setScalar(s); g.position.set(this.mobile ? 0 : this.L / 2 - 3.25 * s, -this.haut + .28, -.4); g.rotation.x = .07; this.fond.add(g);
    this.anims.push((t) => { g.rotation.y = -.22 + Math.sin(t * .15) * .12; });
  }
}
