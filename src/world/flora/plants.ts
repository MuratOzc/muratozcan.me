import { BufferAttribute, BufferGeometry, Color, IcosahedronGeometry, Vector3 } from 'three';
import { isTouch } from '../../device';
import { rng } from './s3';

type RGB = [number, number, number];
export type Rand = () => number;

export const linear = (hex: number): RGB => new Color(hex).toArray() as RGB;
export const blend = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as RGB;
export const dim = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];

/** Collects vertices with the attributes PLANT in material.ts reads. */
export class Sprout {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly flex: number[] = [];
  private readonly index: number[] = [];

  vertex(p: Vector3, n: Vector3, c: RGB, sway: number, flutter = 0, own = 0): number {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.color.push(c[0], c[1], c[2]);
    this.flex.push(sway, flutter, own);
    return this.position.length / 3 - 1;
  }

  face(...corners: number[]): void {
    for (let i = 2; i < corners.length; i++) this.index.push(corners[0], corners[i - 1], corners[i]);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.color), 3));
    g.setAttribute('aFlex', new BufferAttribute(new Float32Array(this.flex), 3));
    g.setIndex(this.index);
    return g;
  }
}

const UP = new Vector3(0, 1, 0);

export interface Bark {
  colour: (t: number, around: number) => RGB;
  sway: (y: number) => number;
}

export function limb(s: Sprout, points: Vector3[], radii: number[], sides: number, bark: Bark): void {
  const rings: number[][] = [];
  const a = new Vector3();
  const b = new Vector3();
  const dir = new Vector3();
  const n = new Vector3();
  points.forEach((p, i) => {
    dir.subVectors(points[Math.min(points.length - 1, i + 1)], points[Math.max(0, i - 1)]).normalize();
    a.crossVectors(dir, Math.abs(dir.y) > 0.9 ? new Vector3(1, 0, 0) : UP).normalize();
    b.crossVectors(dir, a);
    const ring: number[] = [];
    for (let k = 0; k < sides; k++) {
      const w = (k / sides) * Math.PI * 2;
      n.copy(a).multiplyScalar(Math.cos(w)).addScaledVector(b, Math.sin(w));
      const at = p.clone().addScaledVector(n, radii[i]);
      ring.push(s.vertex(at, n, bark.colour(i / (points.length - 1), k / sides), bark.sway(at.y)));
    }
    rings.push(ring);
  });
  for (let i = 1; i < rings.length; i++) {
    for (let k = 0; k < sides; k++) {
      const m = (k + 1) % sides;
      s.face(rings[i - 1][k], rings[i - 1][m], rings[i][m], rings[i][k]);
    }
  }
}

export interface Blob {
  at: Vector3;
  r: Vector3;
}

export interface Foliage {
  leaves: number;
  size: number;
  slim: number;
  core: number;
  detail: number;
  round?: boolean;
  dark: RGB;
  mid: RGB;
  light: RGB;
  accent?: RGB;
  accents?: number;
  sway: (y: number) => number;
  flutter?: number;
}

