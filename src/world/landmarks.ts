import { type GyroVector, type HyperObject, type HyperWorld } from '../engine';
import { CHESS } from '../content/landmarks';
import { units, type Poi } from './placement';
import { buildChessTable } from './props/chess';
import { buildEasels } from './props/easels';
import { buildTriangle, triangleCenter } from './props/triangle';

/**
 * Things that live OFF the path.
 *
 * The stations make the argument; the landmarks are the personality. They sit
 * out on the lawn so that leaving the path is rewarded — the visitor who
 * wanders finds the chess table, and the visitor who crosses a painted line
 * eventually finds out what the line was.
 */

export interface Landmarks {
  objects: HyperObject[];
  pois: Poi[];
  /** Called every frame; how landmarks animate. */
  tickers: Array<(worldGV: GyroVector, dt: number) => void>;
}

export function buildLandmarks(world: HyperWorld): Landmarks {
  const objects: HyperObject[] = [];
  const pois: Poi[] = [];
  const tickers: Landmarks['tickers'] = [];

  // ---- the triangle with three right angles
  const triangle = buildTriangle(world);
  objects.push(...triangle.objects);
  if (triangle.poi) {
    pois.push(triangle.poi);
  }

  // ---- the chess table, dead centre of the triangle: wander in past the
  // painted lines and there is a game being lost, over and over.
  const centre = triangleCenter();
  const chess = buildChessTable(world, centre.gv, centre.yaw);
  objects.push(chess.object);
  tickers.push(chess.tick);
  pois.push({
    id: 'chess',
    ...CHESS,
    gv: centre.gv,
    radius: units(5),
  });

  // ---- the easels, ringed around the left pole: the exact mirror of the chess
  // table on the right one. The path argues that the job is the whole person;
  // these are there to disagree.
  const easels = buildEasels(world);
  objects.push(...easels.objects);
  pois.push(easels.poi);

  return { objects, pois, tickers };
}
