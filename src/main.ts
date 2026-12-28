import { BoxGeometry, BufferAttribute, BufferGeometry, Vector3 } from 'three';
import {
  Controls,
  GyroVector,
  HM,
  HyperObject,
  HyperWorld,
  formatSelfTests,
  runSelfTests,
  type HyperMaterialOptions,
} from './engine';
import {
  ANTIPODE_DISTANCE,
  groundYaw,
  placeAlongPath,
  placeOnGround,
  placeOnGroundVec,
  pathYaw,
  units,
  toUnits,
  type Poi,
} from './world/placement';
import { ProximityPanel } from './world/panel';
import { setMuted } from './audio';
import { buildLandmarks } from './world/landmarks';
import { CLEAR_DAY, DAY, setTimeOfDay, updateSky } from './world/sky';
import { Journey } from './world/journey';
import { buildSoundscape } from './world/soundscape';
import { buildFlora } from './world/flora';
import { buildSkeleton } from './world/skeleton';
import { buildStations } from './world/stations';
import { SIGN_FONT_READY, makeTextTexture } from './world/text';
import { done as loadingDone, stage, waitForAssets } from './ui/loading';
import { keepPageInStep } from './ui/page';
import { createInterface } from './ui/interface';
import { attachTouchControls } from './ui/touch';
import { isTouch, onSettingsChange, resolvedTime, settings } from './ui/settings';
import {
  Governor,
  PRESET,
  calibrate,
  currentLevel,
  levelCount,
  onQualityChange,
  setLevel,
  type Cost,
  type Graphics,
} from './quality';

/**
 * An empty world.
 *
 * Ground, sky, a viewer who can walk. Nothing placed on it yet.
 *
 * Scale: unitScale = 0.1, so you author at human scale. A person is 1 unit
 * tall and the world is 62.8 units around — a ~28 second lap. Everything the
 * engine does internally is still in radians; `units()` converts at the
 * authoring boundary.
 *
 * The build is staged behind a loading screen. Everything below the ground
 * tiles is many thousands of synchronous geometry operations, so the boot
 * sequence hands control back to the browser between stages — see ui/loading.
 */

const UNIT_SCALE = 0.1;
/** A person, in authored units. */
const EYE_UNITS = 1;
/** ...and in radians, which is what the engine wants. */
const EYE_HEIGHT = EYE_UNITS * UNIT_SCALE;

// Before the world: without WebGL the next lines throw, and this text is then all there is to read.
keepPageInStep();

const canvas = document.getElementById('view') as HTMLCanvasElement;
const hud = document.getElementById('hud') as HTMLDivElement;
const tests = document.getElementById('tests') as HTMLDivElement;

const world = new HyperWorld({
  canvas,
  curvature: 1,
  unitScale: UNIT_SCALE,
  background: CLEAR_DAY,
  fov: settings().fov,
});
world.setAtmosphere(DAY);
onQualityChange((quality) => world.setQuality(quality));

const pois: Poi[] = [];

/**
 * Put something in the world.
 *
 * `at` is the placement. `yaw` rotates the object about its own up axis, in
 * its local Unit frame — that is an ordinary Three rotation applied before the
 * curved-space lift, so it behaves the way you expect.
 */
export function spawn(
  at: GyroVector,
  geometry: BufferGeometry,
  options: HyperMaterialOptions = {},
  yaw = 0,
): HyperObject {
  const object = new HyperObject(at);
  object.rotation.y = yaw;
  object.addGeometry(world.shared, geometry, options);
  world.add(object);
  return object;
}

/** Attach text to a place, shown when the viewer walks near it. */
export function label(gv: GyroVector, title: string, body: string, radius = 0.25): void {
  // Console-authored labels are monolingual; show the same text in both.
  pois.push({
    id: `poi-${pois.length}`,
    title: { en: title, tr: title },
    body: { en: body, tr: body },
    gv,
    radius,
  });
}

