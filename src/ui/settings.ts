/**
 * Persisted viewer preferences.
 *
 * Store only — nothing here touches the DOM or the renderer. `settingsPanel`
 * writes, `main` subscribes and applies. Language is deliberately NOT here: it
 * predates this file, has its own storage key and its own listener set, and
 * everything that paints text already speaks that protocol.
 */

import { isTouch } from '../device';
import type { Graphics } from '../quality';
import type { TimeOfDay } from '../world/sky';

export { isTouch };

export interface Settings {
  fov: number;
  sensitivity: number;
  invertLook: boolean;
  headBob: boolean;
  graphics: Graphics;
  timeOfDay: 'auto' | TimeOfDay;
  showHelp: boolean;
  sound: boolean;
  showDetails: boolean;
  showTests: boolean;
}

const GRAPHICS: Graphics[] = ['auto', 'low', 'medium', 'high'];
const TIMES: Settings['timeOfDay'][] = ['auto', 'day', 'sunset', 'night'];

export function defaults(): Settings {
  return {
    fov: 58,
    sensitivity: 1,
    invertLook: false,
    headBob: true,
    graphics: 'auto',
    timeOfDay: 'auto',
    showHelp: true,
    sound: true,
    // Diagnostics, not content. Anyone who wants them knows where they are.
    showDetails: false,
    showTests: false,
  };
}

const STORAGE_KEY = 'muratozcan.me:settings';

function load(): Settings {
  const base = defaults();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<Settings>;
    // Key-by-key, type-checked: a stored blob written by an older build must
    // never be able to put a string where the renderer expects a number.
    for (const key of Object.keys(base) as Array<keyof Settings>) {
      const v = saved[key];
      if (v !== undefined && typeof v === typeof base[key]) {
        (base[key] as unknown) = v;
      }
    }
    if (!GRAPHICS.includes(base.graphics)) base.graphics = defaults().graphics;
    if (!TIMES.includes(base.timeOfDay)) base.timeOfDay = defaults().timeOfDay;
    base.fov = Math.max(40, Math.min(100, base.fov));
    base.sensitivity = Math.max(0.2, Math.min(3, base.sensitivity));
  } catch {
    // Private browsing, or a corrupt blob. Defaults are always valid.
  }
  return base;
}

export function resolvedTime(s: Settings, now = new Date()): TimeOfDay {
  if (s.timeOfDay !== 'auto') return s.timeOfDay;
  const h = now.getHours();
  if (h >= 21 || h < 6) return 'night';
  return h >= 17 || h < 8 ? 'sunset' : 'day';
}

let current = load();
const listeners = new Set<(s: Settings) => void>();

export function settings(): Readonly<Settings> {
  return current;
}

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
  if (current[key] === value) return;
  current = { ...current, [key]: value };
  persist();
  for (const fn of listeners) fn(current);
}

export function resetSettings(): void {
  current = defaults();
  persist();
  for (const fn of listeners) fn(current);
}

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Fine; the choice just does not survive a reload.
  }
}

/** Register for changes. Fires once immediately so callers have one code path. */
export function onSettingsChange(fn: (s: Settings) => void): () => void {
  listeners.add(fn);
  fn(current);
  return () => listeners.delete(fn);
}
