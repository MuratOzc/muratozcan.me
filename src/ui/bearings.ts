import { Vector3 } from 'three';
import { HM, type GyroVector } from '../engine';
import { STATIONS } from '../content/stations';
import { LANDINGS } from '../world/layout';

/** A unit vector on the ground sphere: x across the path, z back along it, w towards spawn. */
type Ground = [x: number, z: number, w: number];

const METRES_PER_UNIT = 1.75;

function under(p: Vector3): Ground {
  const w = (1 - p.lengthSq()) / 2;
  const l = Math.hypot(p.x, p.z, w) || 1;
  return [p.x / l, p.z / l, w / l];
}

function placeOf(id: string): Ground {
  const station = STATIONS.find((s) => s.id === id);
  if (station) {
    const a = station.at * HM.unitScale;
    return [0, -Math.sin(a), Math.cos(a)];
  }
  return id === 'spawn' ? [0, 0, 1] : [Math.sign(LANDINGS[id].at[1]), 0, 0];
}

/** Metres over the ground the shorter way round, which in this world is also the straight line. */
export function metresTo(id: string, worldGV: GyroVector): number {
  const a = under(worldGV.inverse().point());
  const b = placeOf(id);
  const angle = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  return Math.round((angle / HM.unitScale) * METRES_PER_UNIT);
}
