import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { GyroVector, type Controls, type HyperWorld } from '../engine';
import { EXHIBIT_LATERAL, LANDINGS, SENTRIES, type Landing } from './layout';
import { STATIONS } from '../content/stations';
import { TREES } from './flora';
import { ARCH_AT, PORTRAIT_AT } from './skeleton';
import { toUnits, units } from './placement';

/** A point of the unit 3-sphere, or a direction at one: x, y, z, w. The ground is y = 0 and spawn is w = 1. */
type V4 = [number, number, number, number];

interface Pose {
  foot: V4;
  height: number;
  heading: V4;
  pitch: number;
  widen: number;
}

interface Flight {
  duration: number;
  at(t: number): Pose;
}

export type FlightKind = 'intro' | 'travel';

const INTRO_SECONDS = 7.4;
const INTRO_FOV = 1.88;
const INTRO_FOV_ACROSS = 2.34;
const SKIP_SECONDS = 1.2;
const SKIP_FAR_SECONDS = 1.7;
/** Seconds left of the descent above which rushing the rest of it would whip the view round. */
const SKIP_TURNING_AT = 2.8;
const RETARGET_SECONDS = 0.7;
const CRUISE = 4.6;
const CLEARANCE = 0.45;
const SOLID = 50;
const FACE_AHEAD = 0.9;

const dot = (a: V4, b: V4): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
const mix = (a: V4, ka: number, b: V4, kb: number): V4 => [
  a[0] * ka + b[0] * kb,
  a[1] * ka + b[1] * kb,
  a[2] * ka + b[2] * kb,
  a[3] * ka + b[3] * kb,
];
const unit = (a: V4): V4 => mix(a, 1 / Math.sqrt(dot(a, a)), a, 0);
const tangent = (a: V4, foot: V4): V4 => unit(mix([a[0], 0, a[2], a[3]], 1, foot, -dot(a, foot)));
const right = (g: V4, f: V4): V4 => [
  g[2] * f[3] - g[3] * f[2],
  0,
  g[3] * f[0] - g[0] * f[3],
  g[0] * f[2] - g[2] * f[0],
];
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const wrap = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

function ease(x: number): number {
  const k = clamp(x, 0, 1);
  return k * k * k * (k * (k * 6 - 15) + 10);
}

function hill(u: number, steep = 2): number {
  const p = 1 - 4 * clamp(u, 0, 1) * (1 - clamp(u, 0, 1));
  return 1 - p ** steep;
}

function lateHill(u: number, wait: number, steep: number): number {
  if (wait === 0) return hill(u, steep);
  const v = wait > 0 ? (u - wait) / (1 - wait) : u / (1 + wait);
  return ease(v / 0.45) * ease((1 - v) / 0.45);
}

function groundPoint([along, lateral]: [number, number]): V4 {
  const a = units(along);
  const l = units(lateral);
  return [Math.sin(l), 0, -Math.sin(a) * Math.cos(l), Math.cos(a) * Math.cos(l)];
}

function turned(foot: V4, heading: V4, angle: number): V4 {
  return mix(heading, Math.cos(angle), right(foot, heading), -Math.sin(angle));
}

function angleBetween(foot: V4, from: V4, to: V4): number {
  return Math.atan2(-dot(to, right(foot, from)), dot(to, from));
}

function toWorldGV(pose: Pose): GyroVector {
  const { foot, heading } = pose;
  const c = Math.cos(pose.height);
  const s = Math.sin(pose.height);
  const at: V4 = [foot[0] * c, s, foot[2] * c, foot[3] * c];
  const up: V4 = [-foot[0] * s, c, -foot[2] * s, -foot[3] * s];
  const side = right(foot, heading);
  const rows = [side, up, mix(heading, -1, heading, 0)].map((axis) => {
    const k = axis[3] / (1 + at[3]);
    return [axis[0] - at[0] * k, axis[1] - at[1] * k, axis[2] - at[2] * k];
  });
  const m = new Matrix4().set(
    rows[0][0], rows[0][1], rows[0][2], 0,
    rows[1][0], rows[1][1], rows[1][2], 0,
    rows[2][0], rows[2][1], rows[2][2], 0,
    0, 0, 0, 1,
  );
  return new GyroVector(
    new Vector3(-at[0], -at[1], -at[2]).divideScalar(1 + at[3]),
    new Quaternion().setFromRotationMatrix(m),
  );
}

