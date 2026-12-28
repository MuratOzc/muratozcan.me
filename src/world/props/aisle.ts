import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, PlaneGeometry, SphereGeometry, Vector2 } from 'three';
import { isTouch } from '../../device';
import { STATION_SPACING } from '../../content/stations';
import { HyperObject, type GyroVector, type HyperWorld } from '../../engine';
import { groundPoint, rng, settle } from '../flora/s3';
import { RoundedBoxGeometry, merge } from '../geometry';
import { placeAlongPath } from '../placement';
import { makeArrowTexture } from '../text';

/**
 * The aisle: a flagstone path the whole way round, with chevrons let into every fourth row.
 */

/**
 * Rows in the ring. COUNTED, not stepped, and the count MUST BE ODD.
 *
 * The antipode has no chart coordinate at all: the Poincare radius is
 * tan(d/2), infinite at d = PI. An even count puts a row's centre exactly
 * there, and the rows' centres are what the objects are anchored to. An odd
 * count straddles it, and the ring closes with neither a gap nor a seam.
 *
 * 57 keeps the 1.1 units between centres the path was authored at.
 */
const ROWS = 57;
// Once around, in units. Not toUnits: this runs before main.ts has set the world's scale.
const LAP = 20 * Math.PI;
const STEP = LAP / ROWS;

// Rows per object. A run has to stay well inside a quarter turn of its
// anchor, which is what settle needs.
const RUN = 5;

const HALF_WIDTH = 0.86;
const JOINT = 0.052;
const TOP = 0.052;
const STONES = [0xd9ceb4, 0xcfc6b2, 0xe2d7bd, 0xc9bda3, 0xd6c8ab, 0xcac7ba];

const LAMP_OUT = 1.16;

export const LANTERNS: Array<[number, number]> = Array.from({ length: 13 }, (_, i) => 2.05 + i * STATION_SPACING).flatMap(
  (at): Array<[number, number]> => [[at, -LAMP_OUT], [at, LAMP_OUT]],
);

export const JOINTS: Array<[number, number]> = [];

function clip(outline: Vector2[], at: Vector2, n: Vector2): Vector2[] {
  const out: Vector2[] = [];
  const side = (p: Vector2) => (p.x - at.x) * n.x + (p.y - at.y) * n.y;
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length];
    const a = side(p);
    const b = side(q);
    if (a <= 0) out.push(p);
    if (a < 0 !== b < 0 && a !== b) out.push(p.clone().lerp(q, a / (a - b)));
  });
  return out;
}

function softened(outline: Vector2[], share: number): Vector2[] {
  return outline.flatMap((p, i) => {
    const q = outline[(i + 1) % outline.length];
    return [p.clone().lerp(q, share), p.clone().lerp(q, 1 - share)];
  });
}

function flagstone(outline: Vector2[], middle: Vector2, r: () => number): BufferGeometry {
  const n = outline.length;
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  const tilt = new Vector2((r() - 0.5) * 0.018, (r() - 0.5) * 0.018);
  const rise = (r() - 0.5) * 0.008;
  const rings: Array<[number, number, number]> = [
    [0, -0.05, 0],
    [0, TOP - 0.02, 0.25],
    [0.007, TOP - 0.007, 0.75],
    [0.024, TOP, 0.98],
    [0.085, TOP + 0.001, 1],
  ];
  const shades = [0.5, 0.62, 0.8, 0.93, 1];
  const mossAt = r() * 6.283;
  const mossy = 0.25 + r() * 0.75;
  const outward = outline.map((_, i) => {
    const a = outline[(i + n - 1) % n];
    const b = outline[(i + 1) % n];
    const d = new Vector2(b.y - a.y, a.x - b.x).normalize();
    const p = outline[i];
    return d.dot(new Vector2(p.x - middle.x, p.y - middle.y)) < 0 ? d.negate() : d;
  });
  const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    position.push(x, y + (y > 0 ? rise + x * tilt.x + z * tilt.y : 0), -z);
    normal.push(nx, ny, -nz);
  };
  const color: number[] = [];
  for (const [k, [inset, y, up]] of rings.entries()) {
    outline.forEach((p, i) => {
      const patch = Math.max(0, Math.sin((i / n) * 6.283 * 2 + mossAt) * 0.7 + 0.3 * Math.sin(i * 2.7 + mossAt));
      const green = k === rings.length - 1 ? 0 : Math.min(1, (k < 2 ? 0.55 : 0) + patch * mossy);
      color.push(...[0.62, 0.92, 0.4].map((c) => shades[k] * (1 + (c - 1) * green)));
      const o = outward[i];
      const flat = Math.sqrt(1 - up * up);
      push(p.x - middle.x - o.x * inset, y, p.y - middle.y - o.y * inset, o.x * flat, up, o.y * flat);
    });
  }
  push(0, TOP + 0.002, 0, 0, 1, 0);
  color.push(1.02, 1.01, 1);
  let area = 0;
  outline.forEach((p, i) => (area += p.x * outline[(i + 1) % n].y - p.y * outline[(i + 1) % n].x));
  const tri = (a: number, b: number, c: number) => (area > 0 ? index.push(a, b, c) : index.push(a, c, b));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    for (let k = 0; k < rings.length - 1; k++) {
      tri(k * n + i, k * n + j, (k + 1) * n + j);
      tri(k * n + i, (k + 1) * n + j, (k + 1) * n + i);
    }
    tri((rings.length - 1) * n + i, (rings.length - 1) * n + j, rings.length * n);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  g.setIndex(index);
  return g;
}

