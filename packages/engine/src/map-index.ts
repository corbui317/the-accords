import { splitNode } from './validate-map.ts';
import type { Coast, Destination, MapData, NationId, ProvinceData, ProvinceId } from './types.ts';

/** Fast lookups over a Map, built once per Map object. */
export class MapIndex {
  private readonly provinceById = new Map<ProvinceId, ProvinceData>();
  private readonly armyNeighbours = new Map<ProvinceId, Set<ProvinceId>>();
  private readonly fleetNodes = new Map<string, Set<string>>();

  readonly map: MapData;

  constructor(map: MapData) {
    this.map = map;
    for (const province of map.provinces) this.provinceById.set(province.id, province);
    for (const [from, list] of Object.entries(map.armyAdjacency)) {
      this.armyNeighbours.set(from, new Set(list));
    }
    for (const [from, list] of Object.entries(map.fleetAdjacency)) {
      this.fleetNodes.set(from, new Set(list));
    }
  }

  province(id: ProvinceId): ProvinceData | undefined {
    return this.provinceById.get(id);
  }

  isSea(id: ProvinceId): boolean {
    return this.provinceById.get(id)?.kind === 'sea';
  }

  isCoastal(id: ProvinceId): boolean {
    return this.provinceById.get(id)?.kind === 'coastal';
  }

  /** The coasts of a two-coast Province, or an empty list. */
  coasts(id: ProvinceId): Coast[] {
    return this.provinceById.get(id)?.coasts ?? [];
  }

  armyAdjacent(from: ProvinceId, to: ProvinceId): boolean {
    return this.armyNeighbours.get(from)?.has(to) ?? false;
  }

  armyDestinations(from: ProvinceId): ProvinceId[] {
    return [...(this.armyNeighbours.get(from) ?? [])];
  }

  private nodesOf(province: ProvinceId, coast: Coast | undefined): string[] {
    const coasts = this.coasts(province);
    if (coasts.length === 0) return [province];
    return coast === undefined ? coasts.map((c) => `${province}/${c}`) : [`${province}/${coast}`];
  }

  /** Where a Fleet standing on a Province (and coast) can move, one entry per reachable coast. */
  fleetDestinations(from: ProvinceId, coast?: Coast): Destination[] {
    const seen = new Set<string>();
    const result: Destination[] = [];
    for (const node of this.nodesOf(from, coast)) {
      for (const target of this.fleetNodes.get(node) ?? []) {
        if (seen.has(target)) continue;
        seen.add(target);
        const { province, coast: targetCoast } = splitNode(target);
        result.push(targetCoast === undefined ? { province } : { province, coast: targetCoast });
      }
    }
    return result;
  }

  /** Whether a Fleet could move into a Province, whichever coast it would enter. */
  fleetCanReach(from: ProvinceId, coast: Coast | undefined, to: ProvinceId): boolean {
    return this.fleetDestinations(from, coast).some((d) => d.province === to);
  }

  /** Sea Provinces a Province touches for Fleets, on any coast. */
  adjacentSeas(province: ProvinceId): ProvinceId[] {
    return this.fleetDestinations(province)
      .map((d) => d.province)
      .filter((id) => this.isSea(id));
  }

  homeSupplyCenters(nation: NationId): ProvinceId[] {
    return this.map.provinces.filter((p) => p.supplyCenter && p.home === nation).map((p) => p.id);
  }
}

const cache = new WeakMap<MapData, MapIndex>();

export function indexOf(map: MapData): MapIndex {
  let index = cache.get(map);
  if (!index) {
    index = new MapIndex(map);
    cache.set(map, index);
  }
  return index;
}