function fromWorldGV(gv: GyroVector, yaw: number, pitch: number): Pose {
  const p = gv.vec.clone().negate();
  const k = 1 / (1 + p.lengthSq());
  const at: V4 = [2 * p.x * k, 2 * p.y * k, 2 * p.z * k, (1 - p.lengthSq()) * k];
  const look = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).applyQuaternion(gv.gyr.clone().invert());
  const along = look.x * at[0] + look.y * at[1] + look.z * at[2];
  const bend = along / (1 + at[3]);
  const heading: V4 = [
    look.x - bend * at[0],
    look.y - bend * at[1],
    look.z - bend * at[2],
    -along,
  ];
  const foot = unit([at[0], 0, at[2], at[3]]);
  return {
    foot,
    height: Math.asin(clamp(at[1], -1, 1)),
    heading: tangent(heading, foot),
    pitch,
    widen: 0,
  };
}

type Block = [a0: number, a1: number, l0: number, l1: number, h0: number, h1: number, soft?: boolean];

const CROWN = { oak: [2, 4.1], birch: [1.2, 5], cherry: [2, 3.4] };

function blocks(): Block[] {
  const out: Block[] = [
    [ARCH_AT - 0.3, ARCH_AT + 0.3, -1.6, 1.6, 2.5, 3.3],
    [ARCH_AT - 0.3, ARCH_AT + 0.3, -1.6, -1, 0, 3.3],
    [ARCH_AT - 0.3, ARCH_AT + 0.3, 1, 1.6, 0, 3.3],
    [PORTRAIT_AT - 0.1, PORTRAIT_AT + 0.1, -0.7, 0.7, 0, 1.7],
  ];
  for (const s of STATIONS) {
    const side = Math.sign(s.lateral);
    const across = (near: number, far: number): [number, number] =>
      side > 0 ? [near, far] : [-far, -near];
    out.push([s.at - 0.7, s.at + 0.7, ...across(0.95, 2.05), 0, 1.3]);
    out.push([s.at - 2.4, s.at + 2.4, ...across(EXHIBIT_LATERAL - 1.4, EXHIBIT_LATERAL + 1.8), 0, 3.8]);
  }
  for (const [at, lateral] of SENTRIES) {
    out.push([at - 0.4, at + 0.4, lateral - 0.5, lateral + 0.5, 0, 2.9]);
  }
  for (const kind of ['oak', 'birch', 'cherry'] as const) {
    const [spread, top] = CROWN[kind];
    for (const [at, lateral, size] of TREES[kind]) {
      const across = spread * size;
      const along = across / Math.cos(units(lateral));
      out.push([at - along, at + along, lateral - across, lateral + across, 0, top * size, true]);
    }
  }
  return out;
}

const DATA = STATIONS.find((s) => s.id === 'data');
const CABINET_HALF = 1.1;

function insideCabinet(foot: V4, height: number): boolean {
  if (!DATA) return false;
  const base = groundPoint([DATA.at, Math.sign(DATA.lateral) * EXHIBIT_LATERAL]);
  const off = Math.sqrt(Math.max(0, 1 - dot(foot, base) ** 2)) * Math.cos(height);
  return toUnits(Math.asin(off)) < CABINET_HALF + CLEARANCE;
}

function obstruction(list: Block[], foot: V4, height: number): number {
  if (insideCabinet(foot, height)) return SOLID;
  const h = toUnits(height);
  const lateral = toUnits(Math.asin(clamp(foot[0], -1, 1)));
  const along = Math.atan2(-foot[2], foot[3]);
  let worst = 0;
  for (const [a0, a1, l0, l1, h0, h1, soft] of list) {
    if (h < h0 - CLEARANCE || h > h1 + CLEARANCE) continue;
    if (lateral < l0 - CLEARANCE || lateral > l1 + CLEARANCE) continue;
    const middle = (a0 + a1) / 2;
    if (Math.abs(toUnits(wrap(along - units(middle)))) > (a1 - a0) / 2 + CLEARANCE) continue;
    if (!soft) return SOLID;
    worst = 1;
  }
  return worst;
}

function landingPose(spot: Landing, height: number): Pose {
  const foot = groundPoint(spot.at);
  return {
    foot,
    height,
    heading: tangent(groundPoint(spot.look), foot),
    pitch: spot.pitch,
    widen: 0,
  };
}

function introFlight(eye: number, fov: number, aspect: number): Flight {
  const start = groundPoint([-10, 3]);
  const bend = groundPoint([-6, 0]);
  const spawn = groundPoint([0, 0]);
  const top = units(8);
  const slope = Math.min(Math.tan(INTRO_FOV / 2), Math.tan(INTRO_FOV_ACROSS / 2) / aspect);
  const widen = Math.max(0, MathUtils.radToDeg(2 * Math.atan(slope)) - fov);

  return {
    duration: INTRO_SECONDS,
    at(t) {
      const x = t / INTRO_SECONDS;
      const u = ease(x);
      const foot = unit(
        mix(mix(start, (1 - u) ** 2, bend, 2 * u * (1 - u)), 1, spawn, u * u),
      );
      const target = groundPoint([lerp(17, toUnits(Math.PI / 2), u), 0]);
      return {
        ...lookAt(foot, lerp(top, eye, u), target),
        widen: widen * (1 - ease((x - 0.12) / 0.62)),
      };
    },
  };
}

