import { lang, setLang, t, type Lang, type Localized } from '../content/i18n';
import { UI } from '../content/ui';
import { currentQuality, onQualityChange, type Graphics } from '../quality';
import { onSettingsChange, resetSettings, setSetting, settings, type Settings } from './settings';

/**
 * The settings.
 *
 * Rows are declared, not written out — every control is localized, and the
 * whole body is rebuilt on a language change rather than each row being taught
 * to repaint itself. A settings panel is opened rarely and read once, so the
 * rebuild costs nothing anyone can perceive and it removes the entire class of
 * bug where one label forgets to update.
 */

type Note = Localized | (() => string);

type Row =
  | { kind: 'toggle'; label: Localized; note?: Note; get(): boolean; set(v: boolean): void }
  | {
      kind: 'range';
      label: Localized;
      note?: Note;
      min: number;
      max: number;
      step: number;
      format(v: number): string;
      get(): number;
      set(v: number): void;
    }
  | {
      kind: 'segmented';
      label: Localized;
      note?: Note;
      options: Array<{ value: string; label: Localized }>;
      get(): string;
      set(v: string): void;
    };

interface Group {
  title: Localized;
  rows: Row[];
}

function toggleRow(
  label: Localized,
  key: keyof Settings,
  note?: Localized,
): Row {
  return {
    kind: 'toggle',
    label,
    note,
    get: () => settings()[key] as boolean,
    set: (v) => setSetting(key, v as never),
  };
}

function groups(): Group[] {
  return [
    {
      title: UI.groupGeneral,
      rows: [
        {
          kind: 'segmented',
          label: UI.language,
          options: [
            { value: 'en', label: { en: 'English', tr: 'English' } },
            { value: 'tr', label: { en: 'Türkçe', tr: 'Türkçe' } },
          ],
          get: () => lang(),
          set: (v) => setLang(v as Lang),
        },
        toggleRow(UI.showHelp, 'showHelp'),
        toggleRow(UI.sound, 'sound'),
      ],
    },
    {
      title: UI.groupView,
      rows: [
        {
          kind: 'segmented',
          label: UI.timeOfDay,
          note: UI.timeAutoNote,
          options: [
            { value: 'auto', label: UI.timeAuto },
            { value: 'day', label: UI.timeDay },
            { value: 'sunset', label: UI.timeSunset },
            { value: 'night', label: UI.timeNight },
          ],
          get: () => settings().timeOfDay,
          set: (v) => setSetting('timeOfDay', v as Settings['timeOfDay']),
        },
        {
          kind: 'range',
          label: UI.fov,
          note: UI.fovNote,
          min: 45,
          max: 95,
          step: 1,
          format: (v) => `${v}°`,
          get: () => settings().fov,
          set: (v) => setSetting('fov', v),
        },
      ],
    },
    {
      title: UI.groupControls,
      rows: [
        {
          kind: 'range',
          label: UI.sensitivity,
          min: 0.2,
          max: 3,
          step: 0.1,
          format: (v) => `${v.toFixed(1)}×`,
          get: () => settings().sensitivity,
          set: (v) => setSetting('sensitivity', v),
        },
        toggleRow(UI.invertLook, 'invertLook'),
        toggleRow(UI.headBob, 'headBob'),
      ],
    },
    {
      title: UI.groupPerformance,
      rows: [
        {
          kind: 'segmented',
          label: UI.graphics,
          note: () => {
            if (settings().graphics !== 'auto') return t(UI.graphicsFixedNote);
            const view = document.getElementById('view') as HTMLCanvasElement;
            const shadows = currentQuality().shadowMapSize > 0 ? UI.shadowsOn : UI.shadowsOff;
            return t(UI.graphicsAutoNote)
              .replace('{size}', `${view.width}×${view.height}`)
              .replace('{shadows}', t(shadows));
          },
          options: [
            { value: 'auto', label: UI.graphicsAuto },
            { value: 'low', label: UI.graphicsLow },
            { value: 'medium', label: UI.graphicsMedium },
            { value: 'high', label: UI.graphicsHigh },
          ],
          get: () => settings().graphics,
          set: (v) => setSetting('graphics', v as Graphics),
        },
      ],
    },
    {
      title: UI.groupDeveloper,
      rows: [
        toggleRow(UI.showDetails, 'showDetails'),
        toggleRow(UI.showTests, 'showTests'),
      ],
    },
  ];
}

