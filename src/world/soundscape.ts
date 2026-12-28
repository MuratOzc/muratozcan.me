import { heightAboveGround, type Controls, type GyroVector, type HyperWorld } from '../engine';
import { onAudioStart } from '../audio';
import { Ambience, type Species } from './ambience';
import type { Journey } from './journey';
import { placeAlongPath, toUnits, units } from './placement';
import { nightness } from './sky';

const PATH_HALF_WIDTH = 0.85;
const AIR_INTERVAL = 0.12;

const PERCHES: Array<[species: Species, along: number, lateral: number]> = [
  ['thrush', 6, -9],
  ['chickadee', 12, 10],
  ['warbler', 20, -9],
  ['dove', 27, 11],
  ['finch', 35, -10],
  ['chickadee', 42, 10],
  ['thrush', 48, -9],
  ['warbler', 57, 9],
  ['finch', 60, -8],
];

/** Decides what is heard and from where; Ambience makes the sounds. */
export function buildSoundscape(
  world: HyperWorld,
  controls: Controls,
  journey: Journey,
): (dt: number) => void {
  let ambience: Ambience | null = null;
  onAudioStart((ctx, master) => (ambience = new Ambience(ctx, master)));

  const perches = PERCHES.map(([species, along, lateral]) => ({
    species,
    point: placeAlongPath(units(along), units(lateral)).point(),
  }));
  let last = -1;
  let nextBird = 1.5;
  let nextAir = 0;
  let speed = 0;
  let before: GyroVector | null = null;

  controls.onFootfall = (side, pace) => {
    const lateral = toUnits(lateralOf(world.worldGV));
    ambience?.footstep(Math.abs(lateral) < PATH_HALF_WIDTH ? 'stone' : 'grass', side, pace);
  };
  journey.onDepart = (kind, seconds) => {
    if (kind === 'travel') ambience?.whoosh(seconds);
  };
  journey.onLand = (kind) => {
    if (kind === 'intro') ambience?.swell();
  };

  const sing = (): void => {
    let i = Math.floor(Math.random() * perches.length);
    if (i === last) i = (i + 1) % perches.length;
    last = i;
    const at = world.worldGV.transformPoint(perches[i].point);
    const near = 1 - (2 * Math.atan(at.length())) / Math.PI;
    at.normalize().applyQuaternion(world.camera.quaternion.clone().invert());
    ambience?.bird(perches[i].species, at.x * 0.85, near);
  };

  return (dt) => {
    if (!ambience || dt <= 0) return;

    const now = world.worldGV;
    if (before) {
      const moved = toUnits(2 * Math.atan(now.add(before.inverse()).vec.length()));
      speed += (Math.min(30, moved / dt) - speed) * (1 - Math.exp(-dt / 0.25));
    }
    before = now.clone();

    const night = nightness();
    nextAir -= dt;
    if (nextAir <= 0) {
      nextAir = AIR_INTERVAL;
      ambience.setAir({ night, speed, height: toUnits(heightAboveGround(now.inverse().point())) });
    }

    nextBird -= dt;
    if (nextBird <= 0) {
      const day = 1 - night;
      nextBird = 2.2 + Math.random() * 6.5 + night * 4;
      if (Math.random() < day * 1.2 - 0.15) sing();
    }
  };
}

function lateralOf(worldGV: GyroVector): number {
  const p = worldGV.inverse().point();
  const r = p.lengthSq();
  const x = (2 * p.x) / (1 + r);
  const y = (2 * p.y) / (1 + r);
  return Math.asin(Math.max(-1, Math.min(1, x / Math.sqrt(1 - y * y))));
}
