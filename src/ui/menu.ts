import { lang, onLangChange, setLang, t, type Localized } from '../content/i18n';
import { STATIONS } from '../content/stations';
import { CONTACT_LINKS } from '../content/contact';
import { UI } from '../content/ui';
import { hasMouse } from '../device';
import type { Poi } from '../world/placement';
import { isFullscreen, isFullscreenSupported, toggleFullscreen } from './fullscreen';
import { PLACES, type Place } from './places';
import { onSettingsChange, resolvedTime, setSetting, settings } from './settings';
import { settingsPage } from './settingsPanel';

export type Page = 'main' | 'stations' | 'settings' | 'contact';

const NARROW = matchMedia('(max-width: 760px)');
const TIMES = [
  { value: 'day', label: UI.timeDay },
  { value: 'sunset', label: UI.timeSunset },
  { value: 'night', label: UI.timeNight },
] as const;

interface Host {
  resume(): void;
  travel(id: string): void;
  metres(id: string): number;
  away(): boolean;
  pois: Poi[];
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

function button(className: string, text: string, onClick: (e: MouseEvent) => void): HTMLButtonElement {
  const b = el('button', className, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

const stopOf = (control: HTMLElement): HTMLElement => control.closest<HTMLElement>('.choices, .set-seg') ?? control;

export class Menu {
  private readonly root = el('div', '');
  private page: Page = 'main';
  private open = false;
  private distances: Array<[id: string, el: HTMLElement]> = [];
  private readonly host: Host;

  constructor(host: Host) {
    this.host = host;
    this.root.id = 'menu';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    document.body.append(this.root);

    this.root.addEventListener('click', (e) => {
      if (!(e.target as HTMLElement).closest('button, a, input, label, .set-row, .set-note, .place-text')) host.resume();
    });
    onLangChange(() => this.repaint());
    onSettingsChange(() => {
      if (this.page === 'main') this.repaint();
    });
    NARROW.addEventListener('change', () => this.repaint());
  }

  show(page: Page = 'main'): void {
    const from = this.page;
    this.open = true;
    this.page = page;
    this.root.hidden = false;
    this.render();
    this.root.scrollTop = 0;
    const target =
      page === 'main' && from !== 'main'
        ? this.root.querySelector<HTMLElement>(`[data-page="${from}"]`)
        : page === 'stations'
          ? this.nearest()
          : page === 'main'
            ? this.root.querySelector<HTMLElement>('.item')
            : (this.root.querySelector<HTMLElement>('.set-seg [aria-pressed="true"]') ?? this.controls()[1]);
    target?.focus({ preventScroll: page !== 'stations' });
  }

  hide(): void {
    if (!this.open) return;
    this.open = false;
    this.page = 'main';
    (document.activeElement as HTMLElement | null)?.blur();
    this.root.hidden = true;
    this.root.replaceChildren();
    this.distances = [];
  }

  repaint(): void {
    if (!this.open) return;
    const at = this.controls().indexOf(document.activeElement as HTMLElement);
    const id = (document.activeElement as HTMLElement | null)?.dataset.id;
    this.render();
    const again = id ? this.root.querySelector<HTMLElement>(`[data-id="${id}"]`) : this.controls()[at];
    again?.focus({ preventScroll: true });
  }

  update(): void {
    if (!this.open) return;
    for (const [id, node] of this.distances) {
      const text = `${this.host.metres(id)} m`;
      if (node.textContent !== text) node.textContent = text;
    }
  }

  onKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Tab') return this.step(e, e.shiftKey ? -1 : 1, this.controls());
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      const seen = new Set<HTMLElement>();
      const stops: HTMLElement[] = [];
      for (const control of this.controls()) {
        const stop = stopOf(control);
        if (seen.has(stop)) continue;
        seen.add(stop);
        stops.push(stop === control ? control : (stop.querySelector<HTMLElement>('[aria-pressed="true"]') ?? control));
      }
      return this.step(e, e.code === 'ArrowDown' ? 1 : -1, stops);
    }
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      const row = (document.activeElement as HTMLElement | null)?.closest('.choices, .set-seg');
      if (row) this.step(e, e.code === 'ArrowRight' ? 1 : -1, [...row.querySelectorAll<HTMLElement>('button')]);
      return;
    }
    if (e.repeat) return;
    if (e.code === 'KeyM') this.show('stations');
  }

