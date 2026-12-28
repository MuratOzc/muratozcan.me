import {
  DoubleSide,
  FrontSide,
  GLSL3,
  Matrix4,
  ShaderMaterial,
  Vector2,
  Vector3,
  type IUniform,
  type Texture,
} from 'three';
import {
  SHADOW_LAYER,
  createHyperMaterials,
  createObjectUniforms,
  type HyperMaterial,
  type HyperWorld,
  type SharedUniforms,
} from '../../engine';
import { NOISE_SIZE, noiseTexture } from '../../engine/noise';
import { HYPER_COMMON, HYPER_DEPTH_FRAGMENT, NOISE } from '../../engine/shaders/hyperCore';

export { SHADOW_LAYER };

export const floraUniforms = {
  uView4: { value: new Matrix4() },
  uFoot: { value: new Vector3(0, 1, 0) },
  uPixel: { value: 0.0016 },
  uDensity: { value: 1 },
  /** Of the plants that thin out, how many stand. */
  uShare: { value: 1 },
  uMask: { value: null as Texture | null },
  uField: { value: null as Texture | null },
};

export const CELLS = 16;

export const FLORA_LIB = /* glsl */ `
uniform mat4 uView4;
uniform vec3 uFoot;
uniform float uPixel;
uniform float uDensity;
uniform highp sampler2DArray uMask;
uniform highp sampler2DArray uField;

const float UNIT = 0.1;
const float CELLS = ${CELLS}.0;

vec3 hash3(float n) {
  return fract(sin(vec3(n, n + 1.7, n + 3.1)) * vec3(43758.5453, 22578.1459, 19642.3490));
}

vec3 onFace(float face, vec2 st) {
  vec2 t = tan(st * 0.78539816);
  float s = mod(face, 2.0) < 0.5 ? 1.0 : -1.0;
  vec3 g = face < 1.5 ? vec3(s, t) : face < 3.5 ? vec3(t.y, s, t.x) : vec3(t, s);
  return normalize(g);
}

vec3 faceUv(vec3 g) {
  vec3 a = abs(g);
  vec2 st;
  float face;
  if (a.x >= a.y && a.x >= a.z) { face = g.x > 0.0 ? 0.0 : 1.0; st = g.yz / a.x; }
  else if (a.y >= a.z) { face = g.y > 0.0 ? 2.0 : 3.0; st = g.zx / a.y; }
  else { face = g.z > 0.0 ? 4.0 : 5.0; st = g.xy / a.z; }
  return vec3(0.5 + atan(st) * 0.63661977, face);
}

// Has to match groundFrame in s3.ts.
void groundFrame(vec3 g, out vec3 right, out vec3 back) {
  back = normalize(vec3(0.0, -g.z, g.y) + vec3(0.0, 0.0, 1e-6));
  right = cross(g, back);
}

// 0 to 1: whatever flies has shrunk to nothing before it can reach the eye. Take it at the middle
// of the thing, never at a vertex, or the near corners go without the far ones.
float clearOfEye(vec4 middle) {
  vec4 X = uView4 * middle;
  return X.w < 0.0 ? 1.0 : smoothstep(0.6, 1.7, length(X.xyz) / UNIT);
}

vec2 windAt(vec3 g) {
  float gust = vnoise(g * 5.0 + vec3(uTime * 0.21, 0.0, uTime * 0.14));
  float ripple = sin(uTime * 1.7 + dot(g, vec3(61.0, 47.0, 53.0)));
  return vec2(0.8, 0.6) * (gust * 1.2 - 0.15 + 0.22 * ripple);
}

void stand(vec3 g, vec3 right, vec3 back, vec3 l, vec3 n, out vec4 P, out vec4 N) {
  vec3 d = normalize(g + (right * l.x + back * l.z) * UNIT);
  float h = l.y * UNIT;
  P = vec4(cos(h) * d.x, sin(h), cos(h) * d.z, cos(h) * d.y);
  vec3 t = right * n.x + back * n.z - d * (sin(h) * n.y);
  N = vec4(t.x, cos(h) * n.y, t.z, t.y);
}

`;

