import { Matrix4, Vector3 } from 'three';
import type { GyroVector, HyperWorld } from '../engine';
import { isTouch } from '../device';
import { currentLevel, onQualityChange } from '../quality';
import { buildBulbs } from './flora/bulbs';
import { Field } from './flora/field';
import { Grass } from './flora/grass';
import { buildLife } from './flora/life';
import { Viewer, floraUniforms } from './flora/material';
import * as plants from './flora/plants';
import { alongLateral, groundDistance, groundFrame, groundPoint, gyroMatrix, rng } from './flora/s3';
import { Instances, Swarm, compileAll, growNext, packColour } from './flora/swarm';
import { LANDINGS } from './layout';
import { triangleCenter } from './props/triangle';
import { JOINTS } from './props/aisle';

export interface Flora {
  tickers: Array<(worldGV: GyroVector, dt: number) => void>;
}

type Tree = 'oak' | 'birch' | 'cherry';

/** Along the path, lateral, size. Every one is placed by hand to frame a station and hide none. */
export const TREES: Record<Tree, Array<[number, number, number]>> = {
  oak: [
    [2, -7.8, 1.12], [1.2, 8, 1.05], [12.6, -9.6, 1.2], [8.2, 10, 1.15], [22.4, -8.8, 1.2], [18.3, 9, 1.1],
    [27.4, 8.8, 1.15], [32.6, -8.6, 1.15], [37, 9.2, 1.2], [41.6, -9, 1.2], [46.2, 8.4, 1.15], [51.2, -8.4, 1.2],
    [57.6, -8.4, 1.1], [58.8, 9.2, 1.1], [29.2, -10.4, 0.95], [48.6, -10.6, 0.95],
  ],
  birch: [
    [3.1, 7.2, 1], [4.2, 8, 0.86], [2.3, 7, 1.1], [14.4, -6.2, 0.95], [15, -7.3, 1.1], [15.8, -6.6, 0.8],
    [24.2, -6.4, 0.9], [24.8, -7.5, 1.1], [31.2, -9.3, 1], [33.5, -6.1, 0.85], [34, -8.6, 1.05], [28.8, 7, 1],
    [26.2, 7.2, 0.9], [40.2, -7.2, 1], [43, -7.4, 0.9], [44.8, 7, 1], [47.6, 7.1, 0.85], [52.6, -8.6, 1.05],
    [49.6, -8.8, 0.9], [60.2, 7.3, 1], [61, 8.3, 0.85], [59.4, -6.6, 0.95],
  ],
  cherry: [
    [4.6, -5.2, 1.05], [4.8, 5.4, 1.1], [23, -5.8, 1.05], [27.7, 6.6, 1.1], [32.2, -6.1, 1], [36.9, 6.3, 1.1],
    [41.4, -5.8, 1.05], [46.3, 6.2, 1], [50.6, -5.9, 1.1], [55.6, 5.8, 1.05], [60.6, -5.6, 1.1], [9.3, 8, 0.95],
  ],
};

type Bed = 'poppy' | 'daisy' | 'lavender' | 'cornflower' | 'buttercup';
const BEDS: Bed[] = ['poppy', 'daisy', 'lavender', 'cornflower', 'buttercup'];

interface Drift {
  at: Vector3;
  bed: Bed;
  long: number;
  wide: number;
  turn: number;
  count: number;
}

const BLOOMS = { poppy: plants.poppy, daisy: plants.daisy, lavender: plants.lavender, cornflower: plants.cornflower, buttercup: plants.buttercup };

