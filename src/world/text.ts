import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  type Texture,
} from 'three';
import { onLangChange, t, type Localized } from '../content/i18n';

const SIGN_FONT = "Overpass, 'Highway Gothic', Arial, sans-serif";
const SIGN_PROBE = '800 100px Overpass';
/** Canvas text never waits for a web font: whatever paints with it before this settles gets the fallback. */
export const SIGN_FONT_READY = document.fonts.load(SIGN_PROBE, 'aığ').catch(() => []);

/**
 * A canvas texture that repaints itself when the language changes.
 *
 * All in-world text goes through canvases, so localisation is not "swap a
 * string" — it is "repaint the texture". Everything localized funnels through
 * here: paint runs once now and again on every language switch.
 */
export function localizedCanvasTexture(
  width: number,
  height: number,
  paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  late?: Promise<unknown>,
): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  // Mipmapped, so text stays legible (rather than shimmering away) at the
  // distances this world routinely shows things from.
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.anisotropy = 8;

  const repaint = () => {
    paint(ctx, width, height);
    tex.needsUpdate = true;
  };
  repaint();
  onLangChange(repaint);
  if (late && !document.fonts.check(SIGN_PROBE)) void late.then(repaint);
  return tex;
}

export interface TextTextureOptions {
  /** Pixels. Higher for signs you get close to. */
  width?: number;
  height?: number;
  font?: string;
  color?: string;
  background?: string | null;
  letterSpacing?: number;
  padding?: number;
}

/**
 * Render text to a texture.
 *
 * In-world text is awkward here for a reason worth knowing: a sign near the
 * antipode is magnified enormously, so any fixed resolution eventually shows.
 * A canvas texture with generous resolution and a cutout alpha handles signage
 * fine. Real 3D text geometry would stay sharp at any scale, but every glyph
 * edge then has to be tessellated to survive the curved projection.
 */
/**
 * A forward chevron, for painting direction onto the path.
 *
 * Cutout alpha, so the background is transparent and the arrow sits on the
 * slab without a visible plate around it.
 */
export function makeArrowTexture(color = '#5c6b52'): Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = color;

  // Two stacked chevrons read as direction more clearly than one arrow, and
  // stay legible when foreshortened almost to nothing down the path.
  const chevron = (yTop: number, h: number) => {
    const w = size * 0.62;
    const x0 = (size - w) / 2;
    const t = h * 0.42;
    ctx.beginPath();
    ctx.moveTo(x0, yTop + h);
    ctx.lineTo(size / 2, yTop);
    ctx.lineTo(x0 + w, yTop + h);
    ctx.lineTo(x0 + w, yTop + h + t);
    ctx.lineTo(size / 2, yTop + t);
    ctx.lineTo(x0, yTop + h + t);
    ctx.closePath();
    ctx.fill();
  };
  chevron(size * 0.16, size * 0.26);
  chevron(size * 0.52, size * 0.26);

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  // Mipmapped like the text canvases, and for a sharper reason: these lie flat
  // on the path, so a distant arrow covers a couple of pixels with a 256px
  // image. Anisotropy is a mip-selection technique and does nothing at all
  // without the chain — the grazing angle is exactly what it exists for.
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Break text to a width, at spaces where possible and mid-word where not.
 *
 * The mid-word fallback is the part that matters: without it a single token
 * wider than the box (a URL, a long German-ish compound, a Turkish word that
 * grew four suffixes) silently runs off the edge no matter how the caller
 * measures the result.
 */
function wrapToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';

  const flush = () => {
    if (line) lines.push(line);
    line = '';
  };

  for (const word of text.split(/\s+/).filter(Boolean)) {
    const joined = line ? `${line} ${word}` : word;
    if (ctx.measureText(joined).width <= maxWidth) {
      line = joined;
      continue;
    }
    flush();
    if (ctx.measureText(word).width <= maxWidth) {
      line = word;
      continue;
    }
    // Too long to fit on a line of its own: break it by characters.
    for (const ch of word) {
      if (ctx.measureText(line + ch).width > maxWidth && line) flush();
      line += ch;
    }
  }
  flush();
  return lines;
}

interface FittedText {
  lines: string[];
  size: number;
  lineHeight: number;
}

/**
 * Largest size from `max` down to `min` at which `widthAt` comes within
 * `room`. `widthAt` sets the font for a size and measures; its last call is
 * for the size returned, so the font is left set to it.
 */
export function shrinkToFit(
  max: number,
  min: number,
  room: number,
  widthAt: (size: number) => number,
): number {
  const width = widthAt(max);
  if (width <= room) return max;
  let size = Math.max(min, Math.floor((max * room) / width));
  while (widthAt(size) > room && size > min) size--;
  return size;
}

