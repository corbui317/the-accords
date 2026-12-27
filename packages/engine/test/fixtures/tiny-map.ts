import type { MapData } from '../../src/index.ts';

/**
 * A five-Province Map for tests that do not need real geography:
 *
 *   hom - mid - far      (hom: red home, far: blue home, mid: neutral Supply Center)
 *          |
 *         cst - bay     (cst coastal Supply Center, bay a sea)
 */
export const tinyMap: MapData = {
  id: 'tiny',
  name: 'Tinyland',
  firstYear: 1901,
  nations: [
    { id: 'red', name: 'Red', color: '#c00' },
    { id: 'blue', name: 'Blue', color: '#00c' },
  ],
  provinces: [
    { id: 'hom', name: 'Homeland', kind: 'land', supplyCenter: true, home: 'red' },
    { id: 'mid', name: 'Midland', kind: 'land', supplyCenter: true },
    { id: 'far', name: 'Farland', kind: 'land', supplyCenter: true, home: 'blue' },
    { id: 'cst', name: 'Coastland', kind: 'coastal' },
    { id: 'bay', name: 'Bay', kind: 'sea' },
  ],
  armyAdjacency: {
    hom: ['mid'],
    mid: ['hom', 'far', 'cst'],
    far: ['mid'],
    cst: ['mid'],
    bay: [],
  },
  fleetAdjacency: {
    cst: ['bay'],
    bay: ['cst'],
  },
  startingUnits: [
    { nation: 'red', type: 'army', province: 'hom' },
    { nation: 'blue', type: 'army', province: 'far' },
  ],
};
