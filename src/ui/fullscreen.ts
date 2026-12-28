import { isTouch } from '../device';

/**
 * Fullscreen.
 *
 * Worth offering on a phone: the browser's own chrome eats a strip of a screen
 * that is already short in landscape, and this is the only way to get rid of
 * it. Not offered where the API does not exist: Safari on iPhone refuses
 * fullscreen for anything that is not a <video>.
 */

interface WebkitElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}
interface WebkitDocument extends Document {
  webkitExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenElement?: Element | null;
}

const root = document.documentElement as WebkitElement;
const doc = document as WebkitDocument;

// lib.dom declares both as always present. They are not: Safari on iPhone
// ships neither, so the annotation has to overrule the lib or the support
// check below is compiled away as a tautology.
type FullscreenCall = (() => Promise<void> | void) | undefined;

const request: FullscreenCall = root.requestFullscreen ?? root.webkitRequestFullscreen;
const exit: FullscreenCall = doc.exitFullscreen ?? doc.webkitExitFullscreen;

export function isFullscreenSupported(): boolean {
  return Boolean(request && exit);
}

/**
 * Declared locally rather than leaned on from lib.dom, which types `lock` as
 * always present and its argument as a closed union — neither of which is safe
 * to assume across the browsers that actually run this.
 */
interface OrientationLock {
  lock?: (orientation: string) => Promise<void>;
  unlock?: () => void;
}

const orientation = (screen as unknown as { orientation?: OrientationLock })
  .orientation;

/**
 * Landscape is only lockable from inside fullscreen, and only on a phone —
 * which is the whole reason the two are wired together here rather than the
 * lock being offered on its own. Every failure mode is a refusal we cannot act
 * on: no API, a desktop, or a browser that simply says no.
 */
function applyOrientationLock(on: boolean): void {
  if (!isTouch) return;
  try {
    if (on) void orientation?.lock?.('landscape').catch(() => {});
    else orientation?.unlock?.();
  } catch {
    // Older engines reject by throwing rather than returning a rejection.
  }
}

export function isFullscreen(): boolean {
  return Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement);
}

interface EscLock {
  lock?: (keys: string[]) => Promise<void>;
  unlock?: () => void;
}
const keyboard = (navigator as unknown as { keyboard?: EscLock }).keyboard;

let leaving = false;

export function toggleFullscreen(): void {
  leaving = isFullscreen();
  const done = leaving ? exit!.call(doc) : request!.call(root);
  void Promise.resolve(done).catch(() => {});
}

export function onFullscreenChange(fn: (on: boolean, unasked: boolean) => void): void {
  const changed = () => {
    const on = isFullscreen();
    applyOrientationLock(on);
    if (on) void keyboard?.lock?.(['Escape']).catch(() => {});
    else keyboard?.unlock?.();
    fn(on, !on && !leaving);
    leaving = false;
  };
  const prefixed = 'webkitFullscreenElement' in doc && !('fullscreenElement' in doc);
  doc.addEventListener(prefixed ? 'webkitfullscreenchange' : 'fullscreenchange', changed);
}
