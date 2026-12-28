import type { Controls, HyperWorld } from '../engine';
import type { Journey } from '../world/journey';
import type { Poi } from '../world/placement';
import { lang, onLangChange, t, type Localized } from '../content/i18n';
import { UI } from '../content/ui';
import { hasMouse, isTouch } from '../device';
import { metresTo } from './bearings';
import { onFullscreenChange } from './fullscreen';
import { Hints } from './hints';
import { Menu, type Page } from './menu';
import { Opening } from './opening';
import { PLACES } from './places';
import { Session, type State } from './session';
import { Subtitles } from './subtitles';
import { Voice } from './voice';

export interface Interface {
  readonly state: State;
  beginIntro(): void;
  goTo(id: string): void;
  openMenu(page?: Page): void;
  update(near: Poi | null, dt: number): void;
}

function stationForDigit(e: KeyboardEvent): string | null {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return null;
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1];
  return digit === undefined ? null : PLACES[(Number(digit) + 9) % 10].id;
}

export function createInterface(
  world: HyperWorld,
  controls: Controls,
  journey: Journey,
  pois: Poi[],
): Interface {
  const canvas = world.renderer.domElement;
  const opening = new Opening(journey);
  const hints = new Hints(controls);
  const subtitles = new Subtitles();
  let destination: Localized | null = null;
  let firstPage: Page = 'main';

  const inPassage = () => opening.playing || journey.active;
  const skip = () => {
    opening.end();
    if (journey.active) journey.skip();
  };
  const voice = new Voice({ tap: () => subtitles.advance(), skip });

  const goTo = (id: string) => {
    const place = PLACES.find((p) => p.id === id);
    if (!place) return;
    opening.end();
    destination = place.name;
    void journey.travelTo(id);
  };

  const session = new Session(
    {
      lockable: hasMouse && 'requestPointerLock' in canvas,
      now: () => performance.now(),
      later: (fn, ms) => void setTimeout(fn, ms),
      requestLock: () => {
        try {
          const asked = canvas.requestPointerLock() as Promise<void> | undefined;
          asked?.catch(() => session.lockRefused());
        } catch {
          session.lockRefused();
        }
      },
      exitLock: () => document.exitPointerLock(),
      active: () => navigator.userActivation?.isActive ?? false,
    },
    () => apply(),
  );
  const menu = new Menu({
    pois,
    metres: (id) => metresTo(id, world.worldGV),
    away: () => session.away,
    resume: () => session.resume(),
    travel: (id) => {
      session.resume();
      goTo(id);
    },
  });

  let before: State | null = null;
  const apply = () => {
    const { state } = session;
    const inMenu = state === 'menu';
    if (inMenu && before === 'menu') menu.repaint();
    controls.mouseLook = inMenu || !hasMouse ? 'off' : state;
    if (inMenu !== (before === 'menu')) {
      controls.inputEnabled = !inMenu;
      document.body.classList.toggle('in-menu', inMenu);
      if (inMenu) {
        controls.releaseInput();
        if (!session.away) hints.learn('menu');
        menu.show(firstPage);
      } else menu.hide();
    }
    document.body.classList.toggle('playing', !inMenu && hasMouse);
    before = state;
  };
  apply();

  const openMenu = (page: Page = 'main') => {
    if (session.state === 'menu') return menu.show(page);
    firstPage = page;
    session.open();
    firstPage = 'main';
  };

  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) session.lockGained();
    else session.lockLost();
  });
  document.addEventListener('pointerlockerror', () => session.lockRefused());
  addEventListener('blur', () => session.lost());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) session.lost();
  });
  onFullscreenChange((_on, unasked) => {
    if (unasked && hasMouse) session.fullscreenLost();
    menu.repaint();
  });
  addEventListener('mousedown', () => session.gesture(), true);
  addEventListener('keyup', (e) => e.code === 'Escape' && session.escUp(), true);

  // Capture on window: every prop listens for KeyE on window itself, and only this runs before all of them.
  addEventListener(
    'keydown',
    (e) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        session.escDown(e.repeat);
        return;
      }
      if (session.state === 'menu') {
        e.stopImmediatePropagation();
        menu.onKey(e);
        return;
      }
      session.gesture();
    },
    true,
  );

  addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !e.repeat && !(e.target as HTMLElement).closest?.('button, a, input')) {
      if (inPassage()) skip();
      else subtitles.advance();
      e.preventDefault();
    }
    if (opening.playing) return;
    if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey) openMenu('stations');
    const id = stationForDigit(e);
    if (id) goTo(id);
  });

  const menuBtn = document.getElementById('menu-btn') as HTMLButtonElement;
  menuBtn.hidden = !isTouch;
  menuBtn.addEventListener('click', () => openMenu());

  const paint = () => (menuBtn.textContent = t(UI.menu));
  onLangChange(paint);
  paint();

  let announced = '';
  const announce = (near: Poi | null, hint: string | null) => {
    const key = near ? `${near.id} ${lang()}` : (hint ?? '');
    if (key === announced) return;
    announced = key;
    if (near) voice.announce(`${t(near.title)}. ${t(near.body)}`);
    else if (hint) voice.announce(hint);
  };

  return {
    get state() {
      return session.state;
    },
    beginIntro: () => opening.begin(),
    goTo,
    openMenu,
    update(near, dt) {
      opening.update(dt);
      const passing = inPassage();
      document.body.classList.toggle('flying', passing);
      if (session.state === 'menu') {
        menu.update();
        return;
      }

      if (passing) {
        hints.rebase();
        const line = opening.playing ? UI.titleLine : destination;
        voice.render({ line: line && t(line), under: null, skip: true });
        subtitles.update(null, dt);
        return;
      }
      destination = null;
      subtitles.update(near, dt);
      const hint = subtitles.talking ? null : hints.current;
      hints.update(dt, hint !== null);
      voice.render({ line: subtitles.line ?? hint, under: near ? hint : null, skip: false });
      announce(near, hint);
    },
  };
}
