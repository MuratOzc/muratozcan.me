import { Matrix4, Quaternion, Vector3, type BufferGeometry } from 'three';
import { HM, type GyroVector } from '../../engine';

/**
 * Ground points here are unit vectors laid out as placeOnGroundVec has them: +y is spawn,
 * +x the right-hand pole, -z a quarter turn ahead. A point at height h is the 4-vector
 * (cos h * g.x, sin h, cos h * g.z, cos h * g.y), and moving the viewer is one mat4.
 */

const rotation = new Matrix4();

export function gyroMatrix(gv: GyroVector, out = new Matrix4()): Matrix4 {
  const { x, y, z } = gv.vec;
  const r2 = x * x + y * y + z * z;
  const s = 2 / (1 + r2);
  const a = x * s;
  const b = y * s;
  const c = z * s;
  const w = (1 - r2) / (1 + r2);
  const k = -1 / Math.max(1e-9, 1 + w);
  out.set(
    1 + k * a * a, k * a * b, k * a * c, a,
    k * a * b, 1 + k * b * b, k * b * c, b,
    k * a * c, k * b * c, 1 + k * c * c, c,
    -a, -b, -c, w,
  );
  return out.premultiply(rotation.makeRotationFromQuaternion(gv.gyr as Quaternion));
}

export function groundPoint(along: number, lateral: number, out = new Vector3()): Vector3 {
  const a = along * HM.unitScale;
  const l = lateral * HM.unitScale;
  return out.set(Math.sin(l), Math.cos(l) * Math.cos(a), -Math.cos(l) * Math.sin(a));
}

export function alongLateral(g: Vector3): [number, number] {
  const a = Math.atan2(-g.z, g.y);
  return [(a < 0 ? a + 2 * Math.PI : a) / HM.unitScale, Math.asin(g.x) / HM.unitScale];
}

export function groundDistance(a: Vector3, b: Vector3): number {
  return Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) / HM.unitScale;
}

/** Right (+x), and back down the path (+z), at a ground point. Has to match `groundFrame` in material.ts. */
export function groundFrame(g: Vector3, right: Vector3, back: Vector3): void {
  back.set(0, -g.z, g.y).normalize();
  right.crossVectors(g, back).normalize();
}

const right = new Vector3();
const back = new Vector3();

/**
 * Moves geometry authored in units around ground point `g` onto `anchor`, for a HyperObject
 * built with useTanKHeight off. Every vertex must be within a quarter turn of the anchor.
 */
export function settle(geometry: BufferGeometry, g: Vector3, yaw: number, anchor: GyroVector): BufferGeometry {
  const m = gyroMatrix(anchor).transpose().elements;
  groundFrame(g, right, back);
  const u = HM.unitScale;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const p = geometry.attributes.position.array as Float32Array;
  const n = geometry.attributes.normal.array as Float32Array;
  const mul = (x: number, y: number, z: number, w: number): [number, number, number, number] => [
    m[0] * x + m[4] * y + m[8] * z + m[12] * w,
    m[1] * x + m[5] * y + m[9] * z + m[13] * w,
    m[2] * x + m[6] * y + m[10] * z + m[14] * w,
    m[3] * x + m[7] * y + m[11] * z + m[15] * w,
  ];
  for (let i = 0; i < p.length; i += 3) {
    const lx = (p[i] * cy + p[i + 2] * sy) * u;
    const lz = (p[i + 2] * cy - p[i] * sy) * u;
    const h = p[i + 1] * u;
    let gx = g.x + right.x * lx + back.x * lz;
    let gy = g.y + right.y * lx + back.y * lz;
    let gz = g.z + right.z * lx + back.z * lz;
    const inv = 1 / Math.hypot(gx, gy, gz);
    gx *= inv;
    gy *= inv;
    gz *= inv;
    const ch = Math.cos(h);
    const sh = Math.sin(h);
    const X = mul(ch * gx, sh, ch * gz, ch * gy);

    const nx = n[i] * cy + n[i + 2] * sy;
    const nz = n[i + 2] * cy - n[i] * sy;
    const ny = n[i + 1];
    const N = mul(
      nx * right.x + nz * back.x - ny * sh * gx,
      ny * ch,
      nx * right.z + nz * back.z - ny * sh * gz,
      nx * right.y + nz * back.y - ny * sh * gy,
    );
    const q = 1 / (1 + X[3]);
    const ex = N[0] - X[0] * q * N[3];
    const ey = N[1] - X[1] * q * N[3];
    const ez = N[2] - X[2] * q * N[3];
    const e = 1 / (Math.hypot(ex, ey, ez) || 1);
    n[i] = ex * e;
    n[i + 1] = ey * e;
    n[i + 2] = ez * e;
    const k = 1 / (X[3] * u);
    p[i] = X[0] * k;
    p[i + 1] = X[1] * k;
    p[i + 2] = X[2] * k;
  }
  return geometry;
}

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
