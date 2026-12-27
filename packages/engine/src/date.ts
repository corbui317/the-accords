import type { Season } from './types.ts';

const seasonName: Record<Season, string> = { spring: 'Spring', autumn: 'Autumn', winter: 'Winter' };

/** The date a Player reads. A low year belongs to an invented calendar, so it is named as one. */
export function formatDate(season: Season, year: number): string {
  return year < 1000 ? `${seasonName[season]}, Year ${year}` : `${seasonName[season]} ${year}`;
}
