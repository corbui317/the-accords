import europeSvg from '../data/europe.svg?raw';
import { parseArt } from './art.ts';

export { parseArt } from './art.ts';
export type { MapArt, Point } from './art.ts';

export { europe } from './data.ts';

/** The SVG drawing of Europe (the file the Map data's `art` field names). */
export const europeSvgText: string = europeSvg;
export const europeArt = parseArt(europeSvg);