export function foliage(s: Sprout, blobs: Blob[], f: Foliage, r: Rand): void {
  const heart = blobs.reduce((v, b) => v.add(b.at), new Vector3()).divideScalar(blobs.length);
  const low = Math.min(...blobs.map((b) => b.at.y - b.r.y));
  const high = Math.max(...blobs.map((b) => b.at.y + b.r.y));
  const p = new Vector3();
  const n = new Vector3();
  const out = new Vector3();

  for (const b of blobs) {
    const ico = new IcosahedronGeometry(1, f.detail).attributes.position;
    const seen = new Map<string, number>();
    const corners: number[] = [];
    for (let i = 0; i < ico.count; i++) {
      n.fromBufferAttribute(ico, i).normalize();
      const key = `${n.x.toFixed(4)},${n.y.toFixed(4)},${n.z.toFixed(4)}`;
      let v = seen.get(key);
      if (v === undefined) {
        const lump = f.core * (1 + 0.09 * Math.sin(n.x * 7 + b.at.x * 9) * Math.cos(n.z * 6 + n.y * 5));
        p.copy(n).multiply(b.r).multiplyScalar(lump).add(b.at);
        const lit = (p.y - low) / (high - low);
        v = s.vertex(p, n, blend(f.dark, f.mid, 0.35 + 0.65 * lit), f.sway(p.y), 0.5);
        seen.set(key, v);
      }
      corners.push(v);
    }
    for (let i = 0; i < corners.length; i += 3) s.face(corners[i], corners[i + 1], corners[i + 2]);
  }

  const area = blobs.map((b) => b.r.x * b.r.y + b.r.y * b.r.z + b.r.x * b.r.z);
  const total = area.reduce((x, y) => x + y, 0);
  const long = new Vector3();
  const wide = new Vector3();
  const tilt = new Vector3();
  for (let made = 0, tries = 0; made < f.leaves && tries < f.leaves * 6; tries++) {
    let pick = r() * total;
    let which = 0;
    while (which < blobs.length - 1 && (pick -= area[which]) > 0) which++;
    const b = blobs[which];
    const y = 1 - 2 * r();
    const w = r() * Math.PI * 2;
    const q = Math.sqrt(1 - y * y);
    n.set(q * Math.cos(w), y, q * Math.sin(w));
    p.copy(n).multiply(b.r).multiplyScalar(0.92 + 0.13 * r()).add(b.at);
    const buried = blobs.some((o, i) => {
      if (i === which) return false;
      const d = out.subVectors(p, o.at).divide(o.r).length();
      return d < 0.86;
    });
    if (buried) continue;
    made++;
    n.divide(b.r).normalize();
    out.subVectors(p, heart).normalize();
    const lit = Math.max(0, Math.min(1, (p.y - low) / (high - low)));
    const up = n.y * 0.5 + 0.5;
    let c = up < 0.5 ? blend(f.dark, f.mid, up * 2) : blend(f.mid, f.light, (up - 0.5) * 2);
    c = blend(f.dark, c, 0.45 + 0.55 * lit);
    const accent = f.accent && r() < (f.accents ?? 0);
    if (accent) c = f.accent!;
    c = dim(c, 0.88 + 0.24 * r());
    const normal = n.clone().lerp(out, 0.35).normalize();

    tilt.set(r() - 0.5, r() - 0.5, r() - 0.5);
    long.crossVectors(n, tilt).normalize();
    wide.crossVectors(long, n).normalize();
    const lift = 0.25 + 0.5 * r();
    long.multiplyScalar(Math.cos(lift)).addScaledVector(n, Math.sin(lift));
    const size = f.size * (0.7 + 0.6 * r()) * (accent ? 0.7 : 1);
    const half = size / f.slim / 2;
    const sway = f.sway(p.y);
    const flutter = f.flutter ?? 1;
    const corner = (l: number, k: number, fold: number) => {
      const at = p.clone().addScaledVector(long, l * size).addScaledVector(wide, k * half).addScaledVector(n, fold * half);
      const lean = normal.clone().addScaledVector(wide, k * 0.16).normalize();
      return s.vertex(at, lean, dim(c, 0.9 + 0.2 * l), sway, flutter, 1);
    };
    const root = corner(-0.35, 0, 0);
    const tip = corner(0.65, 0, -0.1);
    if (f.round) {
      const [a, b, c2, d] = [corner(-0.08, 0.8, 0.25), corner(0.32, 0.92, 0.3), corner(0.32, -0.92, 0.3), corner(-0.08, -0.8, 0.25)];
      s.face(root, a, b, tip, c2, d);
    } else {
      s.face(root, corner(0.1, 1, 0.35), tip, corner(0.1, -1, 0.35));
    }
  }
}

export interface Species {
  /** The full tree, which is slow to grow and only seen from close by. */
  near: () => BufferGeometry;
  far: BufferGeometry;
  sparse: BufferGeometry;
  radius: number;
  middle: number;
}

function bend(top: number, amount: number): (y: number) => number {
  return (y) => amount * Math.max(0, y / top) ** 2;
}

type Fineness = 'near' | 'far' | 'sparse';

function species(
  make: (s: Sprout, near: boolean, r: Rand, dress: (f: Foliage) => Foliage) => void,
  seed: number,
  radius: number,
  middle: number,
): Species {
  const grow = (fineness: Fineness) => {
    const s = new Sprout();
    make(s, fineness === 'near', rng(seed), (f) => {
      if (fineness === 'sparse') return { ...f, leaves: f.leaves * 0.15, size: f.size * 1.75, detail: f.leaves < 500 ? 0 : 1 };
      return isTouch ? { ...f, leaves: f.leaves / 2, size: f.size * 1.35 } : f;
    });
    return s.build();
  };
  return { near: () => grow('near'), far: grow('far'), sparse: grow('sparse'), radius, middle };
}

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