interface Laid {
  middle: Vector2;
  outline: Vector2[];
}

const HEAD_START = 0.22;

function paving(chevrons: number[], r: () => number): Laid[] {
  const seeds: Array<{ at: Vector2; push: number }> = [];
  const seed = (x: number, y: number, push = 0) => seeds.push({ at: new Vector2(x, y), push });
  chevrons.forEach((at, i) => {
    seed((r() - 0.5) * 0.05, at, HEAD_START);
    for (const side of [-1, 1]) {
      const shift = (r() - 0.5) * 0.24;
      seed(side * 0.77, at + shift + 0.25);
      seed(side * 0.75, at + shift - 0.27);
    }
    const from = at + 0.52;
    const to = (chevrons[i + 1] ?? chevrons[0] + LAP) - 0.52;
    const courses = Math.max(1, Math.round((to - from) / 0.6));
    const deep = (to - from) / courses;
    for (let c = 0; c < courses; c++) {
      const across = c % 2 ? 2 : 3;
      for (let k = 0; k < across; k++) {
        const x = ((k + 0.5) / across) * 2 - 1;
        seed((x + (r() - 0.5) * 0.36) * HALF_WIDTH, from + (c + 0.5 + (r() - 0.5) * 0.55) * deep);
      }
    }
  });
  const at = new Vector2();
  const n = new Vector2();
  const other = new Vector2();
  return seeds.flatMap(({ at: mine, push }) => {
    const left = HALF_WIDTH * (0.9 + r() * 0.17);
    const right = HALF_WIDTH * (0.9 + r() * 0.17);
    const skew = (r() - 0.5) * 0.12;
    let cell = [
      new Vector2(-left - skew, mine.y - 1.4),
      new Vector2(right - skew, mine.y - 1.4),
      new Vector2(right + skew, mine.y + 1.4),
      new Vector2(-left + skew, mine.y + 1.4),
    ];
    for (const s of seeds) {
      other.copy(s.at);
      if (other.y - mine.y > LAP / 2) other.y -= LAP;
      else if (mine.y - other.y > LAP / 2) other.y += LAP;
      const d = other.distanceTo(mine);
      if (d === 0 || d > 2.2) continue;
      n.subVectors(other, mine).divideScalar(d);
      at.copy(mine).addScaledVector(n, d / 2 + (push - s.push) / (2 * d) - JOINT / 2);
      cell = clip(cell, at, n);
    }
    if (cell.length < 3) return [];
    const middle = cell.reduce((s, p) => s.add(p), new Vector2()).divideScalar(cell.length);
    cell.forEach((p, i) => {
      const q = cell[(i + 1) % cell.length];
      for (const t of [0.2, 0.5, 0.8]) {
        const edge = p.clone().lerp(q, t);
        n.subVectors(edge, middle).normalize();
        edge.addScaledVector(n, JOINT * 0.55);
        JOINTS.push([edge.y, edge.x]);
      }
    });
    return [{ middle, outline: isTouch ? softened(cell, 0.2) : softened(softened(cell, 0.16), 0.25) }];
  });
}

