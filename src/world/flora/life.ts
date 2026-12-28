import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, GLSL3, InstancedBufferAttribute, ShaderMaterial, Vector3 } from 'three';
import type { HyperWorld } from '../../engine';
import { noiseTexture } from '../../engine/noise';
import { HYPER_COMMON, NOISE } from '../../engine/shaders/hyperCore';
import { FLORA_LIB, floraMaterial, floraUniforms } from './material';
import { linear, Sprout, dim } from './plants';
import { groundPoint, rng } from './s3';
import { addMesh, instanced, Instances } from './swarm';

function everyId(count: number): InstancedBufferAttribute {
  return new InstancedBufferAttribute(Uint16Array.from({ length: count }, (_, i) => i), 1);
}

const INSTANCE = /* glsl */ `
in float aId;
uniform highp sampler2D uInst;
vec4 inst(int k) {
  int i = int(aId + 0.5) * 2 + k;
  return texelFetch(uInst, ivec2(i & 255, i >> 8), 0);
}
`;

function glowMaterial(world: HyperWorld, place: string, fragment: string, instances: Instances): ShaderMaterial {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    defines: { USE_NOISE: '1', NOISE_TEXEL: '0.01562500' },
    uniforms: { ...floraUniforms, uInst: { value: instances.texture() }, uNoise: { value: noiseTexture() } },
    uniformsGroups: [world.shared.block],
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `${HYPER_COMMON}${NOISE}${FLORA_LIB}${INSTANCE}
      out vec2 vAt;
      out vec3 vShine;
      ${place}
      void main() {
        vec4 P;
        float size;
        place(P, size, vShine);
        vAt = position.xy;
        vec4 X = uView4 * P;
        bool beyond = X.w < -0.3333333;
        float away = 0.5 - 0.5 * X.w;
        vShine *= exp(-uHaze * away) * (1.0 - away * away * away * away);
        vec3 p = X.xyz / (beyond ? max(1.0 - X.w, 1e-6) : 1.0 + X.w);
        vec4 q = mat4(mat3(viewMatrix)) * vec4(p, 1.0);
        q.xy += position.xy * size * UNIT * 0.5 * (1.0 + dot(p, p));
        gl_Position = projectionMatrix * q;
        gl_Position.z = 0.5 * (beyond ? gl_Position.w - gl_Position.z : gl_Position.z - gl_Position.w);
        if (dot(vShine, vec3(1.0)) < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      in vec2 vAt;
      in vec3 vShine;
      layout(location = 0) out vec4 fragColor;
      void main() {
        float d = length(vAt);
        ${fragment}
      }`,
  });
}