export function oak(seed: number): Species {
  const sway = bend(4, 0.07);
  const dark = linear(0x80674a);
  const pale = linear(0xb39a78);
  return species((s, near, r, dress) => {
    const bark: Bark = {
      colour: (t, a) => dim(blend(dark, pale, 0.4 + 0.4 * Math.sin(a * 19 + t * 5)), 0.8 + 0.25 * t),
      sway,
    };
    const lean = v((r() - 0.5) * 0.4, 0, (r() - 0.5) * 0.4);
    const fork = v(lean.x * 0.7, 1.45, lean.z * 0.7);
    limb(
      s,
      [v(0, -0.08, 0), v(0, 0.1, 0), v(lean.x * 0.15, 0.4, lean.z * 0.15), v(lean.x * 0.5, 1, lean.z * 0.5), fork, v(lean.x, 2.3, lean.z)],
      [0.36, 0.25, 0.185, 0.155, 0.15, 0.06],
      near ? 10 : 6,
      bark,
    );
    const blobs: Blob[] = [{ at: v(lean.x, 2.95, lean.z), r: v(0.98, 0.86, 0.98) }];
    const n = 5;
    const spin = r() * 6;
    for (let i = 0; i < n; i++) {
      const w = spin + (i / n) * Math.PI * 2 + (r() - 0.5) * 0.5;
      const out = 0.92 + r() * 0.35;
      const at = v(fork.x + Math.cos(w) * out, 2.1 + r() * 0.5, fork.z + Math.sin(w) * out);
      const size = 0.58 + r() * 0.2;
      blobs.push({ at, r: v(size, size * 0.8, size) });
      const knee = fork.clone().lerp(at, 0.55).add(v(0, -0.14, 0));
      limb(s, [fork.clone().add(v(0, -0.2 * r(), 0)), knee, at], [0.095, 0.065, 0.03], near ? 6 : 4, bark);
    }
    blobs.push({ at: v(lean.x + (r() - 0.5) * 0.8, 3.55, lean.z + (r() - 0.5) * 0.8), r: v(0.6, 0.48, 0.6) });
    foliage(
      s,
      blobs,
      dress({
        leaves: near ? 4200 : 1700,
        size: near ? 0.165 : 0.25,
        slim: 1.5,
        core: near ? 0.9 : 0.94,
        detail: near ? 2 : 1,
        round: near,
        dark: linear(0x4a7a3a),
        mid: linear(0x7fb04a),
        light: linear(0xc2d968),
        sway,
      }),
      r,
    );
  }, seed, 2.3, 2.1);
}

export function birch(seed: number): Species {
  const sway = bend(4.6, 0.13);
  const white = linear(0xf0ebdd);
  const mark = linear(0x3a3733);
  return species((s, near, r, dress) => {
    const bark: Bark = {
      colour: (t, a) => (Math.sin(t * 61 + a * 9) * Math.sin(a * 6.28 * 2 + t * 23) > 0.62 || t < 0.035 ? mark : white),
      sway,
    };
    const lean = v((r() - 0.5) * 0.7, 0, (r() - 0.5) * 0.7);
    const at = (y: number) => {
      const k = Math.max(0, y / 4.4) ** 1.6;
      return v(lean.x * k, y, lean.z * k);
    };
    const steps = near ? 42 : 7;
    const points = Array.from({ length: steps + 1 }, (_, i) => at((i / steps) * 4.2 - (i ? 0 : 0.06)));
    limb(s, points, points.map((_, i) => 0.115 * (1 - 0.86 * (i / steps)) + (i ? 0 : 0.03)), near ? 8 : 5, bark);
    const blobs: Blob[] = [{ at: at(4.25), r: v(0.36, 0.52, 0.36) }];
    const twig: Bark = { colour: () => dim(mark, 1.6), sway };
    for (let i = 0; i < 6; i++) {
      const y = 2.1 + i * 0.4;
      const w = i * 2.4 + r();
      const out = (0.62 - i * 0.06) * (0.8 + 0.4 * r());
      const c = at(y).add(v(Math.cos(w) * out, 0, Math.sin(w) * out));
      const size = 0.44 - i * 0.02 + r() * 0.1;
      blobs.push({ at: c, r: v(size, size * 0.95, size) });
      limb(s, [at(y - 0.55), at(y - 0.3).lerp(c, 0.5), c], [0.035, 0.024, 0.01], 4, twig);
    }
    foliage(
      s,
      blobs,
      dress({
        leaves: near ? 2100 : 760,
        size: near ? 0.145 : 0.25,
        slim: 1.35,
        core: near ? 0.72 : 0.84,
        detail: 1,
        round: near,
        dark: linear(0x6f9640),
        mid: linear(0xa3c354),
        light: linear(0xd3d968),
        sway,
        flutter: 1.5,
      }),
      r,
    );
  }, seed, 2.6, 2.5);
}