  private controls(): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>('button, a, input')].filter((c) => c.offsetParent !== null);
  }

  private step(e: KeyboardEvent, by: number, among: HTMLElement[]): void {
    e.preventDefault();
    const active = document.activeElement as HTMLElement;
    let at = among.indexOf(active);
    if (at < 0) at = among.findIndex((c) => stopOf(c) === stopOf(active));
    const next = at < 0 ? among[by > 0 ? 0 : among.length - 1] : among[(at + by + among.length) % among.length];
    next?.focus();
    next?.scrollIntoView({ block: 'nearest' });
  }

  private render(): void {
    const page = this.page;
    this.distances = [];
    this.root.dataset.page = page;
    this.root.setAttribute('aria-label', t(UI.menu));
    if (page === 'main') {
      this.root.replaceChildren(this.mainPage());
      return;
    }
    const titles: Record<string, Localized> = {
      stations: UI.menuStations,
      settings: UI.settings,
      contact: UI.menuContact,
    };
    const body =
      page === 'stations' ? this.stationsPage() : page === 'settings' ? settingsPage() : this.contactPage();
    this.root.replaceChildren(
      el(
        'header',
        'page-head',
        button('back', t(UI.back), () => this.show('main')),
        el('h2', '', t(titles[page])),
      ),
      body,
    );
  }

  private mainPage(): HTMLElement {
    const item = (text: string, onClick: () => void, page?: Page) => {
      const b = button('item', text, onClick);
      if (page) b.dataset.page = page;
      b.addEventListener('pointermove', () => b.focus({ preventScroll: true }));
      return b;
    };
    const to = (page: Page, text: Localized) => item(t(text), () => this.show(page), page);
    const resume = this.host.away() ? (hasMouse ? UI.menuReturn : UI.menuReturnTouch) : UI.menuContinue;

    const choices = (label: Localized, options: Array<[text: string, on: boolean, pick: () => void]>) => {
      const row = el('div', 'choices');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', t(label));
      for (const [text, on, pick] of options) {
        const b = button('', text, pick);
        b.setAttribute('aria-pressed', String(on));
        row.append(b);
      }
      return row;
    };
    const foot = el(
      'div',
      'menu-foot',
      choices(UI.language, [
        ['English', lang() === 'en', () => setLang('en')],
        ['Türkçe', lang() === 'tr', () => setLang('tr')],
      ]),
      choices(
        UI.timeOfDay,
        TIMES.map(({ value, label }) => [
          t(label),
          resolvedTime(settings()) === value,
          () => setSetting('timeOfDay', value),
        ]),
      ),
    );
    if (isFullscreenSupported()) {
      foot.append(choices(UI.fullscreen, [[t(UI.fullscreen), isFullscreen(), toggleFullscreen]]));
    }
    return el(
      'div',
      'menu-main',
      el(
        'nav',
        '',
        item(t(resume), () => this.host.resume()),
        to('stations', UI.menuStations),
        to('settings', UI.settings),
        to('contact', UI.menuContact),
      ),
      foot,
    );
  }

  private stationsPage(): HTMLElement {
    const text = el('div', 'place-text');
    const list = el('ol', 'places');
    const page = el('div', 'stations-page', list, text);
    let chosen = '';
    // A press must not move the rows before its click lands, or the click falls on nothing and closes the menu.
    let pressing = false;
    list.addEventListener('pointerdown', () => (pressing = true));
    page.addEventListener('click', () => (pressing = false), true);
    page.addEventListener('pointercancel', () => (pressing = false), true);

    const choose = (place: Place, row: HTMLElement) => {
      if (chosen === place.id) return;
      chosen = place.id;
      for (const b of list.querySelectorAll('.place')) b.classList.toggle('chosen', b === row);
      const station = STATIONS.find((s) => s.id === place.id);
      const poi = this.host.pois.find((p) => p.id === place.id);
      const lead = station?.object ?? poi?.title;
      const body = station?.body ?? poi?.body;
      text.replaceChildren();
      if (lead && body) text.append(el('h3', '', t(lead)), el('p', '', t(body)));
      if (!hasMouse || NARROW.matches) text.append(button('go', t(UI.goThere), () => this.host.travel(place.id)));
      if (NARROW.matches) {
        row.after(text);
        row.scrollIntoView({ block: 'nearest' });
      }
      else page.append(text);
    };

    for (const place of PLACES) {
      const metres = el('span', 'place-m');
      this.distances.push([place.id, metres]);
      const row = button('place', '', (e) => {
        if (e.detail === 0 || (hasMouse && !NARROW.matches)) this.host.travel(place.id);
        else choose(place, row);
      });
      row.dataset.id = place.id;
      row.append(el('span', 'place-n', place.n ? String(place.n) : ''), el('span', 'place-name', t(place.name)), metres);
      row.addEventListener('focus', () => {
        if (!pressing) choose(place, row);
      });
      row.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'mouse' && !NARROW.matches) row.focus({ preventScroll: true });
      });
      list.append(el('li', place.id === 'spawn' ? 'apart' : '', row));
    }
    this.update();
    return page;
  }

  private nearest(): HTMLElement | null {
    const id = PLACES.map((p) => ({ id: p.id, m: this.host.metres(p.id) })).sort((a, b) => a.m - b.m)[0].id;
    return this.root.querySelector<HTMLElement>(`[data-id="${id}"]`);
  }

  private contactPage(): HTMLElement {
    const page = el('div', 'contact-page');
    for (const link of CONTACT_LINKS) {
      const a = el('a', 'item', link.name);
      a.href = link.href;
      if (!link.href.startsWith('mailto:')) {
        a.target = '_blank';
        a.rel = 'noopener';
      }
      a.addEventListener('pointermove', () => a.focus({ preventScroll: true }));
      page.append(a);
    }
    return page;
  }
}
