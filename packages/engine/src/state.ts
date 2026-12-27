import type { GameState, MapData, NationId, Unit } from './types.ts';

export function initialState(map: MapData): GameState {
  const supplyCenters: Record<string, NationId> = {};
  for (const province of map.provinces) {
    if (province.supplyCenter && province.home !== undefined) {
      supplyCenters[province.id] = province.home;
    }
  }
  const units: Unit[] = map.startingUnits.map((start) => {
    const unit: Unit = { nation: start.nation, type: start.type, province: start.province };
    if (start.coast !== undefined) unit.coast = start.coast;
    return unit;
  });
  return {
    year: map.firstYear,
    season: 'spring',
    phase: 'orders',
    units,
    supplyCenters,
    dislodged: [],
    standoffs: [],
    eliminated: [],
    civilDisorder: [],
    finished: false,
  };
}