export function cherry(seed: number): Species {
  const sway = bend(3, 0.07);
  return species((s, near, r, dress) => {
    const dark = linear(0x7a5650);
    const pale = linear(0xae8f80);
    const bark: Bark = { colour: (t, a) => blend(dark, pale, 0.5 + 0.5 * Math.sin(t * 40 + a * 3)), sway };
    const lean = v((r() - 0.5) * 0.7, 0, (r() - 0.5) * 0.7);
    const fork = v(lean.x * 0.6, 0.95, lean.z * 0.6);
    limb(
      s,
      [v(0, -0.06, 0), v(0, 0.08, 0), v(lean.x * 0.1, 0.4, lean.z * 0.1), fork],
      [0.24, 0.16, 0.12, 0.1],
      near ? 9 : 5,
      bark,
    );
    const blobs: Blob[] = [{ at: v(lean.x * 0.9, 2.35, lean.z * 0.9), r: v(0.72, 0.56, 0.72) }];
    limb(s, [fork, v(lean.x * 0.8, 1.6, lean.z * 0.8), blobs[0].at], [0.08, 0.055, 0.02], 5, bark);
    const n = 6;
    const spin = r() * 6;
    for (let i = 0; i < n; i++) {
      const w = spin + (i / n) * Math.PI * 2 + (r() - 0.5) * 0.4;
      const out = 0.85 + r() * 0.5;
      const at = v(fork.x + Math.cos(w) * out, 1.72 + r() * 0.42, fork.z + Math.sin(w) * out);
      const size = 0.44 + r() * 0.2;
      blobs.push({ at, r: v(size * 1.15, size * 0.72, size * 1.15) });
      const knee = fork.clone().lerp(at, 0.5).add(v(0, 0.1, 0));
      limb(s, [fork, knee, at], [0.075, 0.045, 0.018], near ? 6 : 4, bark);
    }
    foliage(
      s,
      blobs,
      dress({
        leaves: near ? 6000 : 2200,
        size: near ? 0.088 : 0.155,
        slim: 1.12,
        core: near ? 0.84 : 0.9,
        detail: near ? 2 : 1,
        round: near,
        dark: linear(0xdc88a2),
        mid: linear(0xf6b0c4),
        light: linear(0xffd9e0),
        accent: linear(0xffe0e4),
        accents: 0.12,
        sway,
        flutter: 1.2,
      }),
      r,
    );
  }, seed, 1.9, 1.6);
}

export function shrub(seed: number, blossom?: RGB): Species {
  const sway = bend(0.8, 0.03);
  return species((s, near, r, dress) => {
    const blobs: Blob[] = [{ at: v(0, 0.3, 0), r: v(0.4, 0.36, 0.4) }];
    for (let i = 0; i < 4; i++) {
      const w = i * 1.7 + r();
      const size = 0.22 + r() * 0.12;
      blobs.push({ at: v(Math.cos(w) * 0.36, size * 0.75, Math.sin(w) * 0.36), r: v(size, size, size) });
    }
    foliage(
      s,
      blobs,
      dress({
        leaves: near ? 760 : 260,
        size: near ? 0.105 : 0.18,
        slim: 1.6,
        core: 0.9,
        detail: 1,
        round: near,
        dark: linear(0x43703c),
        mid: linear(0x6a9c4a),
        light: linear(0xa5c864),
        accent: blossom,
        accents: blossom ? 0.24 : 0,
        sway,
        flutter: 0.6,
      }),
      r,
    );
  }, seed, 0.75, 0.3);
}

