import type { Adjudication, GameState, MapData, Order, OrderResult, Unit } from './types.js';

export function adjudicate(map: MapData, state: GameState, orders: Order[]): Adjudication {
  void map;
  const results: OrderResult[] = [];
  const units: Unit[] = [];
  for (const unit of state.units) {
    const order = orders.find((o) => o.unit.province === unit.province);
    if (order?.kind === 'move') {
      units.push({ ...unit, province: order.to });
      results.push({ order, outcome: 'succeeded' });
    } else {
      units.push({ ...unit });
      results.push(
        order
          ? { order, outcome: 'succeeded' }
          : {
              order: {
                kind: 'hold',
                nation: unit.nation,
                unit: { type: unit.type, province: unit.province },
              },
              outcome: 'succeeded',
              implicit: true,
            },
      );
    }
  }
  const nextState: GameState = {
    ...state,
    season: state.season === 'spring' ? 'autumn' : 'spring',
    year: state.season === 'autumn' ? state.year + 1 : state.year,
    units,
  };
  return { results: { orders: results, dislodged: [], standoffs: [] }, nextState };
}