function lantern(): Array<[BufferGeometry, 'stone' | 'iron' | 'brass' | 'glass']> {
  const quarter = Math.PI / 4;
  const pillar = (top: number, bottom: number, h: number, y: number) =>
    new CylinderGeometry(top * Math.SQRT2, bottom * Math.SQRT2, h, 4, 1).rotateY(quarter).translate(0, y + h / 2, 0).toNonIndexed();
  const flat = (g: BufferGeometry) => {
    g.computeVertexNormals();
    return g;
  };
  const corners = [-1, 1].flatMap((x) => [-1, 1].map((z) => new BoxGeometry(0.012, 0.15, 0.012).translate(x * 0.054, 0.505, z * 0.054)));
  return [
    [new RoundedBoxGeometry(0.17, 0.09, 0.17, 1, 0.018).translate(0, 0.035, 0), 'stone'],
    [flat(pillar(0.024, 0.036, 0.33, 0.07)), 'iron'],
    [flat(pillar(0.07, 0.03, 0.035, 0.395)), 'iron'],
    [merge(corners), 'iron'],
    [flat(pillar(0.046, 0.046, 0.146, 0.432)), 'glass'],
    [flat(pillar(0.022, 0.092, 0.06, 0.578)), 'iron'],
    [new SphereGeometry(0.017, 8, 5).translate(0, 0.652, 0), 'brass'],
    [new CylinderGeometry(0.031, 0.031, 0.012, 8).translate(0, 0.392, 0), 'brass'],
  ];
}

export function buildAisle(world: HyperWorld): HyperObject[] {
  JOINTS.length = 0;
  const r = rng(0xa151e);
  const arrow = makeArrowTexture('#a08a5e');
  const chevrons: number[] = [];

  for (let row = 2; row < ROWS; row += 4) chevrons.push(row * STEP);
  const stones = paving(chevrons, r);

  const runs: Array<{ object: HyperObject; anchor: GyroVector }> = [];
  for (let first = 0; first < ROWS; first += RUN) {
    const last = Math.min(first + RUN, ROWS) - 1;
    // On a row's own centre, never between two: with ROWS odd no row is at the antipode.
    const anchor = placeAlongPath((Math.floor((first + last) / 2) * 2 * Math.PI) / ROWS, 0);
    // tanK height off: settle hands back geometry that assumes it.
    const object = new HyperObject(anchor, false);
    object.name = 'aisle';
    runs.push({ object, anchor });
  }
  const runAt = (along: number) => runs[Math.floor(((Math.round(along / STEP) + ROWS) % ROWS) / RUN)];

  for (const { middle, outline } of stones) {
    const { object, anchor } = runAt(middle.y);
    const g = settle(flagstone(outline, middle, r), groundPoint(middle.y, middle.x), 0, anchor);
    object.addGeometry(world.shared, g, {
      color: STONES[Math.floor(r() * STONES.length)],
      ambient: 0.56,
      mottleScale: 90,
      mottleAmount: 0.26,
      castShadow: !isTouch,
    });
  }

  for (const at of chevrons) {
    const { object, anchor } = runAt(at);
    const g = new PlaneGeometry(0.56, 0.56, 3, 3).rotateX(-Math.PI / 2).translate(0, TOP + 0.014, 0);
    object.addGeometry(world.shared, settle(g, groundPoint(at, 0), 0, anchor), {
      map: arrow,
      color: 0xffffff,
      ambient: 0.62,
      alphaBlend: true,
      castShadow: false,
    });
  }

  for (const [along, lateral] of LANTERNS) {
    const { object, anchor } = runAt(along);
    for (const [g, kind] of lantern()) {
      settle(g, groundPoint(along, lateral), 0, anchor);
      if (kind === 'glass') {
        object.addGeometry(world.shared, g, { color: 0xffe9c4, ambient: 1, emissive: 0.85, emissiveNight: 4, castShadow: false });
      } else if (kind === 'stone') object.addGeometry(world.shared, g, { color: 0xb9b09c, ambient: 0.55 });
      else if (kind === 'brass') object.addGeometry(world.shared, g, { color: 0xe0b364, ambient: 0.5, gloss: 0.6, metal: 0.7 });
      else object.addGeometry(world.shared, g, { color: 0x9ba58c, ambient: 0.6, gloss: 0.3 });
    }
  }

  for (const { object } of runs) world.add(object);
  return runs.map(({ object }) => object);
}
