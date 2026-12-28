import { onLangChange, t } from '../content/i18n';
import { sentences } from '../content/sentences';
import type { Poi } from '../world/placement';

const JOIN_UP_TO = 110;
const MS_PER_CHAR = 60;
const SHORTEST_MS = 1800;
const FORGET_AFTER_S = 8;

export function split(text: string): string[] {
  const out: string[] = [];
  for (const sentence of sentences(text)) {
    const last = out[out.length - 1];
    if (last && last.length + 1 + sentence.length <= JOIN_UP_TO) out[out.length - 1] = `${last} ${sentence}`;
    else out.push(sentence);
  }
  return out;
}

const readingTime = (line: string): number =>
  Math.max(SHORTEST_MS, line.length * MS_PER_CHAR) / 1000;

interface Talk {
  poi: Poi;
  at: number;
  heard: number;
  leftAt: number;
}

export class Subtitles {
  private readonly talks = new Map<string, Talk>();
  private talk: Talk | null = null;
  private lines: string[] = [];
  private clock = 0;

  constructor() {
    onLangChange(() => {
      if (!this.talk) return;
      this.lines = split(t(this.talk.poi.body));
      this.talk.at = Math.min(this.talk.at, this.lines.length - 1);
      this.talk.heard = 0;
    });
  }

  get poi(): Poi | null {
    return this.talk?.poi ?? null;
  }

  get line(): string | null {
    return this.talk ? this.lines[this.talk.at] : null;
  }

  get talking(): boolean {
    const { talk, lines } = this;
    if (!talk) return false;
    return talk.at < lines.length - 1 || talk.heard < readingTime(lines[talk.at]);
  }

  update(near: Poi | null, dt: number): void {
    this.clock += dt;
    if (near?.id !== this.talk?.poi.id) this.turnTo(near);
    const { talk, lines } = this;
    if (!talk) return;
    talk.heard += dt;
    if (talk.heard >= readingTime(lines[talk.at])) this.advance();
  }

  advance(): boolean {
    const { talk } = this;
    if (!talk || talk.at >= this.lines.length - 1) return false;
    talk.at++;
    talk.heard = 0;
    return true;
  }

  private turnTo(near: Poi | null): void {
    if (this.talk) this.talk.leftAt = this.clock;
    this.talk = null;
    if (!near) return;
    let talk = this.talks.get(near.id);
    if (!talk || this.clock - talk.leftAt > FORGET_AFTER_S) {
      talk = { poi: near, at: 0, heard: 0, leftAt: 0 };
      this.talks.set(near.id, talk);
    }
    this.talk = talk;
    this.lines = split(t(near.body));
  }
}