/** Largest whole size in [min, max] that `fits`, or `min`. `fits` must hold for every size below one it holds for. */
export function largestFitting(min: number, max: number, fits: (size: number) => boolean): number {
  let lo = min;
  let hi = max;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (fits(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Largest font size at which `text` wraps into a box, and the wrap that goes
 * with it. Shrinks until it fits and stops at `min` — so the box is the
 * constraint and the type gives way, never the other way round.
 */
function fitToBox(
  ctx: CanvasRenderingContext2D,
  text: string,
  box: { width: number; height: number },
  font: string,
  max: number,
  min: number,
  lineRatio: number,
): FittedText {
  const wrap = (size: number): FittedText => {
    ctx.font = font.replace('SIZE', String(size));
    return { lines: wrapToWidth(ctx, text, box.width), size, lineHeight: size * lineRatio };
  };
  // At `min` the wrap is still correct horizontally; only the height can have
  // run out, and clipping a line is better than clipping a letter.
  return wrap(largestFitting(min, max, (size) => {
    const f = wrap(size);
    return f.lines.length * f.lineHeight <= box.height;
  }));
}

/** The context's font must already be the one `fit` was measured with. */
function balanced(ctx: CanvasRenderingContext2D, text: string, fit: FittedText, width: number): string[] {
  const widest = Math.max(...text.split(/\s+/).map((word) => ctx.measureText(word).width));
  let room = width;
  while (room - 8 >= widest && wrapToWidth(ctx, text, room - 8).length === fit.lines.length) room -= 8;
  return wrapToWidth(ctx, text, room);
}

/**
 * A station sign: the number down the left, the title and the joke beside it.
 *
 * Nothing is laid out at a fixed size. Title and joke are each fitted to a box,
 * then the pair is centred against the number, so copy can be rewritten in
 * either language without a sentence sliding off the board.
 */
export function makeSignTexture(n: number, title: Localized, subtitle: Localized): Texture {
  return localizedCanvasTexture(1024, 384, (ctx, w, h) => {
    ctx.fillStyle = '#f4f3ee';
    ctx.fillRect(0, 0, w, h);

    const PAD = 50;
    const GAP = 26;
    ctx.fillStyle = '#17305f';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    ctx.font = `800 ${n > 9 ? 264 : 330}px ${SIGN_FONT}`;
    const num = String(n);
    const numeral = ctx.measureText(num);
    const numeralH = numeral.actualBoundingBoxAscent - numeral.actualBoundingBoxDescent;
    ctx.fillText(num, PAD + numeral.actualBoundingBoxLeft, (h + numeralH) / 2);

    const left = PAD + numeral.width + 44;
    const width = w - left - PAD;
    const titleFit = fitToBox(
      ctx, t(title), { width, height: 176 }, `800 SIZEpx ${SIGN_FONT}`, 112, 44, 1,
    );
    titleFit.lines = balanced(ctx, t(title), titleFit, width);
    const titleH = titleFit.lines.length * titleFit.lineHeight;
    const subFit = fitToBox(
      ctx, t(subtitle), { width, height: h - PAD * 1.6 - GAP - titleH },
      `600 SIZEpx ${SIGN_FONT}`, 54, 28, 1.16,
    );
    subFit.lines = balanced(ctx, t(subtitle), subFit, width);
    const subH = subFit.lines.length * subFit.lineHeight;

    const top = (h - titleH - GAP - subH) / 2;
    const draw = (fit: FittedText, weight: number, y: number) => {
      ctx.font = `${weight} ${fit.size}px ${SIGN_FONT}`;
      fit.lines.forEach((l, i) => {
        ctx.fillText(l, left, y + i * fit.lineHeight + fit.lineHeight / 2 + fit.size * 0.35);
      });
    };
    draw(titleFit, 800, top);
    draw(subFit, 600, top + titleH + GAP);
  }, SIGN_FONT_READY);
}

/** A localized single line of text, shrink-to-fit, repainted on language change. */
export function makeLocalizedTextTexture(text: Localized, opts: TextTextureOptions = {}): Texture {
  const width = opts.width ?? 1024;
  const height = opts.height ?? 256;
  const padding = opts.padding ?? 24;

  return localizedCanvasTexture(width, height, (ctx, w, h) => {
    if (opts.background) {
      ctx.fillStyle = opts.background;
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.clearRect(0, 0, w, h);
    }

    ctx.fillStyle = opts.color ?? '#1d2228';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (opts.letterSpacing !== undefined) {
      ctx.letterSpacing = `${opts.letterSpacing}px`;
    }

    const line = t(text);
    const family = opts.font ?? '600 SIZEpx ui-monospace, Consolas, monospace';
    shrinkToFit(h - padding * 2, 8, w - padding * 2, (size) => {
      ctx.font = family.replace('SIZE', String(size));
      return ctx.measureText(line).width;
    });

    ctx.fillText(line, w / 2, h / 2);
  });
}

export function makeTextTexture(text: string, opts: TextTextureOptions = {}): Texture {
  const width = opts.width ?? 1024;
  const height = opts.height ?? 256;
  const padding = opts.padding ?? 24;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.clearRect(0, 0, width, height);
  }

  ctx.fillStyle = opts.color ?? '#1d2228';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (opts.letterSpacing !== undefined) {
    ctx.letterSpacing = `${opts.letterSpacing}px`;
  }

  const family = opts.font ?? '600 SIZEpx ui-monospace, Consolas, monospace';
  shrinkToFit(height - padding * 2, 8, width - padding * 2, (size) => {
    ctx.font = family.replace('SIZE', String(size));
    return ctx.measureText(text).width;
  });

  ctx.fillText(text, width / 2, height / 2);

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.anisotropy = 8;
  return tex;
}
