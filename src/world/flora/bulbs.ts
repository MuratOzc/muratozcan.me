import { CylinderGeometry, SphereGeometry, Vector3, type BufferGeometry } from 'three';
import { HyperObject, type HyperWorld } from '../../engine';
import { merge, rod } from '../geometry';
import { placeOnGroundVec } from '../placement';

const POST = 2.15;
const SAG = 0.3;
const PER_SIDE = 6;

/** Four posts and a string of warm bulbs round a ground point, `reach` units out to each post. */
export function buildBulbs(world: HyperWorld, at: Vector3, reach: number, turn: number): HyperObject {
  const object = new HyperObject(placeOnGroundVec(at));
  object.rotation.y = turn;
  object.name = 'bulbs';
  const wood: BufferGeometry[] = [];
  const iron: BufferGeometry[] = [];
  const glass: BufferGeometry[] = [];
  const tops = [0, 1, 2, 3].map((i) => {
    const a = ((i + 0.5) * Math.PI) / 2;
    return new Vector3(Math.cos(a) * reach, POST, Math.sin(a) * reach);
  });
  tops.forEach((top, i) => {
    wood.push(rod(new Vector3(top.x, -0.05, top.z), new Vector3(top.x, POST + 0.05, top.z), 0.032, 0.024, 6));
    iron.push(new SphereGeometry(0.036, 6, 4).translate(top.x, POST + 0.07, top.z));
    const next = tops[(i + 1) % 4];
    const along = (t: number) => {
      const p = top.clone().lerp(next, t);
      p.y -= SAG * 4 * t * (1 - t);
      return p;
    };
    for (let k = 0; k < 9; k++) iron.push(rod(along(k / 9), along((k + 1) / 9), 0.0055, 0.0055, 3));
    for (let k = 0; k < PER_SIDE; k++) {
      const p = along((k + 0.5) / PER_SIDE);
      iron.push(new CylinderGeometry(0.014, 0.017, 0.045, 6).translate(p.x, p.y - 0.022, p.z));
      glass.push(new SphereGeometry(0.036, 8, 6).scale(1, 1.2, 1).translate(p.x, p.y - 0.08, p.z));
    }
  });
  object.addGeometry(world.shared, merge(wood), { color: 0xa98a62, ambient: 0.55 });
  object.addGeometry(world.shared, merge(iron), { color: 0x4d4a42, ambient: 0.55, castShadow: false });
  object.addGeometry(world.shared, merge(glass), {
    color: 0xffe2b0,
    ambient: 1,
    emissive: 0.95,
    emissiveNight: 3.6,
    castShadow: false,
    receiveShadow: false,
  });
  world.add(object);
  return object;
}
