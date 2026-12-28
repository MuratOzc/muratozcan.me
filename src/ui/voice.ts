import { onLangChange, t } from '../content/i18n';
import { UI } from '../content/ui';
import { isTouch } from '../device';

export interface Utterance {
  line: string | null;
  under: string | null;
  skip: boolean;
}

const TAP_SLOP = 12;

export class Voice {
  private readonly el = document.createElement('div');
  private readonly line = document.createElement('p');
  private readonly under = document.createElement('p');
  private readonly skip = document.createElement('button');
  private readonly spoken = document.createElement('div');
  private readonly prompts = document.getElementsByClassName('aim-prompt');

  constructor(on: { tap(): boolean; skip(): void }) {
    this.el.id = 'voice';
    this.line.className = 'voice-line';
    this.under.className = 'voice-under';
    this.line.setAttribute('aria-hidden', 'true');
    this.under.setAttribute('aria-hidden', 'true');
    this.skip.type = 'button';
    this.skip.className = 'voice-skip';
    this.skip.addEventListener('click', () => {
      this.skip.blur();
      on.skip();
    });
    const paint = () => {
      this.skip.textContent = isTouch ? t(UI.skip) : `${t(UI.skip)} (${t(UI.spaceKey)})`;
    };
    onLangChange(paint);
    paint();
    this.el.append(this.line, this.under, this.skip);

    this.spoken.className = 'unseen';
    this.spoken.setAttribute('aria-live', 'polite');
    document.body.append(this.el, this.spoken);

    if (isTouch) this.listenForTaps(on.tap);
  }

  /** The line lets touches through, so a thumb that lands on it can still walk or look. */
  private listenForTaps(tap: () => boolean): void {
    let down: PointerEvent | null = null;
    addEventListener('pointerdown', (e) => (down = e), true);
    addEventListener(
      'pointerup',
      (e) => {
        if (e.pointerType === 'mouse' || !down || e.pointerId !== down.pointerId || e.timeStamp - down.timeStamp > 300) return;
        if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > TAP_SLOP) return;
        const r = this.line.getBoundingClientRect();
        const inside = e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom;
        if (inside && this.line.classList.contains('on') && tap()) e.preventDefault();
      },
      true,
    );
  }

  announce(text: string): void {
    if (this.spoken.textContent !== text) this.spoken.textContent = text;
  }

  render({ line, under, skip }: Utterance): void {
    const aimed = [...this.prompts].some((p) => (p as HTMLElement).style.opacity === '1');
    this.set(this.line, line);
    this.set(this.under, aimed ? null : under);
    this.skip.classList.toggle('on', skip);
  }

  private set(el: HTMLElement, text: string | null): void {
    if (text !== null && el.textContent !== text) el.textContent = text;
    el.classList.toggle('on', text !== null);
  }
}