export function stone(seed: number): BufferGeometry {
  const r = rng(seed);
  const s = new Sprout();
  const squash = v(0.8 + r() * 0.5, 0.5 + r() * 0.3, 0.8 + r() * 0.5);
  const salt = r() * 50;
  const cuts = Array.from({ length: 9 }, () => {
    const n = v(r() - 0.5, r() * 0.8 - 0.2, r() - 0.5).normalize();
    return [n, 0.62 + r() * 0.25] as const;
  });
  const ico = new IcosahedronGeometry(1, 2).attributes.position;
  const grey = linear(0xb4ada0);
  const moss = linear(0x7f9a55);
  const p = [v(0, 0, 0), v(0, 0, 0), v(0, 0, 0)];
  const n = v(0, 0, 0);
  for (let i = 0; i < ico.count; i += 3) {
    for (let k = 0; k < 3; k++) {
      p[k].fromBufferAttribute(ico, i + k).normalize();
      for (const [cut, at] of cuts) {
        const over = p[k].dot(cut) - at;
        if (over > 0) p[k].addScaledVector(cut, -over * 0.92);
      }
      p[k].multiply(squash);
      p[k].y += 0.22;
    }
    n.subVectors(p[1], p[0]).cross(v(0, 0, 0).subVectors(p[2], p[0])).normalize();
    const mossy = n.y > 0.75 && Math.sin(p[0].x * 5 + salt) > 0.1 ? 0.55 : 0;
    const c = dim(blend(grey, moss, mossy), 0.75 + 0.35 * Math.min(1, Math.max(0, p[0].y)));
    s.face(...p.map((q) => s.vertex(q, n, c, 0, 0, 0.6)));
  }
  return s.build();
}

export function mushrooms(seed: number, cap: RGB, near: boolean): BufferGeometry {
  const r = rng(seed);
  const s = new Sprout();
  const cream = linear(0xf6ead2);
  const spots = linear(0xfff8ea);
  const sides = near ? 12 : 5;
  for (let i = 0; i < 4; i++) {
    const w = i * 2.1 + r();
    const size = i === 0 ? 1 : 0.45 + r() * 0.35;
    const x = i ? Math.cos(w) * (0.075 + r() * 0.05) : 0;
    const z = i ? Math.sin(w) * (0.075 + r() * 0.05) : 0;
    const h = 0.13 * size;
    limb(s, [v(x, -0.02, z), v(x, h * 0.5, z), v(x, h, z)], [0.026 * size, 0.018 * size, 0.018 * size], near ? 7 : 4, {
      colour: (t) => dim(cream, 0.7 + 0.3 * t),
      sway: () => 0,
    });
    const profile: Array<[number, number, number]> = [
      [0.02, h - 0.008 * size, -1],
      [0.082 * size, h - 0.004 * size, -0.6],
      [0.086 * size, h + 0.012 * size, 0.1],
      [0.066 * size, h + 0.046 * size, 0.7],
      [0.03 * size, h + 0.066 * size, 0.95],
      [0.001, h + 0.071 * size, 1],
    ];
    let last: number[] = [];
    if (!near) profile.splice(3, 1);
    profile.forEach(([rad, y, ny], j) => {
      const ring: number[] = [];
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const out = Math.sqrt(Math.max(0, 1 - ny * ny));
        const c = j < 2 ? dim(cream, 0.72) : near && j > 2 && (k * 5 + j * 3) % 4 === 0 ? spots : cap;
        ring.push(s.vertex(v(x + Math.cos(a) * rad, y, z + Math.sin(a) * rad), v(Math.cos(a) * out, ny, Math.sin(a) * out), c, 0));
      }
      for (let k = 0; j > 0 && k < sides; k++) s.face(last[k], last[(k + 1) % sides], ring[(k + 1) % sides], ring[k]);
      last = ring;
    });
  }
  return s.build();
}

export interface Flower {
  near: BufferGeometry;
  far: BufferGeometry;
}

interface Bloom {
  height: number;
  petals: number;
  reach: number;
  width: number;
  cup: number;
  petal: RGB;
  base: RGB;
  eye: RGB;
  eyeSize: number;
  leaves: number;
}

const STEM = linear(0x6b9440);