export function buildFlora(world: HyperWorld): Flora {
  buildBulbs(world, new Vector3(1, 0, 0), 2.5, triangleCenter().yaw);
  buildBulbs(world, new Vector3(-1, 0, 0), 2.75, 0);
  world.compile();
  const field = new Field(world);
  const viewer = new Viewer();
  const matrix = new Matrix4();
  const share = isTouch ? 0.5 : 1;
  const r = rng(0xf10a);
  const grass = new Grass(world);
  const swarms: Swarm[] = [];

  const right = new Vector3();
  const back = new Vector3();
  const beside = (g: Vector3, x: number, z: number) => {
    groundFrame(g, right, back);
    return g.clone().addScaledVector(right, x * 0.1).addScaledVector(back, z * 0.1).normalize();
  };

  const landings = Object.values(LANDINGS).map(({ at, look }) => [groundPoint(...at), groundPoint(...look)]);
  const inTheWay = (g: Vector3) =>
    landings.some(([from, to]) => [0, 0.25, 0.5, 0.75, 1].some((t) => groundDistance(from.clone().lerp(to, t).normalize(), g) < 1.5));

  const trunks: Array<[Vector3, number]> = [];
  const cherries: Array<[Vector3, number]> = [];
  const make: Record<Tree, (seed: number) => plants.Species> = { oak: plants.oak, birch: plants.birch, cherry: plants.cherry };
  for (const kind of ['oak', 'birch', 'cherry'] as const) {
    const shapes = [make[kind](31), make[kind](58)];
    const stands = shapes.map(() => new Instances());
    TREES[kind].forEach(([along, lateral, size], i) => {
      const g = groundPoint(along, lateral);
      const warm = 0.9 + 0.2 * r();
      stands[i % 2].add(g, r() * 6.283, size, r(), packColour(warm, 0.95 + 0.1 * r(), 0.9 + 0.15 * r()));
      trunks.push([g, 0.45]);
      if (kind === 'cherry') cherries.push([g, size]);
    });
    shapes.forEach(({ near, far, sparse, radius, middle }, i) => {
      const lods = [{ geometry: near, upTo: 8 }, { geometry: far, upTo: 26 }, { geometry: sparse, upTo: Infinity }];
      swarms.push(new Swarm(world, stands[i], lods, { casts: true, receiveShadow: false, radius, middle, ambient: 0.54, order: 0.8 }));
    });
  }
  const free = (g: Vector3, off: number) =>
    !field.occupied(g) && Math.abs(alongLateral(g)[1]) > off && trunks.every(([t, d]) => groundDistance(t, g) > d);

  const shrubs = [plants.shrub(3), plants.shrub(4, plants.linear(0xf4f2dc)), plants.shrub(5, plants.linear(0xf27fa4))];
  const bushes = shrubs.map(() => new Instances());
  for (const [g] of [...trunks]) {
    for (let k = 0; k < 2; k++) {
      const a = r() * 6.283;
      const at = beside(g, Math.cos(a) * (0.9 + r() * 0.8), Math.sin(a) * (0.9 + r() * 0.8));
      if (!free(at, 3.4) || inTheWay(at) || field.openness(at) < 0.5) continue;
      bushes[Math.floor(r() * 3)].add(at, r() * 6.283, 0.65 + r() * 0.65, r(), packColour(1, 1, 1));
      trunks.push([at, 0.4]);
    }
  }
  shrubs.forEach(({ near, far, sparse, radius, middle }, i) => {
    const lods = [{ geometry: near, upTo: 5 }, { geometry: far, upTo: 14 }, { geometry: sparse, upTo: Infinity }];
    swarms.push(new Swarm(world, bushes[i], lods, { casts: true, receiveShadow: false, radius, middle, ambient: 0.54, order: 1 }));
  });

  const rocks = [1, 2, 3].map((seed) => plants.stone(seed));
  const boulders = rocks.map(() => new Instances());
  for (let i = 0; i < 74; i++) {
    const g = groundPoint(r() * 62.83, (r() < 0.5 ? -1 : 1) * (1.9 + r() * 10));
    if (field.openness(g) < 0.35) continue;
    let size = 0.09 + 0.2 * r() * r();
    for (let k = 0; k < 4; k++) {
      const at = k ? beside(g, (r() - 0.5) * 0.7, (r() - 0.5) * 0.7) : g;
      if (free(at, 1.5)) boulders[(i + k) % 3].add(at, r() * 6.283, size, r(), packColour(0.95 + r() * 0.1, 0.95 + r() * 0.08, 0.92 + r() * 0.1));
      size *= 0.35 + 0.35 * r();
    }
  }
  rocks.forEach((geometry, i) =>
    swarms.push(new Swarm(world, boulders[i], [{ geometry, upTo: Infinity }], { casts: !isTouch, radius: 1.4, middle: 0.3, ambient: 0.5 })),
  );
  [0xd8402c, 0xc98a4a].forEach((cap, i) => {
    const patch = new Instances();
    for (const [g, clear] of trunks) {
      for (let k = 0; clear === 0.45 && k < 3; k++) {
        const a = r() * 6.283;
        const at = beside(g, Math.cos(a) * (0.5 + r() * 0.6), Math.sin(a) * (0.5 + r() * 0.6));
        if (r() < 0.5 && free(at, 1.5)) patch.add(at, r() * 6.283, 0.6 + r() * 0.55, r());
      }
    }
    const [near, far] = [true, false].map((n) => plants.mushrooms(7 + i, plants.linear(cap), n));
    swarms.push(new Swarm(world, patch, [{ geometry: near, upTo: 4 }, { geometry: far, upTo: Infinity }], { radius: 0.25, middle: 0.1, ambient: 0.55 }));
  });

  const drifts: Drift[] = [];
  const spread = (at: Vector3, bed: Bed, long: number, wide: number, turn: number, density: number) =>
    drifts.push({ at, bed, long, wide, turn, count: Math.round(Math.PI * long * wide * density) });
  for (let i = 0; i < 40; i++) {
    const along = 0.8 + i * 1.57;
    for (const side of [-1, 1]) {
      if (r() < 0.22) continue;
      const bed = BEDS[(Math.floor(i / 3) * 2 + (side > 0 ? 2 : 0) + (r() < 0.25 ? 1 : 0)) % 5];
      spread(groundPoint(along + r() - 0.5, side * (1.75 + r() * 0.55)), bed, 0.8 + r() * 0.7, 0.3 + r() * 0.2, (r() - 0.5) * 0.4, 30);
    }
  }
  for (let i = 0; i < 64; i++) {
    const at = groundPoint(r() * 62.83, (r() < 0.5 ? -1 : 1) * (3.4 + 10 * Math.sqrt(r())));
    if (field.openness(at) < 0.4) continue;
    const bed = BEDS[Math.floor(r() * 5)];
    const long = 1 + r() * 1.5;
    for (let k = 0; k < 2; k++) {
      const next = k ? beside(at, (r() - 0.5) * 2.4, (r() - 0.5) * 2.4) : at;
      spread(next, k ? BEDS[(BEDS.indexOf(bed) + 1) % 5] : bed, long / (1 + k), (0.45 + r() * 0.5) / (1 + 0.4 * k), r() * 6.283, 26);
    }
  }
  const beds = Object.fromEntries(BEDS.map((b) => [b, new Instances()])) as Record<Bed, Instances>;
  const plant = (bed: Bed, g: Vector3, size: number) => {
    const tone = 0.9 + 0.2 * r();
    beds[bed].add(g, r() * 6.283, size * (0.75 + 0.5 * r()), r(), packColour(tone, tone * (0.88 + 0.24 * r()), tone * (0.88 + 0.24 * r())));
  };
  for (const d of drifts) {
    const c = Math.cos(d.turn);
    const s = Math.sin(d.turn);
    for (let i = 0; i < d.count; i++) {
      const a = r() * 6.283;
      const q = Math.sqrt(r()) * (0.75 + 0.45 * r());
      const x = Math.cos(a) * q * d.wide;
      const z = Math.sin(a) * q * d.long;
      const g = beside(d.at, x * c + z * s, z * c - x * s);
      if (free(g, 1.02)) plant(d.bed, g, 0.72 + 0.4 * field.openness(g));
    }
  }
  for (let i = 0; i < 2300; i++) {
    const g = groundPoint(r() * 62.83, (r() < 0.5 ? -1 : 1) * (1 + r() * 13));
    if (free(g, 1) && field.openness(g) > 0.05) plant(r() < 0.6 ? 'daisy' : 'buttercup', g, 0.7);
  }
  for (const [along, lateral] of JOINTS) {
    if (r() < 0.2) plant(r() < 0.65 ? 'daisy' : 'buttercup', groundPoint(along, lateral), 0.42);
  }
  for (const bed of BEDS) {
    const { near, far } = BLOOMS[bed]();
    const lods = [{ geometry: near, upTo: 4.5 }, { geometry: far, upTo: Infinity }];
    swarms.push(new Swarm(world, beds[bed], lods, { thins: true, radius: 0.3, middle: 0.15, ambient: 0.62, order: 1.4 }));
  }
  const tufts = new Instances();
  for (const [along, lateral] of JOINTS) {
    if (r() < (isTouch ? 0.25 : 0.6)) tufts.add(groundPoint(along, lateral), r() * 6.283, 0.75 + 0.5 * r(), r(), packColour(1, 1, 1));
  }
  swarms.push(new Swarm(world, tufts, [{ geometry: plants.tuft(), upTo: Infinity }], { thins: true, radius: 0.15, middle: 0.05, ambient: 0.6, order: 1.4 }));

  buildLife(
    world,
    { drifts: drifts.map((d) => d.at), cherries, share },
    packColour,
  );

  // Low, one above it, medium, high.
  const DENSITY = isTouch ? [0.1, 0.17, 0.34] : [0.24, 0.45, 0.8, 1];
  const DETAIL = isTouch ? [0.2, 0.26, 0.5] : [0.3, 0.5, 0.8, 1];
  let level = 0;
  onQualityChange(() => (level = Math.min(currentLevel().scene, DENSITY.length - 1)));
  let density = DENSITY[level];
  let detail = DETAIL[level];

  let frames = 0;
  const tick = (_worldGV: GyroVector, dt: number) => {
    // A change of quality comes in over a few seconds, or the whole meadow would jump mid-walk.
    const k = 1 - Math.exp(-dt / 1.2);
    density += (DENSITY[level] - density) * k;
    detail += (DETAIL[level] - detail) * k;
    floraUniforms.uDensity.value = density;
    floraUniforms.uShare.value = 0.12 + density;
    viewer.update(world, gyroMatrix(world.worldGV, matrix));
    grass.update(viewer, density);
    for (const swarm of swarms) swarm.update(viewer, detail);
    if (++frames % 12 === 0) growNext();
  };
  tick(world.worldGV, 0);
  compileAll(world);
  return { tickers: [tick] };
}