const INSTANCES = /* glsl */ `
in float aId;
uniform highp sampler2D uInst;
vec4 inst(int k) {
  int i = int(aId + 0.5) * 2 + k;
  return texelFetch(uInst, ivec2(i & 255, i >> 8), 0);
}
`;

export const PLANT = /* glsl */ `
in vec3 color;
// x: how far the wind carries it, in units. y: how much it flutters and lets light through. z: how much of the instance's own colour it takes.
in vec3 aFlex;
uniform float uAmbientPlant;
uniform float uShare;
uniform float uThins;
${INSTANCES}
void place(out vec3 g, out vec4 P, out vec4 N, out vec4 tint, out float height, out float glow) {
  vec4 a = inst(0);
  vec4 b = inst(1);
  g = a.xyz;
  vec3 right, back;
  groundFrame(g, right, back);
  float cy = cos(a.w);
  float sy = sin(a.w);
  vec3 l = position * b.x * mix(1.0, smoothstep(0.0, 0.1, uShare - b.y), uThins);
  l.xz = vec2(l.x * cy + l.z * sy, l.z * cy - l.x * sy);
  vec3 n = normal;
  n.xz = vec2(n.x * cy + n.z * sy, n.z * cy - n.x * sy);
  l.xz += windAt(g) * aFlex.x;
  l += aFlex.y * 0.014 * sin(uTime * vec3(2.3, 2.9, 2.6) + position.yzx * 5.0 + b.y * 40.0);
  height = l.y;
  stand(g, right, back, l, n, P, N);
  vec3 own = fract(b.z * vec3(1.0, 256.0, 65536.0)) * 256.0 / 255.0;
  tint = vec4(color * mix(vec3(1.0), own * 2.0, aFlex.z) * (0.9 + 0.2 * b.y), uAmbientPlant);
  glow = aFlex.y;
}
`;

const NOISY = { USE_NOISE: '1', NOISE_TEXEL: (1 / NOISE_SIZE).toFixed(8) };

function mainBody(place: string): string {
  return /* glsl */ `
${place}
void main() {
  vec3 g;
  vec4 P, N, tint;
  float height, glow;
  place(g, P, N, tint, height, glow);
  vec4 X = uView4 * P;
  vec4 M = uView4 * N;
  // One draw covers both hemispheres: a whole plant goes by where its root is, at the edge of the near pass (w_dot = 2).
  bool beyond = dot(vec4(uView4[0].w, uView4[1].w, uView4[2].w, uView4[3].w), vec4(g.x, 0.0, g.z, g.y)) < -0.3333333;
  vec3 p = X.xyz / max(1.0 + X.w, 1e-6);
  vec3 n = normalize(M.xyz - p * M.w);
  float w_dot = (1.0 - X.w) / max(1.0 + X.w, 1e-6);
  float against = max(dot(normalize(X.xyz), uLightDir), 0.0);
  tint.rgb *= 1.0 + glow * (0.2 + 1.0 * against * against);
  vTint = tint;
  vUv = vec2(0.0);
  vView.w = height;
  vWDot = w_dot;
`;
}

function swap(source: string, from: string | RegExp, to: string): string {
  const out = source.replace(from, () => to);
  if (out === source) throw new Error(`flora: ${from} is gone from the engine's vertex shader`);
  return out;
}

export interface FloraMaterialOptions {
  place?: string;
  ambient?: number;
  doubleSided?: boolean;
  receiveShadow?: boolean;
  translucent?: boolean;
  uniforms?: Record<string, IUniform>;
}

