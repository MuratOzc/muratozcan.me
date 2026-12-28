import {
  CanvasTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  PlaneGeometry,
  SRGBColorSpace,
  type Texture,
} from 'three';
import { RoundedBoxGeometry } from '../geometry';
import { HyperObject, type GyroVector, type HyperMaterial, type HyperWorld } from '../../engine';
import { L } from '../../content/i18n';
import { merge } from '../geometry';
import { units, type Poi } from '../placement';
import { PORTRAIT_ART } from './portraitArt';

/**
 * The figure in the sky ahead: a portrait hanging in the air, inside an open frame.
 *
 * The print is ASCII art with nothing behind it — the sky shows through the gaps
 * between the glyphs — and it floats clear of the ground, so the frame has three
 * sides and the fourth is the space the picture hangs in.
 *
 * WHAT IT DOES OVER THE WALK. This stands on the great circle through spawn, so
 * distance shrinks it only until the quarter turn and then it grows back. Up
 * close it is a wall of characters; out at the quarter turn the glyphs stop
 * resolving and it reads as a face. One legible band per lap, abstract at both
 * ends of it.
 *
 * TONE SURVIVES DISTANCE. A sparse `.` cell averages down to a few percent
 * alpha in the upper mips, and a cutout has to answer yes or no about it — so
 * the light tones used to drop out with distance and what survived was nearer
 * a silhouette than a grey. Compositing that alpha instead spends the mip's
 * average as the coverage it already is, which is what holds the ramp together
 * out to the quarter turn where the glyphs stop resolving and the face appears.
 */

/** Glyph cell, in texture pixels. Height is twice width; see PORTRAIT_ART. */
const CELL_W = 10;
const CELL_H = 20;

const INK = '#23282e';
const FRAME = 0xd9a95c;

/** Height of the print, in authored units. The viewer is 1 unit tall. */
const PRINT_H = 0.9;
/** Square section of the frame stock. */
const BAR = 0.045;
/** Clear air between the print and the frame on the three closed sides. */
const GAP = 0.11;
/** How high the print's bottom edge hangs above the ground. */
const HOVER = 0.52;

/**
 * Always dark ink, since light glyphs would turn the face into its own negative. By day it hangs on nothing
 * at all up close, at night on a faint moonlit sheet. From the far side of the world, where spawn is, haze
 * would swallow it: there the glyphs thicken and the sheet comes up behind them.
 */
const PRINT = /* glsl */ `
  float dark = smoothstep(0.45, 0.85, uNight);
  vec3 ink = vec3(0.02, 0.03, 0.05);
  vec3 veil = mix(airColour(view) * 1.12 + 0.08, vec3(0.84, 0.79, 0.71), dark);
  float glyph = min(1.0, alpha * mix(1.0, 1.55, far));
  float sheet = mix(0.5 * far, mix(0.2, 0.74, far), dark);
  float cover = glyph + sheet * (1.0 - glyph);
  vec3 shown = mix(ink, mix(airColour(view), veil, dark), fog_a * mix(1.0, 0.2, far));
  fragColor = vec4(mix(veil, shown, glyph / max(cover, 1e-4)), cover);
`;

function finish(material: HyperMaterial, last: string): void {
  const source = material.fragmentShader;
  material.fragmentShader = source.replace(
    'fragColor = vec4(col, alpha);',
    () => `float far = smoothstep(0.8, 3.5, w_dot);\n${last}`,
  );
  if (material.fragmentShader === source) throw new Error('portrait: the last line of the engine fragment shader has changed');
}

/**
 * The art, painted at one glyph per cell on a transparent ground.
 *
 * Per-character fillText rather than a line at a time: the columns have to land
 * on an exact grid for the tone to stay even, and letter-spacing a whole string
 * accumulates rounding across 200 columns.
 */
