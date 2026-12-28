import { BufferAttribute, BufferGeometry, Vector3, type Mesh } from 'three';
import { HM, type HyperWorld } from '../../engine';
import { isTouch } from '../../device';
import { onFace } from './field';
import { CELLS, floraMaterial, type Viewer } from './material';
import { rng } from './s3';
import { IdList, addMesh, instanced } from './swarm';

const BLADES = 1100;
const DEEP = Math.PI / 2;

const GRASS = /* glsl */ `
// Where in its cell the blade stands, its rank (0 is the last to thin out), and a random number.
in vec4 aBlade;
// Side of the blade, -1 to 1, and how far up it.
in vec2 aAt;
in float aId;

void place(out vec3 g, out vec4 P, out vec4 N, out vec4 tint, out float height, out float glow) {
  float id = floor(aId + 0.5);
  float face = floor(id / (CELLS * CELLS));
  float in_face = id - face * CELLS * CELLS;
  vec2 cell = vec2(mod(in_face, CELLS), floor(in_face / CELLS));
  vec3 turn = hash3(id * 0.731);
  vec2 uv = aBlade.xy;
  if (turn.x > 0.5) uv = uv.yx;
  if (turn.y > 0.5) uv.x = 1.0 - uv.x;
  if (turn.z > 0.5) uv.y = 1.0 - uv.y;
  vec2 st = (cell + uv) / CELLS * 2.0 - 1.0;
  g = onFace(face, st);
  vec3 at = vec3(0.5 + 0.5 * st, face);
  float r1 = fract(aBlade.w * 7.13 + turn.x);
  float r2 = fract(aBlade.w * 31.7 + turn.y);
  float r3 = fract(aBlade.w * 97.3 + turn.z);

  vec4 root = uView4 * vec4(g.x, 0.0, g.z, g.y);
  float away = length(root.xyz) / UNIT;
  float density = root.w < 0.0 ? 0.16 : clamp(pow(2.6 / max(away, 2.6), 1.25), 0.16, 1.0);
  density *= uDensity;
  float keep = smoothstep(0.0, 0.22, density * 1.22 - aBlade.z);

  float open = textureLod(uField, at, 0.0).r;
  float bare = textureLod(uMask, at, 0.0).r;
  float broad = vnoise(g * 9.0 + 4.0);
  float lateral = abs(asin(clamp(g.x, -1.0, 1.0))) / UNIT;
  float verge = smoothstep(0.86, 2.3, lateral + (broad - 0.5) * 0.5);
  float tall = mix(0.085, 0.13 + 0.15 * smoothstep(0.3, 0.75, broad), open) ;
  tall = mix(0.036, tall, max(verge, 0.35 * step(0.86, lateral)));
  tall *= 0.62 + 0.6 * r2 * r2 + 0.25 * r3;
  float h = tall * keep * (1.0 - smoothstep(0.25, 0.7, bare));

  vec3 right, back;
  groundFrame(g, right, back);
  float t = aAt.y;
  float az = r1 * 6.2831853;
  vec2 lean = vec2(cos(az), sin(az)) * (0.18 + 0.5 * r3) * h;
  vec2 wind = windAt(g) * h * 0.62;
  vec3 to = uFoot - g * dot(uFoot, g);
  vec2 seen = vec2(dot(to, right), dot(to, back));
  float near = length(seen) / UNIT;
  vec2 facing = seen / max(length(seen), 1e-5);
  if (dot(uFoot, g) > 0.0) wind -= facing * h * 0.9 * (1.0 - smoothstep(0.12, 0.5, near));
  vec2 across = normalize(mix(vec2(-facing.y, facing.x), vec2(cos(az * 3.0), sin(az * 3.0)), 0.42) + 1e-4);

  float wide = (0.0075 + 0.005 * r2) * mix(1.0, 2.3, 1.0 - sqrt(density / max(uDensity, 0.01)));
  wide *= 1.0 + 0.5 * (1.0 - uDensity);
  wide = max(wide, 0.62 * uPixel * away) * step(0.004, h);
  float taper = 1.0 - pow(t, 1.8);
  vec3 l;
  l.xz = (lean + wind) * t * t + across * aAt.x * wide * taper;
  l.y = h * t * (1.0 - 0.16 * t * length(lean + wind) / max(h, 1e-4));
  height = l.y;
  vec3 n = normalize(vec3(cos(az) * 0.4 * t, 1.0, sin(az) * 0.4 * t));
  stand(g, right, back, l, n, P, N);

  vec3 soil = lawnColour(vec3(g.x, g.z, g.y));
  vec3 tip = soil * mix(vec3(1.25, 1.22, 1.0), vec3(1.75, 1.42, 1.0), r3 * r3);
  float lush = smoothstep(0.05, 0.16, tall);
  vec3 c = mix(soil * mix(0.94, 0.62, lush), tip * mix(0.9, 1.12, lush), smoothstep(0.0, 0.95, t));
  tint = vec4(c, 0.6);
  glow = 0.0;
}
`;

