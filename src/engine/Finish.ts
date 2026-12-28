import {
  Camera,
  CustomBlending,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoBlending,
  NoColorSpace,
  OneFactor,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three';

const VERTEX = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const DOWN = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uTexel;
uniform float uFirst;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;

vec3 tap(vec2 at) {
  vec3 c = min(texture(uMap, vUv + at * uTexel).rgb, vec3(8.0));
  if (uFirst < 0.5) return c;
  float peak = max(c.r, max(c.g, c.b));
  float over = max(peak - 1.25, 0.0);
  // Weighted down by brightness, or one bright pixel flickers as a whole bloom.
  return c * (over / (peak + 1e-4)) / (1.0 + 0.4 * over);
}

void main() {
  vec3 sum = 4.0 * tap(vec2(0.0));
  sum += tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
  fragColor = vec4(sum / 8.0, 1.0);
}
`;

const UP = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uTexel;
uniform float uGain;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;

void main() {
  vec3 sum = vec3(0.0);
  sum += texture(uMap, vUv + uTexel * vec2(-2.0, 0.0)).rgb + texture(uMap, vUv + uTexel * vec2(2.0, 0.0)).rgb;
  sum += texture(uMap, vUv + uTexel * vec2(0.0, -2.0)).rgb + texture(uMap, vUv + uTexel * vec2(0.0, 2.0)).rgb;
  sum += 2.0 * texture(uMap, vUv + uTexel * vec2(-1.0, 1.0)).rgb + 2.0 * texture(uMap, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  sum += 2.0 * texture(uMap, vUv + uTexel * vec2(-1.0, -1.0)).rgb + 2.0 * texture(uMap, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  fragColor = vec4(sum / 12.0 * uGain, 1.0);
}
`;

const FINAL = /* glsl */ `
uniform sampler2D uView;
uniform sampler2D uBloom;
uniform float uBloomGain;
uniform float uSmooth;
uniform float uVignette;
uniform float uSaturation;
uniform vec3 uShadowTone;
uniform vec3 uLightTone;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;

vec3 film(vec3 c) {
  const float knee = 0.6;
  vec3 over = max(c - knee, 0.0) / (1.0 - knee);
  return min(c, knee) + (1.0 - knee) * (1.0 - exp(-over));
}

float grain(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float luma(vec3 c) {
  float l = dot(c, vec3(0.3, 0.58, 0.12));
  return l / (1.0 + l);
}

// Blends along an edge, for the levels that have no multisampling.
vec3 smoothed(vec3 c) {
  vec2 t = 1.0 / vec2(textureSize(uView, 0));
  float nw = luma(texture(uView, vUv + t * vec2(-0.5, 0.5)).rgb);
  float ne = luma(texture(uView, vUv + t * vec2(0.5, 0.5)).rgb);
  float sw = luma(texture(uView, vUv + t * vec2(-0.5, -0.5)).rgb);
  float se = luma(texture(uView, vUv + t * vec2(0.5, -0.5)).rgb);
  float low = min(min(nw, ne), min(sw, se));
  float high = max(max(nw, ne), max(sw, se));
  if (high - low < max(0.02, 0.08 * high)) return c;
  vec2 dir = vec2(sw + se - nw - ne, nw + sw - ne - se);
  dir /= max(min(abs(dir.x), abs(dir.y)) + 0.03 * (nw + ne + sw + se), 1e-4);
  dir = clamp(dir, -4.0, 4.0) * t;
  vec3 near = 0.5 * (texture(uView, vUv - dir / 6.0).rgb + texture(uView, vUv + dir / 6.0).rgb);
  vec3 wide = 0.5 * near + 0.25 * (texture(uView, vUv - dir * 0.5).rgb + texture(uView, vUv + dir * 0.5).rgb);
  float l = luma(wide);
  return l < low || l > high ? near : wide;
}

void main() {
  vec3 c = texture(uView, vUv).rgb;
  if (uSmooth > 0.0) c = smoothed(c);
  if (uBloomGain > 0.0) c += uBloomGain * texture(uBloom, vUv).rgb;
  float peak = max(c.r, max(c.g, c.b));
  c = mix(c, vec3(peak), 0.45 * smoothstep(1.4, 5.0, peak));
  vec2 q = vUv - 0.5;
  c *= 1.0 - uVignette * smoothstep(0.12, 0.62, dot(q, q));
  c = film(c);
  float grey = dot(c, vec3(0.3, 0.58, 0.12));
  c = mix(vec3(grey), c, uSaturation);
  c *= mix(uShadowTone, uLightTone, smoothstep(0.05, 0.75, grey));
  // A code value of noise, or the sky's gradients band in eight bits.
  fragColor = vec4(c + (grain(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`;

const LEVELS = 6;

export interface Grade {
  vignette: number;
  saturation: number;
  shadowTone: [number, number, number];
  lightTone: [number, number, number];
  bloom: number;
}

function pass(fragmentShader: string, uniforms: ShaderMaterial['uniforms']): ShaderMaterial {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    uniforms,
    vertexShader: VERTEX,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
  });
}