function makePortraitTexture(): { texture: Texture; aspect: number } {
  const cols = Math.max(...PORTRAIT_ART.map((r) => r.length));

  const canvas = document.createElement('canvas');
  canvas.width = cols * CELL_W;
  canvas.height = PORTRAIT_ART.length * CELL_H;
  const ctx = canvas.getContext('2d')!;

  // Scale the glyph so its advance IS the cell width. The ramp only reads as
  // tone if `@` nearly fills its cell and `.` nearly does not, and that ratio is
  // a property of the font, so it has to be measured rather than assumed.
  const MONO = 'ui-monospace, Consolas, monospace';
  ctx.font = `100px ${MONO}`;
  ctx.font = `${(CELL_W / ctx.measureText('@').width) * 100}px ${MONO}`;

  // Never quite clear: the shader drops texels with no alpha at all, and the veil in PRINT would be full of holes.
  ctx.fillStyle = 'rgba(35, 40, 46, 0.012)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  PORTRAIT_ART.forEach((line, r) => {
    const y = r * CELL_H + CELL_H / 2;
    for (let c = 0; c < line.length; c++) {
      if (line[c] !== ' ') ctx.fillText(line[c], c * CELL_W + CELL_W / 2, y);
    }
  });

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  // The mip chain is not a nicety here, it is the picture: every level above the
  // first is what turns glyph coverage back into a tone.
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;

  return { texture, aspect: canvas.width / canvas.height };
}

/**
 * The portrait and the frame around it.
 *
 * Nothing here is sized twice: the print's width comes from the texture's real
 * aspect, the opening is the print plus GAP, and the frame is the opening plus
 * BAR. Change PRINT_H and the whole thing follows.
 */
export function buildPortrait(
  world: HyperWorld,
  at: GyroVector,
  yaw: number,
): { object: HyperObject; poi: Poi } {
  const object = new HyperObject(at);
  object.rotation.y = yaw;

  const { texture, aspect } = makePortraitTexture();
  const printW = PRINT_H * aspect;

  const openW = printW + GAP * 2;
  const openTop = HOVER + PRINT_H + GAP;
  const postH = openTop + BAR;

  // The posts start below ground. The ground is a tessellated sphere and bulges
  // up mid-quad, which eats anything this thin that stops exactly at zero.
  const SUNK = 0.04;
  const bars = [-1, 1].map((sx) => {
    const post = new RoundedBoxGeometry(BAR, postH + SUNK, BAR, 3, 0.008);
    post.translate((sx * (openW + BAR)) / 2, (postH - SUNK) / 2, 0);
    return post;
  });
  const lintel = new RoundedBoxGeometry(openW + BAR * 2, BAR, BAR, 3, 0.008);
  lintel.translate(0, openTop + BAR / 2, 0);
  bars.push(lintel);
  const frame = object.addLiveGeometry(world.shared, merge(bars), {
    color: FRAME,
    ambient: 0.55,
    gloss: 0.4,
    metal: 0.2,
  });
  for (const m of frame) finish(m, 'fragColor = vec4(mix(min(col, vec3(8.0)), airColour(view), fog_a * mix(1.0, 0.6, far)), alpha);');

  // The print. Double-sided rather than two back-to-back planes: a second plane
  // would show its own mirrored glyphs through the gaps in the first. The back
  // is therefore a mirror image, which on a field of characters reads as the
  // same picture.
  const face = new PlaneGeometry(printW, PRINT_H, 1, 1);
  face.translate(0, HOVER + PRINT_H / 2, 0);
  const print = object.addLiveGeometry(world.shared, face, {
    map: texture,
    color: 0xffffff,
    // Flat out. At 1.0 the shader's diffuse term cancels entirely, which is what
    // makes the unflipped normal on the back face harmless.
    ambient: 1.0,
    // Read by the shadow pass only. The face composites its alpha instead, so
    // the sparse end of the ramp no longer has to survive a threshold.
    alphaTest: 0.04,
    alphaBlend: true,
    side: DoubleSide,
    // A vertical sheet under a near-overhead light casts a sliver of nothing,
    // and with ambient flat it cannot show a received shadow either.
    castShadow: false,
    receiveShadow: false,
  });
  for (const m of print) finish(m, PRINT);

  world.add(object);

  return {
    object,
    poi: {
      id: 'me',
      title: L('Murat Özcan', 'Murat Özcan'),
      body: L(
        'That handsome man is me. I have this much character in real life too.',
        'İşte bu yakışıklı benim. Gerçek hayatta da bu kadar karakterliyim.',
      ),
      gv: at,
      radius: units(3),
    },
  };
}