function bladeGeometry(segments: number, count: number): BufferGeometry {
  const r = rng(77);
  const per = segments * 2 + 1;
  const blade = new Float32Array(count * per * 4);
  const at = new Float32Array(count * per * 2);
  const index: number[] = [];
  const side = Math.ceil(Math.sqrt(BLADES));
  const order = Array.from({ length: side * side }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (let b = 0; b < count; b++) {
    const u = ((order[b] % side) + r()) / side;
    const v = (Math.floor(order[b] / side) + r()) / side;
    const w = r();
    for (let k = 0; k < per; k++) {
      const n = b * per + k;
      blade.set([u, v, b / BLADES, w], n * 4);
      at.set(k === per - 1 ? [0, 1] : [k % 2 ? 1 : -1, Math.floor(k / 2) / segments], n * 2);
    }
    const o = b * per;
    for (let s = 0; s < segments - 1; s++) {
      const q = o + s * 2;
      index.push(q, q + 1, q + 3, q, q + 3, q + 2);
    }
    const q = o + (segments - 1) * 2;
    index.push(q, q + 1, q + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(count * per * 3), 3));
  g.setAttribute('aBlade', new BufferAttribute(blade, 4));
  g.setAttribute('aAt', new BufferAttribute(at, 2));
  g.setIndex(index);
  return g;
}

// Nearest edge of the cell, in units: how many of the blades are drawn from there on, and in how many segments.
// The shares must stay above what `density` in the shader comes to at that distance, or blades vanish instead of shrinking.
const RINGS: Array<[number, number, number]> = [
  [0, 1, isTouch ? 2 : 3],
  [3.4, 0.9, isTouch ? 1 : 2],
  [6, 0.44, isTouch ? 1 : 2],
  [8.5, 0.29, 1],
];

export class Grass {
  private readonly lists: IdList[];
  private readonly meshes: Mesh[];
  private readonly centres: Vector3[] = [];
  private readonly radius: number[] = [];
  private readonly corners: number[];

  constructor(world: HyperWorld) {
    const corner = new Vector3();
    for (let face = 0; face < 6; face++) {
      for (let j = 0; j < CELLS; j++) {
        for (let i = 0; i < CELLS; i++) {
          const c = onFace(face, ((i + 0.5) / CELLS) * 2 - 1, ((j + 0.5) / CELLS) * 2 - 1, new Vector3());
          let reach = 0;
          for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
            onFace(face, ((i + a) / CELLS) * 2 - 1, ((j + b) / CELLS) * 2 - 1, corner);
            reach = Math.max(reach, Math.acos(Math.min(1, c.dot(corner))));
          }
          this.centres.push(c);
          this.radius.push(reach + 0.03);
        }
      }
    }
    const material = floraMaterial(world.shared, { place: GRASS, translucent: true });
    this.lists = RINGS.map(() => new IdList(this.centres.length));
    this.corners = [];
    this.meshes = RINGS.map(([, share, segments], i) => {
      const geometry = bladeGeometry(segments, Math.round(BLADES * share));
      this.corners.push(segments * 6 - 3);
      return addMesh(world, instanced(geometry, this.lists[i].attribute), material, 1.6 + i * 0.2);
    });
  }

  update(viewer: Viewer, density: number): void {
    for (const list of this.lists) list.count = 0;
    for (let i = 0; i < this.centres.length; i++) {
      const c = this.centres[i];
      const radius = this.radius[i];
      if (!viewer.sees(c.x, 0, c.z, c.y, radius)) continue;
      const d = viewer.distance;
      const near = (d > DEEP ? Math.max(0.6, Math.sin(Math.min(Math.PI, d + radius))) : Math.sin(Math.max(0, d - radius))) / HM.unitScale;
      let ring = RINGS.length - 1;
      while (ring > 0 && near < RINGS[ring][0]) ring--;
      this.lists[ring].push(i);
    }
    this.meshes.forEach((mesh, i) => {
      this.lists[i].send();
      const geometry = mesh.geometry as ReturnType<typeof instanced>;
      geometry.instanceCount = this.lists[i].count;
      mesh.visible = this.lists[i].count > 0;
      const drawn = Math.min(BLADES * RINGS[i][1], Math.ceil(BLADES * density * RINGS[i][1] * 1.05) + 2);
      geometry.setDrawRange(0, Math.floor(drawn) * this.corners[i]);
    });
  }
}