export class Finish {
  bloom = true;
  smooth = false;

  private scene = new Scene();
  private camera = new Camera();
  private quad = new Mesh(new PlaneGeometry(2, 2));
  private levels: WebGLRenderTarget[] = [];
  private gain = 0.5;
  private down = pass(DOWN, {
    uMap: { value: null },
    uTexel: { value: new Vector2() },
    uFirst: { value: 0 },
  });
  private up = pass(UP, {
    uMap: { value: null },
    uTexel: { value: new Vector2() },
    uGain: { value: 0.85 },
  });
  private final = pass(FINAL, {
    uView: { value: null },
    uBloom: { value: null },
    uBloomGain: { value: 0 },
    uSmooth: { value: 0 },
    uVignette: { value: 0 },
    uSaturation: { value: 1 },
    uShadowTone: { value: new Vector3(1, 1, 1) },
    uLightTone: { value: new Vector3(1, 1, 1) },
  });

  constructor(private readonly renderer: WebGLRenderer, private readonly hdr: boolean) {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.up.blending = CustomBlending;
    this.up.blendSrc = OneFactor;
    this.up.blendDst = OneFactor;
    if (!hdr) return;
    for (let i = 0; i < LEVELS; i++) {
      const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
      target.texture.colorSpace = NoColorSpace;
      target.texture.minFilter = LinearFilter;
      target.texture.magFilter = LinearFilter;
      this.levels.push(target);
    }
  }

  setGrade(g: Grade): void {
    const u = this.final.uniforms;
    u.uVignette.value = g.vignette;
    u.uSaturation.value = g.saturation;
    u.uShadowTone.value.fromArray(g.shadowTone);
    u.uLightTone.value.fromArray(g.lightTone);
    this.gain = g.bloom;
  }

  setSize(width: number, height: number): void {
    for (const level of this.levels) {
      width = Math.max(1, width >> 1);
      height = Math.max(1, height >> 1);
      level.setSize(width, height);
    }
  }

  render(view: Texture, width: number, height: number): void {
    const r = this.renderer;
    const blooms = this.bloom && this.hdr;
    const cleared = r.autoClear;
    r.autoClear = false;
    if (blooms) {
      let source = view;
      let w = width;
      let h = height;
      for (let i = 0; i < LEVELS; i++) {
        this.down.uniforms.uMap.value = source;
        this.down.uniforms.uTexel.value.set(1 / w, 1 / h);
        this.down.uniforms.uFirst.value = i === 0 ? 1 : 0;
        this.draw(this.down, this.levels[i]);
        ({ texture: source, width: w, height: h } = this.levels[i]);
      }
      for (let i = LEVELS - 1; i > 0; i--) {
        const from = this.levels[i];
        this.up.uniforms.uMap.value = from.texture;
        this.up.uniforms.uTexel.value.set(0.5 / from.width, 0.5 / from.height);
        this.draw(this.up, this.levels[i - 1]);
      }
    }
    const u = this.final.uniforms;
    u.uView.value = view;
    u.uBloom.value = blooms ? this.levels[0].texture : view;
    u.uSmooth.value = this.smooth ? 1 : 0;
    u.uBloomGain.value = blooms ? this.gain : 0;
    this.draw(this.final, null);
    r.autoClear = cleared;
  }

  private draw(material: ShaderMaterial, target: WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }
}
