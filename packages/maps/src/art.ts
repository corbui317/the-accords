/** A point on the drawing, in the SVG's own units. */
export interface Point {
  x: number;
  y: number;
}

/** What the web app needs from a Map's drawing. Keys are Province ids. */
export interface MapArt {
  width: number;
  height: number;
  /** SVG path data of each Province's shape. */
  shapes: Record<string, string>;
  /** Where each Province's name goes. */
  labels: Record<string, Point>;
  /**
   * Where a Unit stands. A Province has an entry under its id, and a two-coast Province has two
   * more, under "id/coast" (for example "spa/nc"), where a Fleet on that coast stands.
   */
  units: Record<string, Point>;
  /** Mountains nobody can enter: the ground they cover and the peaks on it, as SVG path data. */
  scenery?: { ground: string; peaks: string };
}

/**
 * Reads a Map's SVG. The drawing keeps to one fixed layout (see scripts/draw-europe-map.mjs):
 * a `<path id="vie" d="...">` per Province, and `<circle id="label-vie">` and
 * `<circle id="unit-vie">` (`unit-spa-nc` for a coast) as anchor points.
 */
export function parseArt(svg: string): MapArt {
  const box = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  const art: MapArt = {
    width: Number(box?.[1]),
    height: Number(box?.[2]),
    shapes: {},
    labels: {},
    units: {},
  };
  for (const m of svg.matchAll(/<path id="([^"]+)"[^>]* d="([^"]+)"/g)) {
    art.shapes[m[1] as string] = m[2] as string;
  }
  for (const m of svg.matchAll(
    /<circle id="(label|unit)-([^"]+)" cx="([-\d.]+)" cy="([-\d.]+)"/g,
  )) {
    const at = { x: Number(m[3]), y: Number(m[4]) };
    if (m[1] === 'label') art.labels[m[2] as string] = at;
    else art.units[(m[2] as string).replace('-', '/')] = at;
  }
  const ground = /<path class="ground" d="([^"]+)"/.exec(svg)?.[1];
  const peaks = /<path class="peaks" d="([^"]+)"/.exec(svg)?.[1];
  if (ground && peaks) art.scenery = { ground, peaks };
  return art;
}
