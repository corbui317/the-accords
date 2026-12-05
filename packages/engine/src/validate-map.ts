import type { MapData, ProvinceData } from './types.js';

export type MapProblemCode =
  | 'duplicate-id'
  | 'unknown-province'
  | 'unknown-nation'
  | 'unknown-coast'
  | 'asymmetric-adjacency'
  | 'army-adjacency-sea'
  | 'fleet-adjacency-inland'
  | 'coasts-on-non-coastal'
  | 'fleet-adjacency-needs-coast'
  | 'home-not-supply-center'
  | 'no-supply-centers'
  | 'start-unit-not-home'
  | 'start-unit-wrong-kind'
  | 'start-unit-needs-coast'
  | 'start-units-overlap';

export interface MapProblem {
  code: MapProblemCode;
  message: string;
}

/** Splits a Fleet adjacency node such as "spa/nc" into its Province id and coast. */
export function splitNode(node: string): { province: string; coast?: string } {
  const slash = node.indexOf('/');
  return slash < 0
    ? { province: node }
    : { province: node.slice(0, slash), coast: node.slice(slash + 1) };
}

/** Returns every problem found in a Map file. An empty list means the Map is sound. */
export function validateMap(map: MapData): MapProblem[] {
  const problems: MapProblem[] = [];
  const report = (code: MapProblemCode, message: string): void => {
    problems.push({ code, message });
  };

  const nationIds = new Set<string>();
  for (const nation of map.nations) {
    if (nationIds.has(nation.id)) report('duplicate-id', `Nation id "${nation.id}" is used twice`);
    nationIds.add(nation.id);
  }

  const provinces = new Map<string, ProvinceData>();
  for (const province of map.provinces) {
    if (provinces.has(province.id)) {
      report('duplicate-id', `Province id "${province.id}" is used twice`);
      continue;
    }
    provinces.set(province.id, province);
  }

  for (const province of provinces.values()) {
    if (province.coasts && province.coasts.length > 0 && province.kind !== 'coastal') {
      report('coasts-on-non-coastal', `Province "${province.id}" has coasts but is not coastal`);
    }
    if (province.home !== undefined) {
      if (!province.supplyCenter) {
        report(
          'home-not-supply-center',
          `Province "${province.id}" is a home of "${province.home}" but is not a Supply Center`,
        );
      }
      if (!nationIds.has(province.home)) {
        report(
          'unknown-nation',
          `Province "${province.id}" has unknown home Nation "${province.home}"`,
        );
      }
    }
  }
  if (![...provinces.values()].some((p) => p.supplyCenter)) {
    report('no-supply-centers', 'The Map has no Supply Centers');
  }

  // Army adjacency.
  const seenPairs = new Set<string>();
  for (const [from, list] of Object.entries(map.armyAdjacency)) {
    const fromProvince = provinces.get(from);
    if (!fromProvince) {
      report('unknown-province', `Army adjacency lists unknown Province "${from}"`);
      continue;
    }
    for (const to of list) {
      const toProvince = provinces.get(to);
      if (!toProvince) {
        report('unknown-province', `Army adjacency of "${from}" lists unknown Province "${to}"`);
        continue;
      }
      if (!map.armyAdjacency[to]?.includes(from)) {
        report(
          'asymmetric-adjacency',
          `Army adjacency: "${from}" lists "${to}" but "${to}" does not list "${from}"`,
        );
      }
      for (const [near, far] of [
        [fromProvince, toProvince],
        [toProvince, fromProvince],
      ] as const) {
        const key = `army:${[near.id, far.id].sort().join('|')}`;
        if (near.kind === 'sea' && !seenPairs.has(key)) {
          seenPairs.add(key);
          report(
            'army-adjacency-sea',
            `Army adjacency between "${from}" and "${to}" touches sea Province "${near.id}"`,
          );
        }
      }
    }
  }

  // Fleet adjacency, written in nodes: "id" or "id/coast".
  const checkNode = (node: string, context: string): ProvinceData | undefined => {
    const { province: id, coast } = splitNode(node);
    const province = provinces.get(id);
    if (!province) {
      report('unknown-province', `Fleet adjacency ${context} names unknown Province "${id}"`);
      return undefined;
    }
    const twoCoast = province.coasts !== undefined && province.coasts.length > 0;
    if (coast !== undefined && !province.coasts?.includes(coast)) {
      report(
        'unknown-coast',
        `Fleet adjacency ${context} names coast "${coast}", which "${id}" lacks`,
      );
    } else if (coast === undefined && twoCoast) {
      report(
        'fleet-adjacency-needs-coast',
        `Fleet adjacency ${context} uses "${id}", which has two coasts, without naming one`,
      );
    }
    return province;
  };
  for (const [from, list] of Object.entries(map.fleetAdjacency)) {
    const fromProvince = checkNode(from, `from "${from}"`);
    for (const to of list) {
      const toProvince = checkNode(to, `of "${from}"`);
      if (!fromProvince || !toProvince) continue;
      if (!map.fleetAdjacency[to]?.includes(from)) {
        report(
          'asymmetric-adjacency',
          `Fleet adjacency: "${from}" lists "${to}" but "${to}" does not list "${from}"`,
        );
      }
      for (const near of [fromProvince, toProvince]) {
        const key = `fleet:${[from, to].sort().join('|')}:${near.id}`;
        if (near.kind === 'land' && !seenPairs.has(key)) {
          seenPairs.add(key);
          report(
            'fleet-adjacency-inland',
            `Fleet adjacency between "${from}" and "${to}" touches inland Province "${near.id}"`,
          );
        }
      }
    }
  }

  // Starting Units.
  const occupied = new Set<string>();
  for (const unit of map.startingUnits) {
    const where = `starting ${unit.type} of "${unit.nation}" on "${unit.province}"`;
    const province = provinces.get(unit.province);
    if (!province) {
      report('unknown-province', `The ${where} is on an unknown Province`);
      continue;
    }
    if (!nationIds.has(unit.nation)) {
      report('unknown-nation', `The ${where} belongs to an unknown Nation`);
    }
    if (occupied.has(unit.province)) {
      report('start-units-overlap', `Two starting Units share Province "${unit.province}"`);
    }
    occupied.add(unit.province);
    if (province.home !== unit.nation) {
      report('start-unit-not-home', `The ${where} is not on a home Supply Center of its Nation`);
    }
    const wrongKind =
      (unit.type === 'army' && province.kind === 'sea') ||
      (unit.type === 'fleet' && province.kind === 'land');
    if (wrongKind) {
      report('start-unit-wrong-kind', `The ${where} cannot stand on a ${province.kind} Province`);
      continue;
    }
    if (unit.type === 'fleet' && province.coasts && province.coasts.length > 0) {
      if (unit.coast === undefined) {
        report('start-unit-needs-coast', `The ${where} must name a coast`);
      } else if (!province.coasts.includes(unit.coast)) {
        report(
          'unknown-coast',
          `The ${where} names coast "${unit.coast}", which the Province lacks`,
        );
      }
    }
  }

  return problems;
}
