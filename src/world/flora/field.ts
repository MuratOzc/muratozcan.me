import { DataArrayTexture, LinearFilter, Matrix4, Mesh, RedFormat, UnsignedByteType, Vector3 } from 'three';
import { HM, HyperObject, tanK, type HyperWorld } from '../../engine';
import { STATIONS } from '../../content/stations';
import { EXHIBIT_LATERAL, SENTRIES } from '../layout';
import { triangleCorners } from '../props/triangle';
import { floraUniforms } from './material';
import { groundPoint, gyroMatrix } from './s3';

const MASK = 320;
const FIELD = 80;

// Has to match onFace in material.ts.
export function onFace(face: number, s: number, t: number, out: Vector3): Vector3 {
  const a = Math.tan((s * Math.PI) / 4);
  const b = Math.tan((t * Math.PI) / 4);
  const sign = face % 2 === 0 ? 1 : -1;
  if (face < 2) out.set(sign, a, b);
  else if (face < 4) out.set(b, sign, a);
  else out.set(a, b, sign);
  return out.normalize();
}

/** Texel of a cube map `size` on a side, faces one after another. Has to match faceUv in material.ts. */
function texel(x: number, y: number, z: number, size: number): number {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  let face: number;
  let s: number;
  let t: number;
  if (ax >= ay && ax >= az) {
    face = x > 0 ? 0 : 1;
    s = y / ax;
    t = z / ax;
  } else if (ay >= az) {
    face = y > 0 ? 2 : 3;
    s = z / ay;
    t = x / ay;
  } else {
    face = z > 0 ? 4 : 5;
    s = x / az;
    t = y / az;
  }
  const i = Math.min(size - 1, Math.floor((0.5 + (Math.atan(s) * 2) / Math.PI) * size));
  const j = Math.min(size - 1, Math.floor((0.5 + (Math.atan(t) * 2) / Math.PI) * size));
  return (face * size + j) * size + i;
}

function layered(data: Uint8Array<ArrayBuffer>, size: number): DataArrayTexture {
  const t = new DataArrayTexture(data, size, size, 6);
  t.format = RedFormat;
  t.type = UnsignedByteType;
  t.minFilter = t.magFilter = LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

export type Site = [Vector3, number, number];

export function sites(): Site[] {
  const out: Site[] = [
    [new Vector3(1, 0, 0), 2.4, 5],
    [new Vector3(-1, 0, 0), 2.6, 5],
    [groundPoint(5, -1.3), 0.4, 1.6],
    [groundPoint(5, 1.3), 0.4, 1.6],
    [groundPoint(25, 0), 0.8, 2.4],
  ];
  for (const s of STATIONS) {
    const side = Math.sign(s.lateral);
    out.push([groundPoint(s.at, side * EXHIBIT_LATERAL), 2.1, 4]);
    out.push([groundPoint(s.at, side * 2.6), 0.9, 2.4]);
  }
  for (const [at, lateral] of SENTRIES) out.push([groundPoint(at, lateral), 0.4, 1.4]);
  for (const c of triangleCorners()) out.push([c.clone(), 1, 2.6]);
  return out;
}

export class Field {
  private readonly mask = new Uint8Array(6 * MASK * MASK);
  readonly sites = sites();
  private readonly reach = this.sites.map(([, , outer]) => Math.cos(outer * HM.unitScale));
  private readonly edges: Vector3[];

  constructor(world: HyperWorld) {
    const c = triangleCorners();
    this.edges = c.map((a, i) => new Vector3().crossVectors(a, c[(i + 1) % 3]).normalize());
    this.stampWorld(world);
    floraUniforms.uMask.value = layered(this.mask, MASK);
    floraUniforms.uField.value = layered(this.paint(), FIELD);
  }

  private stampWorld(world: HyperWorld): void {
    const u = HM.unitScale;
    const m = new Matrix4();
    for (const object of world.scene.children) {
      if (!(object instanceof HyperObject) || object.backdrop || object.name === 'aisle') continue;
      const e = gyroMatrix(object.localGV, m).elements;
      object.traverse((node) => {
        if (!(node instanceof Mesh) || node.material.hemisphere !== 'bottom') return;
        const w = node.matrixWorld.elements;
        const p = node.geometry.attributes.position.array as Float32Array;
        for (let i = 0; i < p.length; i += 3) {
          const y = w[1] * p[i] + w[5] * p[i + 1] + w[9] * p[i + 2] + w[13];
          if (y > 0.3) continue;
          const x = (w[0] * p[i] + w[4] * p[i + 1] + w[8] * p[i + 2] + w[12]) * u;
          const z = (w[2] * p[i] + w[6] * p[i + 1] + w[10] * p[i + 2] + w[14]) * u;
          let h = y * u;
          if (object.useTanKHeight) h = tanK(h) * Math.sqrt(1 + x * x + z * z);
          this.stamp(
            e[0] * x + e[4] * h + e[8] * z + e[12],
            e[3] * x + e[7] * h + e[11] * z + e[15],
            e[2] * x + e[6] * h + e[10] * z + e[14],
          );
        }
      });
    }
  }

  private readonly stamped = new Uint8Array(this.mask.length);

  private stamp(x: number, y: number, z: number): void {
    const at = texel(x, y, z, MASK);
    if (this.stamped[at]) return;
    this.stamped[at] = 1;
    const face = Math.floor(at / (MASK * MASK));
    const j = Math.floor(at / MASK) % MASK;
    const i = at % MASK;
    for (let dj = -2; dj <= 2; dj++) {
      for (let di = -2; di <= 2; di++) {
        if (i + di < 0 || j + dj < 0 || i + di >= MASK || j + dj >= MASK) continue;
        if (di * di + dj * dj < 8) this.mask[(face * MASK + j + dj) * MASK + i + di] = 255;
      }
    }
  }

  occupied(g: Vector3): boolean {
    return this.mask[texel(g.x, g.y, g.z, MASK)] > 0;
  }

  openness(g: Vector3): number {
    const u = HM.unitScale;
    let open = 1;
    for (let i = 0; i < this.sites.length; i++) {
      const [at, inner, outer] = this.sites[i];
      const cos = at.dot(g);
      if (cos < this.reach[i]) continue;
      const d = Math.acos(Math.min(1, cos)) / u;
      const t = Math.max(0, (d - inner) / (outer - inner));
      open = Math.min(open, t * t * (3 - 2 * t));
    }
    const off = this.edges.map((n) => n.dot(g));
    if (off.every((o) => o > -0.08) || off.every((o) => o < 0.08)) {
      const nearest = Math.min(...off.map(Math.abs)) / u;
      open = Math.min(open, Math.max(0, Math.min(1, (nearest - 0.2) / 0.9)));
    }
    return open;
  }

  private paint(): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(6 * FIELD * FIELD);
    const g = new Vector3();
    let k = 0;
    for (let face = 0; face < 6; face++) {
      for (let j = 0; j < FIELD; j++) {
        for (let i = 0; i < FIELD; i++, k++) {
          onFace(face, ((i + 0.5) / FIELD) * 2 - 1, ((j + 0.5) / FIELD) * 2 - 1, g);
          out[k] = 255 * this.openness(g);
        }
      }
    }
    return out;
  }
}