function quad(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

const MOTES = /* glsl */ `
void place(out vec4 P, out float size, out vec3 shine) {
  vec4 a = inst(0);
  vec4 b = inst(1);
  vec3 right, back;
  groundFrame(a.xyz, right, back);
  float s = b.y;
  float slow = uTime * (0.12 + 0.1 * s);
  vec3 l = vec3(
    sin(slow * 2.1 + s * 91.0) + 0.5 * sin(slow * 5.3 + s * 37.0),
    0.0,
    cos(slow * 1.7 + s * 53.0) + 0.5 * cos(slow * 4.1 + s * 71.0)
  ) * 0.7;
  l.y = 0.28 + a.w * a.w * a.w * 1.6 + 0.22 * sin(slow * 3.7 + s * 17.0);
  vec4 N;
  stand(a.xyz, right, back, l, vec3(0.0, 1.0, 0.0), P, N);
  bool fly = b.z > 0.5;
  float beat = fract(uTime * (0.13 + 0.09 * s) + s * 13.0);
  float blink = smoothstep(0.0, 0.12, beat) * (1.0 - smoothstep(0.3, 0.72, beat));
  float dusk = smoothstep(0.3, 1.0, uNight);
  float sunny = 1.0 - smoothstep(0.35, 0.8, uNight);
  float glint = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * 1.3 + s * 60.0), 3.0);
  float toSun = 0.5 + 0.5 * dot(normalize((uView4 * P).xyz), uLightDir);
  float away = length((uView4 * P).xyz) / UNIT;
  shine = fly ? vec3(2.3, 1.75, 0.34) * blink * dusk
              : vec3(1.0, 0.86, 0.5) * 0.75 * glint * sunny * toSun * toSun;
  size = fly ? max(0.05, 2.7 * uPixel * away) : max(0.011, 1.1 * uPixel * away);
  float clear = clearOfEye(P);
  size *= clear;
  shine *= clear;
}
`;

const FLUTTER = /* glsl */ `
in vec3 color;
in float aWing;
${INSTANCE}
void place(out vec3 g, out vec4 P, out vec4 N, out vec4 tint, out float height, out float glow) {
  vec4 a = inst(0);
  vec4 b = inst(1);
  g = a.xyz;
  vec3 right, back;
  groundFrame(g, right, back);
  float s = b.y;
  float t = uTime * (0.32 + 0.2 * s) + s * 100.0;
  vec3 way = vec3(sin(t) + 0.45 * sin(t * 2.7 + 1.0), 0.0, cos(t * 0.83) + 0.4 * sin(t * 2.3));
  vec2 dir = vec2(cos(t) + 1.215 * cos(t * 2.7 + 1.0), -0.83 * sin(t * 0.83) + 0.92 * cos(t * 2.3));
  dir /= max(length(dir), 1e-3);
  way.y = 0.42 + 0.17 * sin(t * 3.1 + s * 9.0) + 0.05 * sin(t * 11.0);
  float flap = 0.35 + 1.0 * sin(uTime * (13.0 + 6.0 * s) + s * 40.0) * (0.55 + 0.45 * sin(t * 2.0));
  float out_ = abs(position.x);
  vec3 l = vec3(aWing * out_ * cos(flap), out_ * sin(flap) + position.y, position.z);
  vec3 n = vec3(-aWing * sin(flap) * 0.6, 1.0, 0.0);
  l *= b.x * (1.0 - smoothstep(0.3, 0.7, uNight));
  l.xz = vec2(l.x * -dir.y - l.z * dir.x, l.x * dir.x - l.z * dir.y);
  way.xz *= 0.8;
  stand(g, right, back, way, n, P, N);
  l = way + l * clearOfEye(P);
  height = l.y;
  stand(g, right, back, l, normalize(n), P, N);
  vec3 own = fract(b.z * vec3(1.0, 256.0, 65536.0)) * 256.0 / 255.0 * 2.0;
  tint = vec4(aWing == 0.0 ? color : color * own, 0.62);
  glow = aWing == 0.0 ? 0.0 : 1.0;
}
`;

const PETALS = /* glsl */ `
${INSTANCE}
void place(out vec3 g, out vec4 P, out vec4 N, out vec4 tint, out float height, out float glow) {
  vec4 a = inst(0);
  vec4 b = inst(1);
  g = a.xyz;
  vec3 right, back;
  groundFrame(g, right, back);
  float s = b.y;
  bool lying = b.z > 0.5;
  float fall = fract(uTime * (0.05 + 0.03 * s) + s * 31.0);
  float k = uTime * (1.2 + s) + s * 50.0;
  vec3 spin = lying ? vec3(0.1, s * 40.0, 0.1) : vec3(k, k * 0.7, k * 1.3);
  vec3 q = position * 0.034 * b.x;
  q.yz = vec2(q.y * cos(spin.x) - q.z * sin(spin.x), q.y * sin(spin.x) + q.z * cos(spin.x));
  q.xz = vec2(q.x * cos(spin.y) - q.z * sin(spin.y), q.x * sin(spin.y) + q.z * cos(spin.y));
  vec3 n = vec3(0.0, 1.0, 0.0);
  float grow = lying ? 1.0 : smoothstep(0.0, 0.05, fall) * (1.0 - smoothstep(0.94, 1.0, fall));
  vec3 at = lying ? vec3(0.0, 0.065 + 0.06 * s, 0.0)
                  : vec3(1.5 * fall + 0.22 * sin(k * 0.9), 2.05 * (1.0 - fall) + 0.05, 1.1 * fall + 0.22 * cos(k * 0.8));
  height = 1.0;
  stand(g, right, back, at, n, P, N);
  if (!lying) grow *= clearOfEye(P);
  stand(g, right, back, at + q * grow, n, P, N);
  tint = vec4(mix(vec3(0.86, 0.36, 0.48), vec3(1.0, 0.78, 0.8), fract(s * 7.0)), 0.6);
  glow = 0.2;
}
`;

const BIRDS = /* glsl */ `
in vec3 color;
in float aWing;
${INSTANCE}
void place(out vec3 g, out vec4 P, out vec4 N, out vec4 tint, out float height, out float glow) {
  vec4 a = inst(0);
  vec4 b = inst(1);
  float s = b.y;
  float t = uTime * 0.045 - a.x + 0.35;
  vec3 e1 = normalize(vec3(0.25, 0.92, -0.3));
  vec3 e2 = normalize(cross(e1, normalize(vec3(0.62, 0.35, 0.7))));
  vec3 e3 = cross(e1, e2);
  g = normalize((e1 * cos(t) + e2 * sin(t)) + e3 * (a.y + 0.012 * sin(uTime * 0.5 + s * 20.0)));
  vec3 fwd = normalize(-e1 * sin(t) + e2 * cos(t));
  vec3 side = cross(fwd, g);
  float beat = uTime * (4.2 + s) + s * 30.0;
  float glide = smoothstep(-0.2, 0.5, sin(uTime * 0.35 + a.x * 9.0 + s));
  float flap = mix(0.16, 0.62 * sin(beat), glide);
  float out_ = abs(position.x);
  float inner = min(out_, 0.42);
  float outer = max(out_ - 0.42, 0.0);
  float droop = flap * 0.55 - 0.2;
  vec3 l = vec3(
    aWing * (inner * cos(flap) + outer * cos(droop)),
    inner * sin(flap) + outer * sin(droop) + position.y + 0.05 * sin(beat + 2.6) * glide,
    position.z
  ) * b.x * (1.0 - smoothstep(0.6, 0.9, uNight));
  height = 3.7 + a.z + 0.3 * sin(uTime * 0.2 + s * 6.0);
  vec3 n = normalize(vec3(-aWing * sin(flap), 1.0, 0.0));
  vec3 middle = vec3(0.0, height, 0.0);
  stand(g, side, -fwd, middle, n, P, N);
  stand(g, side, -fwd, middle + l * clearOfEye(P), n, P, N);
  tint = vec4(color, 0.7);
  glow = aWing == 0.0 ? 0.0 : 0.6;
}
`;

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

function winged(build: (s: Sprout, wing: (side: number) => void) => void): BufferGeometry {
  const s = new Sprout();
  const sides: Array<[number, number]> = [];
  build(s, (side) => sides.push([s.build().attributes.position?.count ?? 0, side]));
  const g = s.build();
  const count = g.attributes.position.count;
  const wing = new Float32Array(count);
  sides.forEach(([from, side], i) => wing.fill(side, from, sides[i + 1]?.[0] ?? count));
  g.setAttribute('aWing', new BufferAttribute(wing, 1));
  return g;
}

function butterfly(): BufferGeometry {
  const up = v(0, 1, 0);
  const ink = linear(0x2a2220);
  return winged((s, wing) => {
    wing(0);
    const body = [v(0, 0.006, 0.05), v(0.006, 0, 0), v(-0.006, 0, 0), v(0, 0.004, -0.045)].map((p) => s.vertex(p, up, ink, 0));
    s.face(body[0], body[1], body[3], body[2]);
    for (const side of [1, -1]) {
      wing(side);
      const at = (x: number, z: number, k: number) => s.vertex(v(x, 0, z), up, k ? dim([1, 1, 1], k) : [0.05, 0.04, 0.04], 0);
      const hub = at(0.004, 0, 0.75);
      const fore = [at(0.02, -0.05, 0.9), at(0.075, -0.082, 0), at(0.1, -0.05, 0), at(0.078, -0.008, 0.95), at(0.03, 0.004, 1)];
      s.face(hub, ...fore);
      const hind = [at(0.03, 0.004, 0.9), at(0.066, 0.012, 1), at(0.068, 0.045, 0), at(0.04, 0.068, 0), at(0.01, 0.04, 0.85)];
      s.face(hub, ...hind);
    }
  });
}

function bird(): BufferGeometry {
  const up = v(0, 1, 0);
  const white = linear(0xfbf6ea);
  const grey = linear(0xb9b4ae);
  const ink = linear(0x2d2c33);
  const beak = linear(0xe89a3c);
  return winged((s, wing) => {
    wing(0);
    const rings = [
      [-0.5, 0.004, beak],
      [-0.4, 0.02, beak],
      [-0.36, 0.045, white],
      [-0.28, 0.05, white],
      [-0.2, 0.035, white],
      [0, 0.085, white],
      [0.2, 0.06, white],
      [0.42, 0.02, grey],
    ] as const;
    let last: number[] = [];
    for (const [z, r, c] of rings) {
      const ring = [0, 1, 2, 3, 4].map((k) => {
        const a = (k / 5) * 6.2832;
        const n = v(Math.cos(a), Math.sin(a), 0);
        return s.vertex(v(n.x * r, n.y * r, z), n, c, 0);
      });
      if (last.length) for (let k = 0; k < 5; k++) s.face(last[k], last[(k + 1) % 5], ring[(k + 1) % 5], ring[k]);
      last = ring;
    }
    for (const side of [1, -1]) {
      wing(side);
      const row = (x: number, front: number, rear: number, c: [number, number, number]) => [
        s.vertex(v(x, 0, front), up, white, 0),
        s.vertex(v(x, 0, rear), up, c, 0),
      ];
      const rows = [row(0.03, -0.12, 0.13, white), row(0.22, -0.16, 0.12, grey), row(0.42, -0.17, 0.1, grey), row(0.62, -0.1, 0.08, ink), row(0.86, 0.06, 0.12, ink)];
      for (let i = 1; i < rows.length; i++) s.face(rows[i - 1][0], rows[i][0], rows[i][1], rows[i - 1][1]);
    }
  });
}

export interface LifeSites {
  drifts: Vector3[];
  cherries: Array<[Vector3, number]>;
  share: number;
}

const WINGS = [0xffa02e, 0xfff6dc, 0x7fb4ff, 0xffd84a, 0xf58ab0];

export function buildLife(world: HyperWorld, at: LifeSites, pack: (r: number, g: number, b: number) => number): void {
  const r = rng(0x11fe);
  const near = (g: Vector3, spread: number, up = new Vector3()) => {
    up.set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(spread * 0.2);
    return up.add(g).normalize();
  };

  const motes = new Instances();
  const flies = Math.round(620 * at.share);
  const total = Math.round(5200 * at.share);
  for (let i = 0; i < total; i++) {
    const g = i < flies * 0.7
      ? near(at.drifts[Math.floor(r() * at.drifts.length)], 4)
      : near(groundPoint(r() * 62.8, (r() - 0.5) * 16), 1);
    motes.add(g, r(), 1, r(), i < flies ? 1 : 0);
  }
  const moteMesh = addMesh(
    world,
    instanced(quad(), everyId(total)),
    glowMaterial(world, MOTES, 'float a = exp(-7.0 * d * d) + 1.6 * exp(-60.0 * d * d); fragColor = vec4(vShine * max(a - 0.004, 0.0), 1.0);', motes),
    20,
  );
  (moteMesh.geometry as ReturnType<typeof instanced>).instanceCount = total;

  const lit = (place: string, instances: Instances, geometry: BufferGeometry, order: number) => {
    const material = floraMaterial(world.shared, {
      place,
      receiveShadow: false,
      uniforms: { uInst: { value: instances.texture() } },
    });
    const mesh = addMesh(world, instanced(geometry, everyId(instances.count)), material, order);
    (mesh.geometry as ReturnType<typeof instanced>).instanceCount = instances.count;
  };

  const wings = new Instances();
  for (let i = 0; i < 110 * at.share; i++) {
    const c = linear(WINGS[Math.floor(r() * WINGS.length)]);
    wings.add(near(at.drifts[i % at.drifts.length], 1.4), 0, 0.6 + 0.35 * r(), r(), pack(...c));
  }
  lit(FLUTTER, wings, butterfly(), 2.6);

  const petals = new Instances();
  for (const [g, scale] of at.cherries) {
    for (let i = 0; i < 120 * at.share; i++) {
      const lying = i % 3 !== 0;
      const here = near(g, lying ? 3.4 : 2.4);
      petals.add(here, 0, 0.8 + 0.5 * r() * scale, r(), lying ? 1 : 0);
    }
  }
  const petal = new BufferGeometry();
  petal.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, -1, 0.62, 0.12, -0.1, 0, 0.05, 1, -0.62, 0.12, -0.1]), 3));
  petal.setIndex([0, 1, 2, 0, 2, 3]);
  lit(PETALS, petals, petal, 2.7);

  const flock = new Instances();
  const spot = new Vector3();
  for (let i = 0; i < 17; i++) {
    const rank = Math.ceil(i / 2);
    const side = i % 2 ? 1 : -1;
    spot.set(rank * 0.05 + r() * 0.02, side * rank * 0.042 + (r() - 0.5) * 0.03, (r() - 0.5) * 0.5);
    flock.add(spot, 0, 0.42 + 0.1 * r(), r());
  }
  lit(BIRDS, flock, bird(), 0.5);
}
