import { describe, expect, it } from 'vitest';
import { europe, europeArt, europeSvgText } from '../src/index.js';

const svgIds = [...europeSvgText.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);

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

describe('Europe drawing', () => {
  it('is the file the Map data names', () => {
    expect(europe.art).toBe('europe.svg');
  });

  it('has exactly the ids the Map data calls for: a shape, a label anchor and a Unit anchor per Province, and a Unit anchor per coast', () => {
    const wanted = ['provinces', 'label-anchors', 'unit-anchors'];
    wanted.push(
      ...europe.provinces.flatMap((p) => [
        p.id,
        `label-${p.id}`,
        `unit-${p.id}`,
        ...(p.coasts ?? []).map((c) => `unit-${p.id}-${c}`),
      ]),
    );
    expect([...svgIds].sort()).toEqual(wanted.sort());
  });

  it('gives each two-coast Province two coast anchors besides its own', () => {
    const coastKeys = Object.keys(europeArt.units).filter((k) => k.includes('/'));
    expect(coastKeys.sort()).toEqual(['bul/ec', 'bul/sc', 'spa/nc', 'spa/sc', 'stp/nc', 'stp/sc']);
  });

  it('puts every Province label and Unit anchor inside its own shape', () => {
    for (const p of europe.provinces) {
      const poly = points(europeArt.shapes[p.id] as string);
      for (const at of [europeArt.labels[p.id], europeArt.units[p.id]]) {
        expect(inside(poly, at?.x ?? -1, at?.y ?? -1), `${p.id} anchor`).toBe(true);
      }
    }
  });

  it('keeps every coast anchor on the drawing', () => {
    for (const at of Object.values(europeArt.units)) {
      expect(at.x).toBeGreaterThan(0);
      expect(at.x).toBeLessThan(europeArt.width);
      expect(at.y).toBeGreaterThan(0);
      expect(at.y).toBeLessThan(europeArt.height);
    }
  });
});
