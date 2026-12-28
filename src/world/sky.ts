import type { Atmosphere, HyperWorld } from '../engine';

export const CLEAR_DAY = 0xaebfd0;

export const DAY: Atmosphere = {
  sunDirection: [-0.72, 0.93, 0.3],
  sun: [2.5, 2.18, 1.6],
  skyLight: [0.72, 0.9, 1.16],
  groundLight: [0.72, 0.74, 0.52],
  horizon: [0.84, 0.95, 0.98],
  middle: [0.66, 0.87, 0.98],
  zenith: [0.42, 0.72, 0.98],
  sunGlow: [1.0, 0.82, 0.5],
  fogDensity: 0.5,
  haze: 0.34,
  night: 0,
  vignette: 0.2,
  saturation: 1.0,
  shadowTone: [0.96, 1.0, 1.07],
  lightTone: [1.03, 1.0, 0.96],
  bloom: 0.45,
};

const SUNSET: Atmosphere = {
  sunDirection: [-0.86, 0.46, 0.2],
  sun: [3.5, 1.95, 0.85],
  skyLight: [0.6, 0.68, 0.98],
  groundLight: [0.62, 0.44, 0.38],
  horizon: [1.14, 0.77, 0.56],
  middle: [1.0, 0.68, 0.58],
  zenith: [0.72, 0.56, 0.68],
  sunGlow: [1.0, 0.45, 0.16],
  fogDensity: 0.5,
  haze: 0.4,
  night: 0.35,
  vignette: 0.28,
  saturation: 1.08,
  shadowTone: [0.98, 0.98, 1.05],
  lightTone: [1.05, 1.0, 0.93],
  bloom: 0.5,
};

const NIGHT: Atmosphere = {
  sunDirection: DAY.sunDirection,
  sun: [0.84, 1.03, 1.36],
  skyLight: [0.21, 0.31, 0.53],
  groundLight: [0.16, 0.21, 0.35],
  horizon: [0.14, 0.26, 0.42],
  middle: [0.1, 0.2, 0.42],
  zenith: [0.06, 0.13, 0.36],
  sunGlow: [0.12, 0.2, 0.36],
  fogDensity: 0.56,
  haze: 0.4,
  night: 1,
  vignette: 0.36,
  saturation: 0.9,
  shadowTone: [0.93, 0.98, 1.12],
  lightTone: [1.04, 1.0, 0.94],
  bloom: 0.62,
};

export type TimeOfDay = 'day' | 'sunset' | 'night';

const TIMES: Record<TimeOfDay, Atmosphere> = { day: DAY, sunset: SUNSET, night: NIGHT };
const SECONDS = 3.2;
// A cut after dark has to take light away too.
const CUT_AT_NIGHT = 0.5;

const KEYS = Object.keys(DAY) as Array<keyof Atmosphere>;
const LIGHTS = new Set<keyof Atmosphere>([
  'sun', 'skyLight', 'groundLight', 'horizon', 'middle', 'zenith', 'sunGlow',
]);

function copyOf(sky: Atmosphere): Atmosphere {
  return structuredClone(sky);
}

function blend(out: Atmosphere, a: Atmosphere, b: Atmosphere, k: number): void {
  const [o, p, q] = [out, a, b] as unknown as Array<Record<string, number | number[]>>;
  for (const key of KEYS) {
    const from = p[key];
    const to = q[key];
    if (typeof from === 'number') o[key] = from + ((to as number) - from) * k;
    else for (let i = 0; i < 3; i++) (o[key] as number[])[i] = from[i] + ((to as number[])[i] - from[i]) * k;
  }
}

const from = copyOf(DAY);
const hour = copyOf(DAY);
const cut = copyOf(NIGHT);
const shown = copyOf(DAY);
let target: TimeOfDay = 'day';
let progress = 1;
let power = 0;
let stale = true;

export function nightness(): number {
  return hour.night;
}

export function setNight(_world: HyperWorld, k: number): void {
  if (k === power) return;
  power = k;
  stale = true;
}

export function setTimeOfDay(time: TimeOfDay, instant = false): void {
  if (time !== target) {
    blend(from, hour, hour, 0);
    target = time;
    progress = 0;
  }
  if (instant) progress = 1;
  stale = true;
}

/** Once a frame, before world.render(). */
export function updateSky(world: HyperWorld, dt: number): void {
  if (progress < 1) {
    progress = Math.min(1, progress + dt / SECONDS);
    stale = true;
  }
  if (!stale) return;
  stale = false;
  blend(hour, from, TIMES[target], progress * progress * (3 - 2 * progress));

  const dim = 1 - (1 - CUT_AT_NIGHT) * hour.night;
  const [c, n] = [cut, NIGHT] as unknown as Array<Record<string, number[]>>;
  for (const key of LIGHTS) for (let i = 0; i < 3; i++) c[key][i] = n[key][i] * dim;
  // The shadow map is aimed along this every frame: a cut that moved it would slide every shadow across the ground.
  for (let i = 0; i < 3; i++) cut.sunDirection[i] = hour.sunDirection[i];
  cut.night = 0;
  blend(shown, hour, cut, power);
  world.setAtmosphere(shown);
}