// -------------------------------------------------------------------- ground
// Six faces of a cube inflated onto the 3-sphere — the {4,3} tiling, the only
// way to tile a sphere with squares. All six lie on the SAME great 2-sphere,
// so the surface is seamless; give them different colours or a tile-local
// grid and the cube becomes visible, which is why neither is used here.
//
// Each face must reach Klein 1.0 to cover its 45 degrees, which at
// unitScale 0.1 means 10 authored units from the centre.
//
// THE CUBE IS TILTED, and has to be. Align a cube axis with spawn and its
// opposite face lands on the antipode — which has no Poincare coordinate at
// all, so that one tile can only be placed a hair short of where it belongs.
// A hair is enough: the whole face slides sideways and opens a crack along one
// edge while overlapping the opposite one. Tilting puts all six centres at
// finite distances, so every face sits exactly where the cube says and the
// seams close to machine precision.
const CUBE_TILT_AXIS = new Vector3(1, 0, 1).normalize();
const CUBE_TILT = 0.35;

// FACE_SEGMENTS has to divide evenly by FACE_CHUNKS.
const FACE_SEGMENTS = 96;
const FACE_CHUNKS = 3;

function groundChunk(reach: number, cx: number, cz: number): BufferGeometry {
  const per = FACE_SEGMENTS / FACE_CHUNKS;
  const step = (2 * reach) / FACE_SEGMENTS;
  const side = per + 1;
  const position = new Float32Array(side * side * 3);
  const normal = new Float32Array(side * side * 3);
  const uv = new Float32Array(side * side * 2);
  const index = new Uint16Array(per * per * 6);

  for (let j = 0; j <= per; j++) {
    for (let i = 0; i <= per; i++) {
      const ix = cx * per + i;
      const iz = cz * per + j;
      const v = j * side + i;
      // From the index on the WHOLE face's lattice, never from the chunk's
      // origin: chunks must produce identical bits along a shared edge.
      position[v * 3] = ix * step - reach;
      position[v * 3 + 2] = iz * step - reach;
      normal[v * 3 + 1] = 1;
      uv[v * 2] = ix / FACE_SEGMENTS;
      uv[v * 2 + 1] = 1 - iz / FACE_SEGMENTS;
    }
  }

  let k = 0;
  for (let j = 0; j < per; j++) {
    for (let i = 0; i < per; i++) {
      const a = j * side + i;
      const b = a + side;
      index.set([a, b, a + 1, b, b + 1, a + 1], k);
      k += 6;
    }
  }

  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('normal', new BufferAttribute(normal, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(new BufferAttribute(index, 1));
  return g;
}

function buildGround(): void {
  const FACE_REACH = 1 / UNIT_SCALE;
  const chunks: BufferGeometry[] = [];
  for (let cz = 0; cz < FACE_CHUNKS; cz++) {
    for (let cx = 0; cx < FACE_CHUNKS; cx++) chunks.push(groundChunk(FACE_REACH, cx, cz));
  }

  const axis = (x: number, y: number, z: number) =>
    new Vector3(x, y, z).applyAxisAngle(CUBE_TILT_AXIS, CUBE_TILT);
  const [ex, ey, ez] = [axis(1, 0, 0), axis(0, 1, 0), axis(0, 0, 1)];

  // Each face is a cube axis, paired with one of the other two. The square is
  // four-fold symmetric, so aiming the tile at either neighbouring axis lines
  // its edges up with the cube — which is what makes the seams meet.
  const FACES: Array<[Vector3, Vector3]> = [
    [ex, ey], [ex.clone().negate(), ey],
    [ey, ez], [ey.clone().negate(), ez],
    [ez, ex], [ez.clone().negate(), ex],
  ];

  for (const [normal, reference] of FACES) {
    const at = placeOnGroundVec(normal);
    const yaw = groundYaw(normal, reference);
    for (const chunk of chunks) {
      // Every chunk keeps the FACE's placement: the Unit lift is not linear,
      // so a chunk placed at its own centre would leave the common surface.
      const tile = new HyperObject(at);
      tile.rotation.y = yaw;
      tile.backdrop = true;
      tile.addGeometry(world.shared, chunk, {
        color: 0xffffff,
        ambient: 0.6,
        lawn: true,
        castShadow: false,
      });
      world.add(tile);
    }
  }
}

async function boot(): Promise<void> {

  await stage();
  await Promise.race([SIGN_FONT_READY, new Promise((resolve) => setTimeout(resolve, 600))]);
  buildGround();
  world.compile();

  // ------------------------------------------------------------------- world
  // Structure only: the aisle, the arch, and the portrait far ahead. Detail
  // comes later.
  await stage();
  const skeleton = buildSkeleton(world);
  world.compile();

  await stage();
  const stations = buildStations(world);

  await stage();
  const landmarks = buildLandmarks(world);
  const flora = buildFlora(world);
  world.compile();

  pois.push(...skeleton.pois, ...stations.pois, ...landmarks.pois);
  const panel = new ProximityPanel();

  // ---------------------------------------------------------------- controls
  const controls = new Controls(world, {
    eyeHeight: EYE_HEIGHT,
    // Multiples of eye height per second. A lap takes about 28 seconds.
    speed: 2.25,
  });
  controls.reset();
  const journey = new Journey(world, controls);
  const listen = buildSoundscape(world, controls, journey);
  if (isTouch) {
    attachTouchControls(controls, canvas);
  }

  addEventListener('resize', () => world.resize());
  addEventListener('orientationchange', () => world.resize());

  // ---------------------------------------------------------------- settings
  const ui = createInterface(world, controls, journey, pois);

  setTimeOfDay(resolvedTime(settings()), true);
  updateSky(world, 0);

  const governor = new Governor();
  const timeFrame = (): Cost => {
    const start = performance.now();
    world.render();
    const cpu = performance.now() - start;
    world.finish();
    return { cpu, total: performance.now() - start };
  };
  // Timing frames means nothing before warmUp has compiled the shaders.
  let warm = false;
  let graphics: Graphics | null = null;
  const stillness = matchMedia('(prefers-reduced-motion: reduce)');

  onSettingsChange((s) => {
    controls.fov = s.fov;
    controls.sensitivityScale = s.sensitivity;
    controls.invertLook = s.invertLook;
    controls.headBob = s.headBob && !stillness.matches ? 0.014 : 0;
    setMuted(!s.sound);
    setTimeOfDay(resolvedTime(s));

    if (s.graphics !== graphics) {
      graphics = s.graphics;
      if (graphics !== 'auto') setLevel(PRESET[graphics]);
      else if (warm) calibrate(timeFrame);
      governor.reset();
    }

    hud.hidden = !s.showDetails;
    tests.hidden = !s.showTests;
  });

  // -------------------------------------------------------------- self tests
  const results = runSelfTests();
  const failed = results.filter((r) => !r.pass).length;
  tests.innerHTML =
    `<b class="${failed ? 'fail' : 'pass'}">${results.length - failed}/${results.length} math invariants hold</b>\n` +
    formatSelfTests(results);

  // Console handle for authoring and inspection.
  (window as unknown as Record<string, unknown>).demo = {
    world,
    controls,
    ui,
    pois,
    stations,
    skeleton,
    journey,
    setTimeOfDay,
    GyroVector,
    Vector3,
    HyperObject,
    BoxGeometry,
    spawn,
    label,
    placeOnGround,
    placeAlongPath,
    pathYaw,
    units,
    toUnits,
    ANTIPODE_DISTANCE,
    makeTextTexture,
    /** Quick test box: size, tessellation, placement. */
    box(opts: {
      w?: number; h?: number; d?: number; seg?: number;
      along?: number; lateral?: number;
      bearing?: number; distance?: number;
      color?: number; tanK?: boolean;
    } = {}) {
      const w = opts.w ?? 1, h = opts.h ?? 2, dd = opts.d ?? 1;
      const seg = opts.seg ?? 4;
      const g = new BoxGeometry(w, h, dd, seg, seg, seg);
      g.translate(0, h / 2, 0);
      // Distances are given in authored units and converted here, so the whole
      // console API speaks one scale.
      const at = opts.along !== undefined
        ? placeAlongPath(units(opts.along), units(opts.lateral ?? 0))
        : placeOnGround(opts.bearing ?? 0, units(opts.distance ?? 6));
      const object = new HyperObject(at, opts.tanK ?? true);
      object.addGeometry(world.shared, g, { color: opts.color ?? 0xdd5522, ambient: 0.5 });
      world.add(object);
      return object;
    },
  };

  await stage();
  await waitForAssets();

  // -------------------------------------------------------------------- loop
  let last = performance.now();
  let fps = 0;
  let acc = 0;
  let frames = 0;
  const objectCount =
    skeleton.objects.length + stations.objects.length + landmarks.objects.length;

  function frame(now: number) {
    const started = performance.now();
    const elapsed = (now - last) / 1000;
    const dt = Math.max(0, Math.min(elapsed, 0.1));
    last = now;
    acc += dt;
    frames++;
    if (acc > 0.4) {
      fps = frames / acc;
      acc = 0;
      frames = 0;
    }

    journey.update(dt);
    controls.update(dt);
    listen(dt);
    updateSky(world, dt);
    for (const watcher of stations.watchers) watcher.update(world.worldGV, dt);
    for (const tick of stations.tickers) tick(world.worldGV, dt);
    for (const tick of landmarks.tickers) tick(world.worldGV, dt);
    for (const tick of flora.tickers) tick(world.worldGV, dt);
    world.render();
    ui.update(panel.update(journey.active ? [] : pois, world.worldGV), dt);

    if (!hud.hidden) {
      hud.innerHTML =
        `<b>geometry</b>  spherical (K = ${HM.K})\n` +
        `<b>world</b>     ${toUnits(2 * Math.PI).toFixed(1)} units around\n` +
        // Straight-line distance from spawn peaks at PI at the antipode and then
        // counts back down. It is not an odometer — distanceWalked is.
        `<b>from spawn</b> ${toUnits(world.distanceFromOrigin()).toFixed(2)} u  (max ${toUnits(Math.PI).toFixed(1)} at the antipode)\n` +
        `<b>walked</b>    ${toUnits(controls.distanceWalked).toFixed(1)} u  = ${(controls.distanceWalked / (2 * Math.PI)).toFixed(2)} laps\n` +
        `<b>height</b>    ${toUnits(controls.height).toFixed(2)} u  (${(controls.height / EYE_HEIGHT).toFixed(2)}x eye)\n` +
        `<b>mode</b>      ${controls.mode}  ·  mouse ${controls.mouseLook}\n` +
        `<b>objects</b>   ${objectCount} placed, ${pois.length} labelled\n` +
        // Diagnostics for the camera-jump report: if a jump happens and the
        // spike count does not move, the cause is something other than a bad
        // delta.
        `<b>mouse</b>     peak ${controls.largestDelta.toFixed(0)}px  ·  ${controls.rejectedSpikes} spike${controls.rejectedSpikes === 1 ? '' : 's'} dropped\n` +
        `<b>graphics</b>  ${graphics}  ·  pixels ${currentLevel().pixels + 1}/${levelCount('pixels')}, scene ${currentLevel().scene + 1}/${levelCount('scene')}  ·  ${canvas.width}×${canvas.height}  ·  ${world.renderer.info.render.calls} draws\n` +
        `<b>fps</b>       ${fps.toFixed(0)}`;
    }

    if (graphics === 'auto') governor.frame(elapsed, performance.now() - started);
    requestAnimationFrame(frame);
  }

  // One full frame drawn before the curtain lifts, so the first thing anyone
  // sees is the world and not a flash of clear colour.
  world.compile();
  await stage();
  // Unculled, so every program, buffer and texture reaches the GPU now and
  // not as a hitch the first time each thing walks into view.
  world.warmUp();
  warm = true;
  if (graphics === 'auto') calibrate(timeFrame);
  if (!location.search.includes('nointro')) {
    ui.beginIntro();
    void journey.intro();
  }
  controls.update(0);
  world.render();
  requestAnimationFrame(frame);
  loadingDone();
}

void boot();
