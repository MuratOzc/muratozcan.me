import type { Controls } from '../engine';
import { t, type Localized } from '../content/i18n';
import { UI } from '../content/ui';
import { hasMouse, isTouch } from '../device';
import { onSettingsChange, setSetting, settings } from './settings';

type Id = 'turn' | 'walk' | 'look' | 'run' | 'use' | 'menu';

interface Hint {
  id: Id;
  text: Localized;
  patience: number;
  applies?: () => boolean;
}

const HINTS: Hint[] = isTouch && !hasMouse
  ? [
      { id: 'turn', text: UI.hintTurn, patience: 7, applies: () => innerWidth < innerHeight },
      { id: 'walk', text: UI.hintTouchWalk, patience: Infinity },
      { id: 'look', text: UI.hintTouchLook, patience: Infinity },
      { id: 'run', text: UI.hintTouchRun, patience: 15 },
      { id: 'use', text: UI.hintTouchUse, patience: 15 },
    ]
  : [
      { id: 'walk', text: UI.hintWalk, patience: Infinity },
      { id: 'run', text: UI.hintRun, patience: 20 },
      { id: 'use', text: UI.hintUse, patience: 20 },
      { id: 'menu', text: UI.hintMenu, patience: 20 },
    ];

const STORAGE_KEY = 'muratozcan.me:learned';

export class Hints {
  private readonly learned = new Set<string>();
  private readonly shownFor = new Map<Id, number>();
  private lastYaw: number | null = null;
  private lastWalked = 0;

  constructor(private readonly controls: Controls) {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
      if (Array.isArray(saved)) for (const id of saved) this.learned.add(String(id));
    } catch {}

    let shown = settings().showHelp;
    onSettingsChange((s) => {
      if (s.showHelp && !shown) {
        this.learned.clear();
        this.shownFor.clear();
        this.save();
      }
      shown = s.showHelp;
    });

    addEventListener('keydown', (e) => {
      if (e.code === 'KeyE') this.learn('use');
      if (e.code.startsWith('Shift')) this.learn('run');
    });
  }

  get current(): string | null {
    const hint = settings().showHelp && this.next();
    return hint ? t(hint.text) : null;
  }

  learn(id: Id): void {
    if (this.learned.has(id)) return;
    this.learned.add(id);
    this.save();
    if (settings().showHelp && HINTS.every((h) => this.learned.has(h.id) || h.id === 'turn')) {
      setSetting('showHelp', false);
    }
  }

  update(dt: number, seen: boolean): void {
    const c = this.controls;
    if (c.distanceWalked - this.lastWalked > 0.08) this.learn('walk');
    if (c.sprintInput) this.learn('run');
    if (this.lastYaw !== null && Math.abs(c.yaw - this.lastYaw) > 0.35) this.learn('look');
    this.lastYaw ??= c.yaw;

    const hint = this.next();
    if (!seen || !hint) return;
    const time = (this.shownFor.get(hint.id) ?? 0) + dt;
    this.shownFor.set(hint.id, time);
    if (time > hint.patience) this.learn(hint.id);
  }

  rebase(): void {
    this.lastYaw = null;
    this.lastWalked = this.controls.distanceWalked;
  }

  private next(): Hint | undefined {
    return HINTS.find((h) => !this.learned.has(h.id) && (h.applies?.() ?? true));
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...this.learned]));
    } catch {}
  }
}
