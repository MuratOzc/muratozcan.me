export type State = 'free' | 'locked' | 'menu';

export interface Env {
  readonly lockable: boolean;
  now(): number;
  later(fn: () => void, ms: number): void;
  requestLock(): void;
  exitLock(): void;
  active(): boolean;
}

type EscSource = 'key' | 'lock' | 'fullscreen';

/** How long after one press of Esc the browser may report it again by another route. Leaving fullscreen is animated. */
const ECHO_MS: Record<EscSource, number> = { key: 120, lock: 120, fullscreen: 1500 };
const LOST_WITH_LOCK_MS = 300;
const RETRY_MS = 300;
const NO_ANSWER_MS = 2000;

/** Esc may arrive as a key, a lost lock, a lost fullscreen, or several of those in any order: one press must stay one toggle. */
export class Session {
  state: State = 'free';
  away = false;

  private request = 0;
  private asking = false;
  private retrying = false;
  private escHeld = false;
  private keySpent = false;
  private escAt = -Infinity;
  private lostLockAt = -Infinity;
  private readonly heard = new Set<EscSource>();
  private readonly env: Env;
  private readonly changed: () => void;

  constructor(env: Env, changed: () => void) {
    this.env = env;
    this.changed = changed;
  }

  escDown(repeat = false): void {
    if (repeat) return;
    this.escHeld = true;
    this.esc('key');
  }

  escUp(): void {
    this.escHeld = false;
    this.keySpent = true;
  }

  fullscreenLost(): void {
    if (this.escHeld) return;
    this.esc('fullscreen');
  }

  lockGained(): void {
    this.asking = false;
    if (this.state === 'menu') this.env.exitLock();
    else this.set('locked');
  }

  lockLost(): void {
    if (this.state !== 'locked') return;
    this.lostLockAt = this.env.now();
    this.esc('lock');
  }

  lockRefused(): void {
    this.asking = false;
    if (this.state !== 'free' || this.retrying || !this.env.active()) return;
    this.retrying = true;
    this.env.later(() => {
      this.retrying = false;
      this.askForLock();
    }, RETRY_MS);
  }

  lost(): void {
    this.escHeld = false;
    if (this.state !== 'menu') this.enterMenu(true);
    else if (!this.away && this.env.now() - this.lostLockAt < LOST_WITH_LOCK_MS) {
      this.away = true;
      this.changed();
    }
  }

  gesture(): void {
    this.escHeld = false;
    this.askForLock();
  }

  open(): void {
    if (this.state !== 'menu') this.enterMenu(false);
  }

  resume(): void {
    if (this.state !== 'menu') return;
    this.away = false;
    this.set('free');
    this.askForLock();
  }

  private esc(source: EscSource): void {
    const since = this.env.now() - this.escAt;
    const spent = source === 'key' && this.keySpent;
    if (since < ECHO_MS[source] && !this.heard.has(source) && !spent) {
      this.heard.add(source);
      return;
    }
    this.escAt = this.env.now();
    this.keySpent = false;
    this.heard.clear();
    this.heard.add(source);
    if (this.state === 'menu') this.resume();
    else this.enterMenu(false);
  }

  private enterMenu(away: boolean): void {
    const locked = this.state === 'locked';
    this.away = away;
    this.set('menu');
    if (locked) this.env.exitLock();
  }

  private askForLock(): void {
    if (!this.env.lockable || this.state !== 'free' || this.asking) return;
    this.asking = true;
    const request = ++this.request;
    this.env.requestLock();
    this.env.later(() => {
      if (request === this.request) this.asking = false;
    }, NO_ANSWER_MS);
  }

  private set(state: State): void {
    this.state = state;
    this.changed();
  }
}
