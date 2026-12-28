import {
  DataTexture,
  DynamicDrawUsage,
  FloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NearestFilter,
  RGBAFormat,
  Sphere,
  WebGLRenderTarget,
  type BufferGeometry,
  type Material,
  type Vector3,
} from 'three';
import { HM, type HyperWorld } from '../../engine';
import { SHADOW_LAYER, floraDepthMaterial, floraMaterial, floraUniforms, type FloraMaterialOptions, type Viewer } from './material';

/** Eight floats an instance: ground point, yaw; scale, seed, packed colour, spare. */
export class Instances {
  readonly data: number[] = [];

  add(g: Vector3, yaw: number, scale: number, seed: number, colour = 0.5, spare = 0): void {
    this.data.push(g.x, g.y, g.z, yaw, scale, seed, colour, spare);
  }

  get count(): number {
    return this.data.length / 8;
  }

  texture(): DataTexture {
    const rows = Math.max(1, Math.ceil(this.data.length / 4 / 256));
    const array = new Float32Array(256 * rows * 4);
    array.set(this.data);
    const t = new DataTexture(array, 256, rows, RGBAFormat, FloatType);
    t.minFilter = t.magFilter = NearestFilter;
    t.needsUpdate = true;
    return t;
  }
}

/** Three 8-bit channels in one float, each at half its value so that instances can also brighten. */
export function packColour(r: number, g: number, b: number): number {
  const q = (v: number) => Math.max(0, Math.min(254, Math.round(v * 127.5)));
  return (q(r) * 65536 + q(g) * 256 + q(b)) / 16777216;
}

export function instanced(source: BufferGeometry, ids: InstancedBufferAttribute): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  for (const name of Object.keys(source.attributes)) g.setAttribute(name, source.attributes[name]);
  g.setIndex(source.index);
  g.setAttribute('aId', ids);
  g.instanceCount = 0;
  g.boundingSphere = new Sphere();
  return g;
}

export class IdList {
  readonly attribute: InstancedBufferAttribute;
  count = 0;
  private last = '';

  constructor(capacity: number) {
    this.attribute = new InstancedBufferAttribute(new Uint16Array(capacity), 1);
    this.attribute.setUsage(DynamicDrawUsage);
  }

  push(id: number): void {
    this.attribute.array[this.count++] = id;
  }

  send(): void {
    const array = this.attribute.array;
    let h = this.count;
    for (let i = 0; i < this.count; i++) h = (Math.imul(h, 31) + array[i]) | 0;
    const key = `${this.count}/${h}`;
    if (key === this.last) return;
    this.last = key;
    this.attribute.clearUpdateRanges();
    this.attribute.addUpdateRange(0, this.count);
    this.attribute.needsUpdate = this.count > 0;
  }
}

export interface Lod {
  /** A function is called some time after the curtain is up; the next level stands in until then. */
  geometry: BufferGeometry | (() => BufferGeometry);
  /** Authored units, viewer to plant, at full detail. */
  upTo: number;
}

const growing: Array<() => void> = [];

export function growNext(): void {
  growing.shift()?.();
}

/** Starts the compiler now, alongside everything else, instead of in the first frame. */
export function compileAll(world: HyperWorld): void {
  // Any target will do, but there has to be one: a program made for the canvas is a different program.
  const target = new WebGLRenderTarget(1, 1);
  world.renderer.setRenderTarget(target);
  const seen = new Set<unknown>();
  for (const mesh of floraMeshes) {
    if (seen.has(mesh.material)) continue;
    seen.add(mesh.material);
    world.renderer.compile(mesh, world.camera, world.scene);
  }
  world.renderer.setRenderTarget(null);
  target.dispose();
}

export interface SwarmOptions extends FloraMaterialOptions {
  casts?: boolean;
  /** Seeds run 0 to 1; those above the shared uShare shrink away. */
  thins?: boolean;
  radius: number;
  middle: number;
  order?: number;
}

const floraMeshes: Mesh[] = [];

export function addMesh(world: HyperWorld, geometry: BufferGeometry, material: Material, order: number): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = order;
  world.scene.add(mesh);
  floraMeshes.push(mesh);
  return mesh;
}

export class Swarm {
  private readonly lists: IdList[];
  private readonly meshes: Mesh[];
  private readonly casters: IdList | null = null;
  private readonly depth: Mesh | null = null;
  private readonly count: number;
  private finest = 0;

  constructor(
    private readonly world: HyperWorld,
    private readonly instances: Instances,
    private readonly lods: Lod[],
    private readonly opts: SwarmOptions,
  ) {
    this.count = instances.count;
    const uniforms = { ...opts.uniforms, uThins: { value: opts.thins ? 1 : 0 }, uInst: { value: instances.texture() } };
    const material = floraMaterial(world.shared, { ...opts, uniforms });
    const ready = (from: number): BufferGeometry => {
      const g = lods[from].geometry;
      return typeof g === 'function' ? ready(from + 1) : g;
    };
    this.lists = lods.map(() => new IdList(this.count));
    this.meshes = lods.map((_, i) =>
      addMesh(world, instanced(ready(i), this.lists[i].attribute), material, (opts.order ?? 1) + i * 0.1),
    );
    lods.forEach(({ geometry }, i) => {
      if (typeof geometry !== 'function') return;
      this.finest = i + 1;
      growing.push(() => {
        const old = this.meshes[i].geometry;
        this.meshes[i].geometry = instanced(geometry(), this.lists[i].attribute);
        old.dispose();
        this.finest = i;
      });
    });
    if (opts.casts && world.shared.shadowsEnabled) {
      this.casters = new IdList(this.count);
      const geometry = instanced(ready(lods.length - 1), this.casters.attribute);
      this.depth = addMesh(world, geometry, floraDepthMaterial(world.shared, { ...opts, uniforms }), 0);
      this.depth.layers.set(SHADOW_LAYER);
    }
  }

  update(viewer: Viewer, detail: number): void {
    const share = this.opts.thins ? floraUniforms.uShare.value : 1;
    const d = this.instances.data;
    const u = HM.unitScale;
    const { radius, middle } = this.opts;
    for (const list of this.lists) list.count = 0;
    if (this.casters) this.casters.count = 0;
    const throwReach = this.world.quality.shadowMapSize > 0 ? 2 * Math.atan(this.world.quality.shadowExtent) : 0;
    for (let i = 0; i < this.count; i++) {
      const k = i * 8;
      if (d[k + 5] > share) continue;
      const scale = d[k + 4] * u;
      const h = middle * scale;
      const c = Math.cos(h);
      const seen = viewer.sees(d[k] * c, Math.sin(h), d[k + 2] * c, d[k + 1] * c, radius * scale);
      if (this.casters && viewer.distance < throwReach) this.casters.push(i);
      if (!seen) continue;
      // Past the quarter turn things look bigger again, so the far side needs as much detail as the near.
      const at = (viewer.distance < Math.PI / 2 ? viewer.distance : Math.max(0.85, Math.PI - viewer.distance)) / u;
      let lod = this.finest;
      while (lod < this.lods.length - 1 && at > this.lods[lod].upTo * detail) lod++;
      this.lists[lod].push(i);
    }
    this.meshes.forEach((mesh, i) => this.show(mesh, this.lists[i]));
    if (this.depth) this.show(this.depth, this.casters!);
  }

  private show(mesh: Mesh, list: IdList): void {
    list.send();
    (mesh.geometry as InstancedBufferGeometry).instanceCount = list.count;
    mesh.visible = list.count > 0;
  }
}
