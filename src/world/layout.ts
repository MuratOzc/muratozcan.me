/**
 * Placement numbers shared between the world and the map of it.
 *
 * The architecture station's globe draws the world from the same tables the
 * world is built from, so anything it needs has to live somewhere both can
 * import. Putting these in world/stations.ts instead would close a cycle
 * through props/exhibits.ts.
 */

import { STATIONS } from '../content/stations';

/** How far off the path centre line an exhibit stands, in authored units. */
export const EXHIBIT_LATERAL = 5.0;

/**
 * The lone cameras along the route, as [along, lateral] in authored units.
 *
 * Two only. Any more and they stop reading as a detail you missed and start
 * reading as set dressing. One near the start and one near the end means both
 * get passed twice.
 */
export const SENTRIES: Array<[number, number]> = [
  [13.0, -7.2],
  [56.5, 7.2],
];

export interface Landing {
  at: [number, number];
  look: [number, number];
  pitch: number;
}

/** The portrait stands on the path two units short of this one. */
const STAND_BACK: Record<string, number> = { frontend: 1.35 };

/** Keep 1.5 units around each `at` clear, and the line from `at` to `look`. */
export const LANDINGS: Record<string, Landing> = {
  spawn: { at: [0, 0], look: [10, 0], pitch: 0 },
  chess: { at: [0, 12.6], look: [0, 15.7], pitch: -0.12 },
  easels: { at: [0, -11.6], look: [0, -15.7], pitch: -0.02 },
  ...Object.fromEntries(
    STATIONS.map((s): [string, Landing] => [
      s.id,
      {
        at: [s.at - (STAND_BACK[s.id] ?? 2), 0],
        look: [s.at, Math.sign(s.lateral) * 3.6],
        pitch: 0,
      },
    ]),
  ),
};