function stem(s: Sprout, top: Vector3, near: boolean, leaves: number, r: Rand): void {
  const w = near ? 0.0055 : 0.009;
  const n = v(0, 1, 0);
  const rows = near ? 3 : 1;
  for (const [dx, dz] of near ? [[1, 0], [0, 1]] : [[0.7, 0.7]]) {
    let last: number[] = [];
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      const c = dim(STEM, 0.6 + 0.4 * t);
      const mid = v(top.x * t * t, top.y * t, top.z * t * t);
      const row = [-1, 1].map((k) => s.vertex(mid.clone().add(v(dx * w * k, 0, dz * w * k)), n, c, 0.35 * top.y * t * t));
      if (i) s.face(last[0], last[1], row[1], row[0]);
      last = row;
    }
  }
  for (let i = 0; near && i < leaves; i++) {
    const a = r() * 6.28;
    const y = top.y * (0.12 + 0.4 * r());
    const len = 0.07 + 0.05 * r();
    const d = v(Math.cos(a), 0, Math.sin(a));
    const q = v(-d.z, 0, d.x);
    const at = (l: number, k: number, lift: number) =>
      s.vertex(v(0, y + lift, 0).addScaledVector(d, l * len).addScaledVector(q, k * 0.012), n, dim(STEM, 0.75 + 0.4 * l), 0.35 * y);
    s.face(at(0, 0, 0), at(0.5, 1, len * 0.45), at(1, 0, len * 0.5), at(0.5, -1, len * 0.45));
  }
}

function blooming(b: Bloom, seed: number): Flower {
  const make = (near: boolean) => {
    const r = rng(seed);
    const s = new Sprout();
    const top = v(0.03, b.height, 0.02);
    stem(s, top, near, b.leaves, r);
    const sway = 0.35 * b.height;
    const nod = v(0.28, 1, 0.12).normalize();
    const side = v(1, 0, 0).cross(nod).normalize();
    const fore = v(0, 0, 0).crossVectors(nod, side);
    const at = (a: number, d: number, up: number) =>
      top.clone().addScaledVector(side, Math.cos(a) * d).addScaledVector(fore, Math.sin(a) * d).addScaledVector(nod, up);
    const facing = (a: number, out: number) =>
      nod.clone().addScaledVector(side, Math.cos(a) * out).addScaledVector(fore, Math.sin(a) * out).normalize();
    const petals = near ? b.petals : Math.min(b.petals, 5);
    const width = near ? b.width : (b.width * b.petals) / petals * 0.92;
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2;
      const reach = b.reach * (near ? 0.9 + 0.2 * r() : 1);
      const lift = b.cup * (near ? 0.8 + 0.4 * r() : 1);
      const c = dim(b.petal, 0.88 + 0.24 * r());
      const hub = s.vertex(at(a, b.eyeSize * 0.5, 0), facing(a, 0.1), b.base, sway, 0.3, 1);
      const l = s.vertex(at(a - width / b.reach, reach * 0.72, lift * 0.75), facing(a, 0.35), c, sway, 0.3, 1);
      const m = s.vertex(at(a + width / b.reach, reach * 0.72, lift * 0.75), facing(a, 0.35), c, sway, 0.3, 1);
      if (near) {
        const tl = s.vertex(at(a - (width / b.reach) * 0.45, reach, lift), facing(a, 0.45), dim(c, 1.08), sway, 0.4, 1);
        const tr = s.vertex(at(a + (width / b.reach) * 0.45, reach, lift), facing(a, 0.45), dim(c, 1.08), sway, 0.4, 1);
        s.face(hub, l, tl, tr, m);
      } else {
        const t = s.vertex(at(a, reach, lift), facing(a, 0.45), c, sway, 0.4, 1);
        s.face(hub, l, t, m);
      }
    }
    const ring = near ? 6 : 3;
    const dome = s.vertex(at(0, 0, b.eyeSize * 0.8 + Math.max(0, b.cup * 0.2)), nod, dim(b.eye, 1.15), sway);
    const edge = Array.from({ length: ring }, (_, i) =>
      s.vertex(at((i / ring) * 6.2832, b.eyeSize, 0.004), facing((i / ring) * 6.2832, 0.8), dim(b.eye, 0.75), sway),
    );
    edge.forEach((e, i) => s.face(dome, e, edge[(i + 1) % ring]));
    return s.build();
  };
  return { near: make(true), far: make(false) };
}