export function floraMaterial(shared: SharedUniforms, opts: FloraMaterialOptions = {}): HyperMaterial {
  const mat = createHyperMaterials(shared, createObjectUniforms(), {
    color: 0xffffff,
    ambient: 1,
    receiveShadow: opts.receiveShadow,
  })[0];
  delete mat.defines.BOTTOM_HEMISPHERE;
  let v = mat.vertexShader;
  v = swap(v, /void main\(\) \{[\s\S]*?vWDot = w_dot;/, mainBody(opts.place ?? PLANT));
  v = swap(v, 'vNormal = n;', 'if (beyond) p /= max(w_dot, 1e-6);\n  vNormal = n;');
  v = v.replace(/\}\s*$/, '  gl_Position.z = 0.5 * (beyond ? gl_Position.w - gl_Position.z : gl_Position.z - gl_Position.w);\n}\n');
  mat.vertexShader = swap(v, 'in vec4 aTint;', FLORA_LIB);
  Object.assign(mat.defines, NOISY);
  if (opts.translucent) mat.defines.USE_SWAY = '1';
  Object.assign(mat.uniforms, floraUniforms, { uNoise: { value: noiseTexture() } }, { uAmbientPlant: { value: opts.ambient ?? 0.5 } }, opts.uniforms);
  mat.side = opts.doubleSided === false ? FrontSide : DoubleSide;
  return mat;
}

export function floraDepthMaterial(shared: SharedUniforms, opts: FloraMaterialOptions = {}): ShaderMaterial {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    defines: { ...NOISY },
    uniforms: { ...floraUniforms, uNoise: { value: noiseTexture() }, uAmbientPlant: { value: 0.5 }, ...opts.uniforms },
    uniformsGroups: [shared.block],
    side: DoubleSide,
    vertexShader: /* glsl */ `${HYPER_COMMON}${NOISE}${FLORA_LIB}
      out vec2 vUv;
      out float vWDot;
      ${opts.place ?? PLANT}
      void main() {
        vec3 g;
        vec4 P, N, tint;
        float height, glow;
        place(g, P, N, tint, height, glow);
        vec4 X = uView4 * P;
        vec3 p = X.xyz / max(1.0 + X.w, 1e-6);
        vUv = vec2(0.0);
        vWDot = dot(p, p);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: HYPER_COMMON + HYPER_DEPTH_FRAGMENT,
  });
}

const planes = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
const size = new Vector2();

export class Viewer {
  private readonly sides = new Float64Array(16);
  private readonly row = new Float64Array(4);
  distance = 0;

  update(world: HyperWorld, matrix: Matrix4): void {
    floraUniforms.uView4.value.copy(matrix);
    const e = matrix.elements;
    for (let c = 0; c < 4; c++) this.row[c] = e[c * 4 + 3];
    const foot = floraUniforms.uFoot.value.set(e[3], e[15], e[11]);
    if (foot.lengthSq() < 1e-6) foot.set(0, 1, 0);
    foot.normalize();

    const camera = world.camera;
    const t = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
    const at = t * camera.aspect;
    planes[0].set(1, 0, -at);
    planes[1].set(-1, 0, -at);
    planes[2].set(0, 1, -t);
    planes[3].set(0, -1, -t);
    for (let i = 0; i < 4; i++) {
      const n = planes[i].normalize().applyQuaternion(camera.quaternion);
      for (let c = 0; c < 4; c++) {
        this.sides[i * 4 + c] = n.x * e[c * 4] + n.y * e[c * 4 + 1] + n.z * e[c * 4 + 2];
      }
    }
    floraUniforms.uPixel.value = (2 * t) / Math.max(1, world.renderer.getDrawingBufferSize(size).y);
  }

  sees(x: number, y: number, z: number, w: number, radius: number): boolean {
    const r = this.row;
    this.distance = Math.acos(Math.max(-1, Math.min(1, r[0] * x + r[1] * y + r[2] * z + r[3] * w)));
    const s = this.sides;
    const slack = -(Math.sin(Math.min(radius, 1.57)) + 0.02);
    for (let i = 0; i < 16; i += 4) {
      if (s[i] * x + s[i + 1] * y + s[i + 2] * z + s[i + 3] * w < slack) return false;
    }
    return true;
  }
}
