import { DefaultLoadingManager } from 'three';
import { onLangChange, t } from '../content/i18n';
import { UI } from '../content/ui';

/**
 * The loading screen: six job titles, one struck out as each stage of the build
 * completes.
 *
 * Its markup is static in index.html, not created here: the world is built
 * synchronously the moment the bundle parses, so an overlay created from JS
 * would first appear after the wait it exists to cover.
 *
 * `stage()` is a coroutine boundary. It finishes one stroke, sets the next one
 * going and hands control back to the browser until that is painted. Strokes
 * move by transform alone, so they keep going while the build blocks this thread.
 */

const el = document.getElementById('loading') as HTMLDivElement;
const strokes = [...el.querySelectorAll<SVGElement>('.stroke')];
const statusEl = document.getElementById('loading-status') as HTMLDivElement;
let struck = 0;

const onFailure = () => {
  if (el.classList.contains('done')) return;
  document.body.classList.add('failed');
  statusEl.textContent = t(UI.loadingFailed);
};
addEventListener('error', onFailure);
addEventListener('unhandledrejection', onFailure);
onLangChange(() => {
  if (document.body.classList.contains('failed')) onFailure();
});

function nextFrame(): Promise<void> {
  // A task queued from a frame callback runs after that frame is painted.
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

function sweep(stroke: SVGElement, to: number, seconds: number, curve: string): void {
  const from = getComputedStyle(stroke).transform;
  stroke.style.animation = 'none';
  stroke.style.transition = 'none';
  stroke.style.transform = from === 'none' ? 'scaleX(0)' : from;
  void stroke.getBoundingClientRect();
  stroke.style.transition = `transform ${seconds}s ${curve}`;
  stroke.style.transform = `scaleX(${to})`;
}

function strike(): void {
  const stroke = strokes[struck++];
  if (stroke) sweep(stroke, 1, 0.22, 'ease-out');
  const next = strokes[struck];
  if (next) sweep(next, 0.6, 4, 'cubic-bezier(.1, .5, .3, 1)');
}

export async function stage(): Promise<void> {
  strike();
  await nextFrame();
}

/**
 * Wait for every texture and image queued during the build.
 *
 * Counts through Three's default manager, which `TextureLoader` reports to on
 * its own and which props/rack.ts joins by hand for its raw `Image` loads.
 * Times out rather than trapping the visitor behind one 404.
 */
export async function waitForAssets(timeoutMs = 8000): Promise<void> {
  let loaded = 0;
  let total = 0;
  DefaultLoadingManager.onProgress = (_url, l, tt) => {
    loaded = l;
    total = tt;
  };
  const deadline = performance.now() + timeoutMs;
  // A single frame settles the case where everything was already cached and
  // the manager drained before this ran.
  await nextFrame();
  while ((total === 0 || loaded < total) && performance.now() < deadline) await nextFrame();
  DefaultLoadingManager.onProgress = () => {};
}

export function done(): void {
  if (el.classList.contains('done')) return;
  document.body.classList.remove('failed');
  el.classList.add('done');
  setTimeout(() => el.remove(), 1300);
}
