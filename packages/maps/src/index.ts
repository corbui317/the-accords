import europeSvg from '../data/europe.svg?raw';
import orrenmarkSvg from '../data/orrenmark.svg?raw';
import { parseArt } from './art.ts';
import type { MapArt } from './art.ts';

export { parseArt } from './art.ts';
export type { MapArt, Point } from './art.ts';

export { catalogue, europe, orrenmark } from './data.ts';

/** The SVG drawing of Europe (the file the Map data's `art` field names). */
export const europeSvgText: string = europeSvg;
export const europeArt = parseArt(europeSvg);

export const orrenmarkSvgText: string = orrenmarkSvg;
export const orrenmarkArt = parseArt(orrenmarkSvg);

/** The drawing of each Map in the catalogue, by Map id. */
export const artCatalogue: Record<string, MapArt> = {
  europe: europeArt,
  orrenmark: orrenmarkArt,
};