export const daisy = (): Flower =>
  blooming({ height: 0.21, petals: 11, reach: 0.058, width: 0.014, cup: -0.004, petal: linear(0xfffcf2), base: linear(0xf3e9c4), eye: linear(0xf2b632), eyeSize: 0.019, leaves: 2 }, 11);

export const poppy = (): Flower =>
  blooming({ height: 0.28, petals: 5, reach: 0.07, width: 0.045, cup: 0.034, petal: linear(0xee4a2c), base: linear(0x6a1a18), eye: linear(0x2b2422), eyeSize: 0.016, leaves: 2 }, 12);

export const cornflower = (): Flower =>
  blooming({ height: 0.27, petals: 9, reach: 0.054, width: 0.017, cup: 0.02, petal: linear(0x5f7fee), base: linear(0x4a4fc0), eye: linear(0x5b3aa6), eyeSize: 0.017, leaves: 3 }, 13);

export const buttercup = (): Flower =>
  blooming({ height: 0.19, petals: 5, reach: 0.038, width: 0.024, cup: 0.02, petal: linear(0xffd23a), base: linear(0xeaa81e), eye: linear(0xd98a14), eyeSize: 0.011, leaves: 3 }, 14);

export function lavender(): Flower {
  const make = (near: boolean) => {
    const r = rng(15);
    const s = new Sprout();
    const low = linear(0x6f55b8);
    const high = linear(0xb39af0);
    const spikes = near ? 5 : 3;
    for (let k = 0; k < spikes; k++) {
      const w = k * 2.4;
      const lean = k ? 0.055 + 0.03 * r() : 0;
      const top = v(Math.cos(w) * lean, 0.2 + 0.07 * r(), Math.sin(w) * lean);
      stem(s, top, false, 0, r);
      const whorls = near ? 5 : 1;
      const step = near ? 0.023 : 0.12;
      for (let i = 0; i < whorls; i++) {
        const t = near ? i / (whorls - 1) : 0.6;
        const y = top.y + i * 0.023 - 0.02;
        const x = top.x * (1 + i * 0.09);
        const z = top.z * (1 + i * 0.09);
        const rad = near ? 0.02 * (1 - 0.55 * t) : 0.021;
        const c = blend(low, high, t);
        const sway = 0.35 * y;
        const tip = s.vertex(v(x, y + step, z), v(0, 1, 0), dim(c, 1.15), sway, 0.2, 1);
        const root = s.vertex(v(x, y - 0.004, z), v(0, 0.2, 0), dim(c, 0.6), sway, 0.2, 1);
        const n = near ? 5 : 3;
        const ring = Array.from({ length: n }, (_, j) => {
          const a = (j / n) * 6.2832 + i;
          return s.vertex(v(x + Math.cos(a) * rad, y + step * 0.35, z + Math.sin(a) * rad), v(Math.cos(a) * 0.7, 0.7, Math.sin(a) * 0.7), c, sway, 0.2, 1);
        });
        ring.forEach((e, j) => {
          s.face(tip, e, ring[(j + 1) % n]);
          s.face(root, ring[(j + 1) % n], e);
        });
      }
    }
    return s.build();
  };
  return { near: make(true), far: make(false) };
}

export function tuft(): BufferGeometry {
  const r = rng(16);
  const s = new Sprout();
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const h = 0.05 + 0.045 * r();
    const d = v(Math.cos(a), 0, Math.sin(a));
    const q = v(-d.z, 0, d.x).multiplyScalar(0.006);
    const foot = d.clone().multiplyScalar(0.012 * r());
    const c = dim(linear(0x9dbb52), 0.8 + 0.4 * r());
    const n = v(d.x * 0.3, 1, d.z * 0.3).normalize();
    const mid = foot.clone().addScaledVector(d, h * 0.25).add(v(0, h * 0.65, 0));
    const tip = foot.clone().addScaledVector(d, h * 0.75).add(v(0, h, 0));
    const o = [foot.clone().sub(q), foot.clone().add(q), mid.clone().addScaledVector(q, 0.8), mid.clone().addScaledVector(q, -0.8)];
    const k = o.map((p, j) => s.vertex(p, n, dim(c, j < 2 ? 0.55 : 0.9), 0.3 * p.y));
    const t = s.vertex(tip, n, dim(c, 1.15), 0.3 * h);
    s.face(...k);
    s.face(k[3], k[2], t);
  }
  return s.build();
}
