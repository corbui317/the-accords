import type { Results } from '@accords/engine';
import type { Highlight, Mark } from './Board';

// Turning a resolved Phase into what the Map shows: arrows for Moves, Supports and Convoys
// (marked failed when they did not work), emphasis on dislodged Units and standoffs.

const seasons: Record<string, number> = { spring: 0, autumn: 1, winter: 2 };
const kinds: Record<string, number> = { orders: 0, retreats: 1, adjustments: 2 };

/** Phases in the order they were played. Deadlines are no guide: kinds have different lengths. */
export function sortPhases<
  T extends { year: number; season: string; kind: string; created_at?: string },
>(phases: T[]): T[] {
  return [...phases].sort(
    (a, b) =>
      a.year - b.year ||
      (seasons[a.season] ?? 0) - (seasons[b.season] ?? 0) ||
      (kinds[a.kind] ?? 0) - (kinds[b.kind] ?? 0) ||
      // A finished Game's last row repeats the position of the Phase that ended it.
      Date.parse(a.created_at ?? '') - Date.parse(b.created_at ?? '') ||
      0,
  );
}

export function resultMarks(results: Results): Mark[] {
  const marks: Mark[] = [];
  for (const { order, outcome, implicit } of results.orders) {
    if (implicit) continue;
    const failed = outcome !== 'succeeded';
    if (order.kind === 'move' || order.kind === 'retreat') {
      marks.push({
        kind: 'move',
        nation: order.nation,
        from: order.unit.province,
        to: order.to,
        failed,
      });
    } else if (order.kind === 'support') {
      marks.push({
        kind: 'support',
        nation: order.nation,
        from: order.unit.province,
        to: order.to ?? order.target.province,
        failed,
      });
    } else if (order.kind === 'convoy') {
      marks.push({
        kind: 'convoy',
        nation: order.nation,
        from: order.unit.province,
        to: order.to,
        failed,
      });
    }
  }
  return marks;
}

export function resultHighlights(results: Results): Record<string, Highlight> {
  const out: Record<string, Highlight> = {};
  for (const s of results.standoffs) out[s] = 'standoff';
  for (const d of results.dislodged) out[d.unit.province] = 'dislodged';
  return out;
}
