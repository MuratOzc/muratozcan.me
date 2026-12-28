import type { Journey } from '../world/journey';

const LONGEST_S = 7.5;
const STILL_S = 4;
const NAME_UNTIL = 0.6;

export class Opening {
  playing = false;
  private readonly name = document.getElementById('title') as HTMLElement;
  private clock = 0;
  private flew = false;

  constructor(private readonly journey: Journey) {
    addEventListener('keydown', () => this.end());
    addEventListener('pointerdown', () => this.end());
  }

  begin(): void {
    this.playing = true;
    this.name.hidden = false;
  }

  update(dt: number): void {
    if (!this.playing) return;
    this.clock += dt;
    this.flew ||= this.journey.active;
    if (this.flew && this.journey.progress >= NAME_UNTIL) this.clearName();
    const over = this.flew ? !this.journey.active : this.clock > STILL_S;
    if (over || this.clock > LONGEST_S) this.end();
  }

  end(): void {
    if (!this.playing) return;
    this.playing = false;
    this.clearName();
  }

  private clearName(): void {
    if (this.name.classList.contains('gone')) return;
    this.name.classList.add('gone');
    setTimeout(() => this.name.remove(), 600);
  }
}
