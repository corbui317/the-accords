import { describe, expect, it } from 'vitest';
import {
  europe,
  europeArt,
  europeSvgText,
  orrenmark,
  orrenmarkArt,
  orrenmarkSvgText,
} from '../src/index.ts';

function inside(poly: [number, number][], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i] as [number, number];
    const [xj, yj] = poly[j] as [number, number];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function points(d: string): [number, number][] {
  return [...d.matchAll(/([-\d.]+) ([-\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
}

const drawings = [
  {
    map: europe,
    art: europeArt,
    svg: europeSvgText,
    coasts: ['bul/ec', 'bul/sc', 'spa/nc', 'spa/sc', 'stp/nc', 'stp/sc'],
  },
  { map: orrenmark, art: orrenmarkArt, svg: orrenmarkSvgText, coasts: [] as string[] },
];

describe.each(drawings)('$map.name drawing', ({ map, art, svg, coasts }) => {
  const svgIds = [...svg.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);

  it('is the file the Map data names', () => {
    expect(map.art).toBe(`${map.id}.svg`);
  });

  it('has exactly the ids the Map data calls for: a shape, a label anchor and a Unit anchor per Province, and a Unit anchor per coast', () => {
    const wanted = ['provinces', 'label-anchors', 'unit-anchors'];
    if (art.scenery) wanted.push('scenery');
    wanted.push(
      ...map.provinces.flatMap((p) => [
        p.id,
        `label-${p.id}`,
        `unit-${p.id}`,
        ...(p.coasts ?? []).map((c) => `unit-${p.id}-${c}`),
      ]),
    );
    expect([...svgIds].sort()).toEqual(wanted.sort());
  });

  it('gives each two-coast Province two coast anchors besides its own', () => {
    const coastKeys = Object.keys(art.units).filter((k) => k.includes('/'));
    expect(coastKeys.sort()).toEqual(coasts);
  });

  it('puts every Province label and Unit anchor inside its own shape', () => {
    for (const p of map.provinces) {
      const poly = points(art.shapes[p.id] as string);
      for (const at of [art.labels[p.id], art.units[p.id]]) {
        expect(inside(poly, at?.x ?? -1, at?.y ?? -1), `${p.id} anchor`).toBe(true);
      }
    }
  });

  it('keeps every coast anchor on the drawing', () => {
    for (const at of Object.values(art.units)) {
      expect(at.x).toBeGreaterThan(0);
      expect(at.x).toBeLessThan(art.width);
      expect(at.y).toBeGreaterThan(0);
      expect(at.y).toBeLessThan(art.height);
    }
  });
});

// Europe's straight-edged board is not held to this: some of its adjacencies (coasts, straits)
// are not plain shared borders.
describe('Orrenmark borders', () => {
  const corners = new Map<string, Set<string>>();
  const edges = new Map<string, Set<string>>();
  for (const [id, d] of Object.entries(orrenmarkArt.shapes)) {
    const ring = points(d).map(([x, y]) => `${x} ${y}`);
    corners.set(id, new Set(ring));
    edges.set(id, new Set(ring.map((a, i) => [a, ring[(i + 1) % ring.length]].sort().join('|'))));
  }
  const shared = (a: string, b: string) => [...edges.get(a)!].filter((e) => edges.get(b)!.has(e));
  const seas = orrenmark.provinces.filter((p) => p.kind === 'sea').map((p) => p.id);
  const coastal = (id: string) => seas.some((sea) => shared(id, sea).length > 0);

  it('calls a Province coastal exactly when it borders a sea', () => {
    for (const p of orrenmark.provinces) {
      if (p.kind !== 'sea') expect(p.kind, p.id).toBe(coastal(p.id) ? 'coastal' : 'land');
    }
  });

  it('gives Armies and Fleets a way between two Provinces exactly where the drawing does', () => {
    const army: string[] = [];
    const fleet: string[] = [];
    for (const [i, a] of orrenmark.provinces.entries()) {
      for (const b of orrenmark.provinces.slice(i + 1)) {
        const border = shared(a.id, b.id);
        if (!border.length) continue;
        const pair = [a.id, b.id].sort().join('-');
        const atSea = border
          .flatMap((e) => e.split('|'))
          .some((v) => seas.some((sea) => corners.get(sea)!.has(v)));
        if (a.kind !== 'sea' && b.kind !== 'sea') army.push(pair);
        if (a.kind !== 'land' && b.kind !== 'land' && atSea) fleet.push(pair);
      }
    }
    const listed = (table: Record<string, string[]>) =>
      [
        ...new Set(
          Object.entries(table).flatMap(([a, list]) => list.map((b) => [a, b].sort().join('-'))),
        ),
      ].sort();
    expect(listed(orrenmark.armyAdjacency)).toEqual(army.sort());
    expect(listed(orrenmark.fleetAdjacency)).toEqual(fleet.sort());
  });
});