const liveNotes: Array<() => void> = [];
let rowId = 0;

function renderRow(row: Row): HTMLElement {
  const wrap = document.createElement('div');
  const line = document.createElement('div');
  line.className = 'set-row';

  const label = document.createElement('label');
  const id = `set-${++rowId}`;
  label.id = id;
  label.textContent = t(row.label);
  line.append(label);

  if (row.kind === 'toggle') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'set-check';
    btn.setAttribute('role', 'checkbox');
    btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13 10 19 20 5"/></svg>';
    btn.setAttribute('aria-labelledby', id);
    const paint = () => btn.setAttribute('aria-checked', String(row.get()));
    btn.addEventListener('click', () => {
      row.set(!row.get());
      paint();
    });
    label.addEventListener('click', () => btn.click());
    paint();
    line.append(btn);
  } else if (row.kind === 'range') {
    const value = document.createElement('span');
    value.className = 'set-value';
    const input = document.createElement('input');
    input.type = 'range';
    input.setAttribute('aria-labelledby', id);
    input.min = String(row.min);
    input.max = String(row.max);
    input.step = String(row.step);
    input.value = String(row.get());
    value.textContent = row.format(row.get());
    const fill = () => {
      const k = (Number(input.value) - row.min) / (row.max - row.min);
      input.style.setProperty('--fill', `${k * 100}%`);
    };
    input.addEventListener('input', () => {
      const v = Number(input.value);
      row.set(v);
      value.textContent = row.format(v);
      fill();
    });
    fill();
    line.append(value, input);
  } else {
    const seg = document.createElement('div');
    seg.className = 'set-seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-labelledby', id);
    const buttons: HTMLButtonElement[] = [];
    const paint = () => {
      for (const b of buttons) {
        const active = b.dataset.v === row.get();
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', String(active));
      }
    };
    for (const opt of row.options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.v = opt.value;
      b.textContent = t(opt.label);
      b.addEventListener('click', () => {
        row.set(opt.value);
        paint();
      });
      buttons.push(b);
      seg.append(b);
    }
    paint();
    line.append(seg);
  }

  wrap.append(line);
  const source = row.note;
  if (source) {
    const note = document.createElement('p');
    note.className = 'set-note';
    if (typeof source === 'function') {
      const paint = () => {
        note.textContent = source();
      };
      liveNotes.push(paint);
      paint();
    } else {
      note.textContent = t(source);
    }
    wrap.append(note);
  }
  return wrap;
}

export function settingsPage(): HTMLElement {
  const page = document.createElement('div');
  page.className = 'set-page';
  const build = () => {
    liveNotes.length = 0;
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'set-reset';
    reset.textContent = t(UI.reset);
    reset.addEventListener('click', () => {
      resetSettings();
      build();
      page.querySelector<HTMLElement>('.set-reset')?.focus();
    });
    page.replaceChildren(
      ...groups().map((group) => {
        const section = document.createElement('section');
        section.className = 'set-group';
        const h = document.createElement('h3');
        h.textContent = t(group.title);
        section.append(h, ...group.rows.map(renderRow));
        return section;
      }),
      reset,
    );
  };
  build();
  return page;
}

const repaintNotes = () => {
  for (const paint of liveNotes) paint();
};
onQualityChange(repaintNotes);
addEventListener('resize', repaintNotes);
onSettingsChange(repaintNotes);
