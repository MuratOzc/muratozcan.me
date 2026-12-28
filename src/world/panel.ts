import type { GyroVector } from '../engine';
import { distanceToViewer, type Poi } from './placement';

const TAKEOVER = 0.08;

/**
 * Which place the viewer is at.
 *
 * Walking is the only interaction: get near something and it has its say, walk
 * away and it stops. One at a time, whichever is nearest and in range.
 */
export class ProximityPanel {
  private current: Poi | null = null;

  update(pois: Poi[], worldGV: GyroVector): Poi | null {
    let best: Poi | null = null;
    let bestRatio = Infinity;

    for (const poi of pois) {
      const d = distanceToViewer(poi.gv, worldGV);
      // Compare as a fraction of each POI's own radius, so a small marker you
      // are standing on beats a large landmark that is merely near.
      const ratio = d / poi.radius;
      const handicapped = poi === this.current ? ratio - TAKEOVER : ratio;
      if (ratio < 1 && handicapped < bestRatio) {
        bestRatio = handicapped;
        best = poi;
      }
    }

    this.current = best;
    return best;
  }
}
