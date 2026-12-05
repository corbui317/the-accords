import type { MapData } from '@accords/engine';
import europeData from '../data/europe.json';
import europeSvg from '../data/europe.svg?raw';
import { parseArt } from './art.js';

export { parseArt } from './art.js';
export type { MapArt, Point } from './art.js';

/** Europe, 1901: 7 Nations, 34 Supply Centers, 22 starting Units. */
export const europe = europeData as MapData;

/** The SVG drawing of Europe (the file the Map data's `art` field names). */
export const europeSvgText: string = europeSvg;
export const europeArt = parseArt(europeSvg);
