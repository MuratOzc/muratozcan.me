import type { Localized } from '../content/i18n';
import { STATIONS } from '../content/stations';
import { UI } from '../content/ui';

export interface Place {
  id: string;
  n?: number;
  name: Localized;
}

export const PLACES: Place[] = [
  ...STATIONS.map((s) => ({ id: s.id, n: s.n, name: s.title })),
  { id: 'spawn', name: UI.placeSpawn },
  { id: 'chess', name: UI.placeChess },
  { id: 'easels', name: UI.placeEasels },
];