function lookAt(foot: V4, height: number, target: V4): Omit<Pose, 'widen'> {
  const forward = tangent(target, foot);
  const ahead = dot(target, forward);
  const over = dot(target, foot);
  return {
    foot,
    height,
    heading: forward,
    pitch: Math.atan2(-over * Math.sin(height), ahead),
  };
}

function travelFlight(from: Pose, to: Pose, list: Block[], seconds?: number): Flight {
  const cos = clamp(dot(from.foot, to.foot), -1, 1);
  const distance = Math.acos(cos);
  const span = toUnits(distance);
  const start = mix(to.foot, 1, from.foot, -cos);
  const ahead = distance > 1e-4 && dot(start, start) > 1e-10 ? unit(start) : from.heading;
  const across = right(from.foot, ahead);

  const line = (u: number, bow: number): { foot: V4; along: V4 } => {
    const a = distance * u;
    const on = mix(from.foot, Math.cos(a), ahead, Math.sin(a));
    const off = units(bow) * hill(u);
    const foot = mix(on, Math.cos(off), across, Math.sin(off));
    return { foot, along: tangent(mix(from.foot, -Math.sin(a), ahead, Math.cos(a)), foot) };
  };

  const rise = (u: number, peak: number, wait: number, steep: number): number => {
    const lift = Math.max(0, units(peak) - Math.max(from.height, to.height));
    return lerp(from.height, to.height, ease(u)) + lift * lateHill(u, wait, steep);
  };

  const peak = span < 0.5 ? 0 : clamp(1.6 + span * 0.35, 2, CRUISE);
  const hold = clamp(1.4 / Math.max(span, 0.1), 0, 0.5);
  const options: Array<[peak: number, bow: number, wait: number, steep: number]> = [];
  const glideIn = clamp(2.9 / Math.max(span, 0.1), 0, 0.5);
  const ways = [[0, 2], [0, 5], [0, 9], [hold, 2], [-hold, 2], [-glideIn, 2], [glideIn, 2]];
  for (const [wait, steep] of ways) {
    for (const bow of [0, 1.5, -1.5, 3, -3, 5, -5]) {
      for (const high of [peak, CRUISE, 6, 7.5]) options.push([high, bow, wait, steep]);
    }
  }
  let best = options[0];
  let fewest = Infinity;
  for (const option of options) {
    let hits = 0;
    let clear = false;
    for (let i = 0; i <= 80; i++) {
      const u = i / 80;
      const hit = obstruction(list, line(u, option[1]).foot, rise(u, option[0], option[2], option[3]));
      if (!hit) clear = true;
      else if (clear) hits += hit;
    }
    if (hits < fewest) {
      fewest = hits;
      best = option;
    }
    if (hits === 0) break;
  }
  const [high, bow, wait, steep] = best;

  let first = angleBetween(from.foot, line(0, 0).along, from.heading);
  const last = angleBetween(to.foot, line(1, 0).along, to.heading);
  const facing = span > 7 && !seconds;
  const direct = first + wrap(last - first);
  if (facing && Math.PI - Math.abs(first) < 0.2 && first * last < 0) first += 2 * Math.PI * Math.sign(last);
  const middle = clamp((first + last) / 2, -FACE_AHEAD, FACE_AHEAD);
  const turn = facing
    ? Math.max(Math.abs(first - middle), Math.abs(last - middle))
    : Math.abs(direct - first) / 2;
  const duration = seconds ?? clamp(1.75 + span * 0.026 + turn * 0.24, 1.9, 3.1);
  const dip = -0.16 * clamp(span / 6, 0, 1);

  return {
    duration,
    at(t) {
      const x = t / duration;
      const u = ease(x);
      const { foot, along } = line(u, bow);
      const angle = facing
        ? lerp(first, middle, ease(x / 0.64)) + (last - middle) * ease((x - 0.36) / 0.64)
        : lerp(first, direct, u);
      return {
        foot,
        height: rise(u, high, wait, steep),
        heading: turned(foot, along, angle),
        pitch: lerp(from.pitch, to.pitch, u) + dip * hill(u),
        widen: lerp(from.widen, 0, u) + 7 * hill(u) * clamp(span / 12, 0, 1),
      };
    },
  };
}

