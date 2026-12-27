import type { MapData } from '@accords/engine';
import europeData from '../data/europe.json' with { type: 'json' };
import orrenmarkData from '../data/orrenmark.json' with { type: 'json' };

/** Europe, 1901: 7 Nations, 34 Supply Centers, 22 starting Units. Data only, so Node can load it. */
export const europe = europeData as MapData;

/** Orrenmark, Year 1: 7 Nations, 35 Supply Centers, 21 starting Units. */
export const orrenmark = orrenmarkData as MapData;

/** Every Map a Game can be played on, by Map id; the first is the default. */
export const catalogue: Record<string, MapData> = {
  [europe.id]: europe,
  [orrenmark.id]: orrenmark,
};
