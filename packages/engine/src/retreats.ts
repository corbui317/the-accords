import type { MapIndex } from './map-index.js';
import type { Destination, DislodgedUnit, ProvinceId, Unit } from './types.js';

/**
 * Where a dislodged Unit may retreat: adjacent and enterable, empty, not the Province its
 * attacker came from (unless the attacker came by Convoy), and not left empty by a standoff.
 */
export function retreatOptions(
  ix: MapIndex,
  dislodged: DislodgedUnit,
  units: Unit[],
  standoffs: ProvinceId[],
): Destination[] {
  const { unit } = dislodged;
  const candidates: Destination[] =
    unit.type === 'army'
      ? ix.armyDestinations(unit.province).map((province) => ({ province }))
      : ix.fleetDestinations(unit.province, unit.coast);
  return candidates.filter(({ province }) => {
    if (units.some((u) => u.province === province)) return false;
    if (standoffs.includes(province)) return false;
    if (province === dislodged.from && !dislodged.byConvoy) return false;
    return true;
  });
}