function joined(old: Flight, since: number, next: Flight): Flight {
  let gap = 0;
  return {
    duration: Math.max(next.duration, RETARGET_SECONDS),
    at(t) {
      const b = next.at(Math.min(t, next.duration));
      if (t >= RETARGET_SECONDS) return b;
      const k = ease(t / RETARGET_SECONDS);
      const a = old.at(Math.min(since + t, old.duration));
      const foot = unit(mix(a.foot, 1 - k, b.foot, k));
      const ha = tangent(a.heading, foot);
      gap += wrap(angleBetween(foot, ha, tangent(b.heading, foot)) - gap);
      return {
        foot,
        height: lerp(a.height, b.height, k),
        heading: turned(foot, ha, gap * k),
        pitch: lerp(a.pitch, b.pitch, k),
        widen: lerp(a.widen, b.widen, k),
      };
    },
  };
}

function hurried(old: Flight, since: number, seconds: number): Flight {
  const left = old.duration - since;
  if (left <= seconds) return { duration: left, at: (t) => old.at(since + t) };
  return {
    duration: seconds,
    at(t) {
      const x = clamp(t / seconds, 0, 1);
      const coast = seconds * (x - 6 * x ** 3 + 8 * x ** 4 - 3 * x ** 5);
      return old.at(since + left * ease(x) + coast);
    },
  };
}

const still = matchMedia('(prefers-reduced-motion: reduce)');

export class Journey {
  onDepart: ((kind: FlightKind, seconds: number) => void) | null = null;
  onLand: ((kind: FlightKind) => void) | null = null;

  private flight: Flight | null = null;
  private kind: FlightKind = 'travel';
  private hurrying = false;
  private begun = 0;
  private t = 0;
  private settle: (() => void) | null = null;
  private readonly blocks = blocks();

  constructor(
    protected readonly world: HyperWorld,
    protected readonly controls: Controls,
  ) {
    const press = () => {
      if (this.kind === 'intro') this.skip();
    };
    addEventListener('keydown', press);
    addEventListener('pointerdown', press);
  }

  get active(): boolean {
    return this.flight !== null;
  }

  /** 0..1 through the opening descent, skipped or not, and 1 at any other time. */
  get progress(): number {
    if (!this.flight || this.kind !== 'intro') return 1;
    return lerp(this.begun, 1, clamp(this.t / this.flight.duration, 0, 1));
  }

  intro(): Promise<void> {
    if (still.matches) return this.place('spawn');
    return this.launch('intro', introFlight(this.controls.eyeHeight, this.controls.fov, this.world.camera.aspect));
  }

  travelTo(id: string): Promise<void> {
    const spot = LANDINGS[id];
    if (!spot) return Promise.resolve();
    if (still.matches) return this.place(id);
    const { world, controls } = this;
    const from = this.flight
      ? this.flight.at(this.t)
      : fromWorldGV(world.worldGV, controls.yaw, controls.pitch);
    const next = travelFlight(from, landingPose(spot, controls.eyeHeight), this.blocks);
    return this.launch('travel', this.flight ? joined(this.flight, this.t, next) : next);
  }

  skip(): void {
    if (!this.flight || this.hurrying) return;
    const { flight, t } = this;
    this.begun = this.progress;
    if (this.kind === 'intro' && flight.duration - t > SKIP_TURNING_AT) {
      const spawn = landingPose(LANDINGS.spawn, this.controls.eyeHeight);
      this.flight = joined(flight, t, travelFlight(flight.at(t), spawn, this.blocks, SKIP_FAR_SECONDS));
    } else {
      this.flight = hurried(flight, t, SKIP_SECONDS);
    }
    this.t = 0;
    this.hurrying = true;
  }

  /** Once a frame, before controls.update(). */
  update(dt: number): void {
    if (!this.flight) return;
    this.t += dt;
    const done = this.t >= this.flight.duration;
    this.show(this.flight.at(Math.min(this.t, this.flight.duration)));
    if (done) this.land();
  }

  private launch(kind: FlightKind, flight: Flight): Promise<void> {
    this.settle?.();
    this.flight = flight;
    this.kind = kind;
    this.t = 0;
    this.hurrying = false;
    this.begun = 0;
    this.controls.piloted = true;
    this.controls.releaseInput();
    this.show(flight.at(0));
    this.onDepart?.(kind, flight.duration);
    return new Promise((resolve) => (this.settle = resolve));
  }

  private place(id: string): Promise<void> {
    this.show(landingPose(LANDINGS[id], this.controls.eyeHeight));
    this.land();
    return Promise.resolve();
  }

  private show(pose: Pose): void {
    this.world.worldGV = toWorldGV(pose);
    this.controls.yaw = 0;
    this.controls.pitch = pose.pitch;
    this.controls.widen = pose.widen;
  }

  private land(): void {
    const { kind, settle } = this;
    this.flight = null;
    this.settle = null;
    this.controls.widen = 0;
    this.controls.piloted = false;
    this.controls.settle();
    this.onLand?.(kind);
    settle?.();
  }
}
