import { describe, expect, it } from 'vitest';
import { validateMap, type MapData } from '../src/index.js';
import { tinyMap } from './fixtures/tiny-map.js';

function broken(change: (map: MapData) => void): MapData {
  const copy = structuredClone(tinyMap);
  change(copy);
  return copy;
}

describe('validateMap', () => {
  it('accepts a sound Map', () => {
    expect(validateMap(tinyMap)).toEqual([]);
  });

  it('names an asymmetric adjacency', () => {
    const problems = validateMap(broken((m) => (m.armyAdjacency.far = [])));
    expect(problems).toEqual([
      expect.objectContaining({
        code: 'asymmetric-adjacency',
        message: expect.stringContaining('mid'),
      }),
    ]);
    expect(problems[0]?.message).toContain('far');
  });

  it('names an asymmetric Fleet adjacency', () => {
    const problems = validateMap(broken((m) => (m.fleetAdjacency.bay = [])));
    expect(problems.map((p) => p.code)).toEqual(['asymmetric-adjacency']);
  });

  it('names an Army adjacency that touches a sea Province', () => {
    const problems = validateMap(
      broken((m) => {
        m.armyAdjacency.cst = ['mid', 'bay'];
        m.armyAdjacency.bay = ['cst'];
      }),
    );
    expect(problems.map((p) => p.code)).toEqual(['army-adjacency-sea']);
    expect(problems[0]?.message).toContain('bay');
  });

  it('names a Fleet adjacency that touches an inland Province', () => {
    const problems = validateMap(
      broken((m) => {
        m.fleetAdjacency.cst = ['bay', 'mid'];
        m.fleetAdjacency.mid = ['cst'];
      }),
    );
    expect(problems.map((p) => p.code)).toEqual(['fleet-adjacency-inland']);
    expect(problems[0]?.message).toContain('mid');
  });

  it('names coasts on a Province that is not coastal', () => {
    const problems = validateMap(
      broken((m) => {
        const mid = m.provinces.find((p) => p.id === 'mid');
        if (mid) mid.coasts = ['nc', 'sc'];
      }),
    );
    expect(problems.map((p) => p.code)).toEqual(['coasts-on-non-coastal']);
    expect(problems[0]?.message).toContain('mid');
  });

  it('names a Fleet adjacency from a two-coast Province that is not tied to a coast', () => {
    const problems = validateMap(
      broken((m) => {
        const cst = m.provinces.find((p) => p.id === 'cst');
        if (cst) cst.coasts = ['nc', 'sc'];
      }),
    );
    expect(problems.map((p) => p.code)).toEqual([
      'fleet-adjacency-needs-coast',
      'fleet-adjacency-needs-coast',
    ]);
    expect(problems[0]?.message).toContain('cst');
  });

  it('names a Fleet adjacency that names a coast the Province does not have', () => {
    const problems = validateMap(
      broken((m) => {
        m.fleetAdjacency['cst/nc'] = ['bay'];
      }),
    );
    expect(problems.map((p) => p.code)).toContain('unknown-coast');
  });

  it('names a home Supply Center that is not a Supply Center', () => {
    const problems = validateMap(
      broken((m) => {
        const hom = m.provinces.find((p) => p.id === 'hom');
        if (hom) delete hom.supplyCenter;
      }),
    );
    expect(problems.map((p) => p.code)).toEqual(['home-not-supply-center']);
    expect(problems[0]?.message).toContain('hom');
  });

  it("names a starting Unit outside its Nation's home Provinces", () => {
    const problems = validateMap(
      broken((m) => {
        const unit = m.startingUnits[0];
        if (unit) unit.province = 'mid';
      }),
    );
    expect(problems.map((p) => p.code)).toEqual(['start-unit-not-home']);
  });

  it('names a starting Fleet on a Province it cannot occupy', () => {
    const problems = validateMap(
      broken((m) => {
        const unit = m.startingUnits[0];
        if (unit) unit.type = 'fleet';
      }),
    );
    expect(problems.map((p) => p.code)).toEqual(['start-unit-wrong-kind']);
    expect(problems[0]?.message).toContain('hom');
  });

  it('names a starting Fleet in a two-coast Province with no coast', () => {
    const problems = validateMap(
      broken((m) => {
        const hom = m.provinces.find((p) => p.id === 'cst');
        if (hom) {
          hom.kind = 'coastal';
          hom.supplyCenter = true;
          hom.home = 'red';
          hom.coasts = ['nc', 'sc'];
        }
        m.fleetAdjacency = { 'cst/nc': ['bay'], 'cst/sc': ['bay'], bay: ['cst/nc', 'cst/sc'] };
        m.startingUnits.push({ nation: 'red', type: 'fleet', province: 'cst' });
      }),
    );
    expect(problems.map((p) => p.code)).toEqual(['start-unit-needs-coast']);
  });

  it('names a duplicate Province id', () => {
    const problems = validateMap(
      broken((m) => {
        m.provinces.push({ id: 'mid', name: 'Again', kind: 'land' });
      }),
    );
    expect(problems.map((p) => p.code)).toEqual(['duplicate-id']);
    expect(problems[0]?.message).toContain('mid');
  });

  it('names a duplicate Nation id', () => {
    const problems = validateMap(
      broken((m) => {
        m.nations.push({ id: 'red', name: 'Red again', color: '#f00' });
      }),
    );
    expect(problems.map((p) => p.code)).toEqual(['duplicate-id']);
  });

  it('names an adjacency to a Province that does not exist', () => {
    const problems = validateMap(broken((m) => (m.armyAdjacency.hom = ['mid', 'nowhere'])));
    expect(problems.map((p) => p.code)).toContain('unknown-province');
    expect(problems.find((p) => p.code === 'unknown-province')?.message).toContain('nowhere');
  });

  it('names a home or starting Unit that belongs to an unknown Nation', () => {
    const problems = validateMap(
      broken((m) => {
        const hom = m.provinces.find((p) => p.id === 'hom');
        if (hom) hom.home = 'green';
      }),
    );
    expect(problems.map((p) => p.code)).toContain('unknown-nation');
  });
});
