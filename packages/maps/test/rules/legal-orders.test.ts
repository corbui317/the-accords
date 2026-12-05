import { europe } from '@accords/maps';
import { describe, expect, it } from 'vitest';
import { adjudicate, formatOrder, initialState, legalOrders } from '@accords/engine';
import { stateFrom } from '@accords/engine/testing';

function legalTexts(setup: string, province: string): string[] {
  const state = stateFrom(europe, setup);
  const unit = state.units.find((u) => u.province === province);
  if (!unit) throw new Error(`No Unit on ${province}`);
  return legalOrders(europe, state, unit).map(formatOrder);
}

describe('legalOrders in an orders Phase', () => {
  it('lists a Hold and every Move an Army can make', () => {
    const texts = legalTexts('france: A par', 'par');
    expect(texts).toContain('A par H');
    for (const to of ['bre', 'bur', 'gas', 'pic']) expect(texts).toContain(`A par - ${to}`);
    expect(texts).not.toContain('A par - mar');
  });

  it('lists one Move per reachable coast for a Fleet entering a two-coast Province', () => {
    const texts = legalTexts('france: F por', 'por');
    expect(texts).toContain('F por - spa/nc');
    expect(texts).toContain('F por - spa/sc');
    expect(texts).toContain('F por - mao');
  });

  it('restricts a Fleet on a coast to the Provinces that coast touches', () => {
    const texts = legalTexts('france: F spa/nc', 'spa');
    expect(texts).toContain('F spa/nc - mao');
    expect(texts).toContain('F spa/nc - gas');
    expect(texts).not.toContain('F spa/nc - gol');
  });

  it('lists Support for Holds and Moves of other Units the supporter could also reach', () => {
    const texts = legalTexts('france: A par, A bur; germany: A mun', 'par');
    expect(texts).toContain('A par S A bur H');
    expect(texts).toContain('A par S A bur - gas');
    expect(texts).toContain('A par S A bur - pic');
    expect(texts).not.toContain('A par S A bur - mun');
  });

  it('accepts none of its own Provinces as a Support destination', () => {
    const texts = legalTexts('france: A par, A bur', 'par');
    expect(texts).not.toContain('A par S A bur - par');
  });
  it('lists nothing for a Unit whose Nation is in Civil Disorder', () => {
    const state = stateFrom(europe, 'france: A par; germany: A mun', { civilDisorder: ['france'] });
    const unit = state.units.find((u) => u.province === 'par');
    if (!unit) throw new Error('no unit');
    expect(legalOrders(europe, state, unit)).toEqual([]);
  });

  it('lists nothing for a Unit that is not on the board', () => {
    const state = stateFrom(europe, 'france: A par');
    expect(legalOrders(europe, state, { nation: 'france', type: 'army', province: 'bur' })).toEqual(
      [],
    );
    expect(
      legalOrders(europe, state, { nation: 'germany', type: 'army', province: 'par' }),
    ).toEqual([]);
  });
});

describe('legalOrders against adjudicate', () => {
  it('returns only Orders that adjudicate accepts, for every Unit in the starting position', () => {
    const state = initialState(europe);
    let checked = 0;
    for (const unit of state.units) {
      for (const order of legalOrders(europe, state, unit)) {
        const { results } = adjudicate(europe, state, [order]);
        const result = results.orders.find((r) => !r.implicit && r.order === order);
        expect(result, formatOrder(order)).toBeDefined();
        expect(result?.outcome, `${formatOrder(order)}: ${result?.reason}`).not.toBe('invalid');
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(200);
  });

  it('lists every Order that adjudicate accepts for a Unit, as far as Moves and Holds go', () => {
    const state = initialState(europe);
    const unit = state.units.find((u) => u.province === 'lon');
    if (!unit) throw new Error('no unit');
    const texts = new Set(legalOrders(europe, state, unit).map(formatOrder));
    for (const to of europe.provinces.map((p) => p.id)) {
      const { results } = adjudicate(europe, state, [
        { kind: 'move', nation: 'england', unit: { type: 'fleet', province: 'lon' }, to },
      ]);
      const accepted = results.orders.find((r) => !r.implicit)?.outcome !== 'invalid';
      const listed = [...texts].some((t) => t.startsWith(`F lon - ${to}`));
      expect(listed, `Move to ${to}`).toBe(accepted);
    }
  });
});

describe('legalOrders with Convoys', () => {
  const setup = 'england: A lon, F nth, F eng; france: A bre, F mao; germany: A kie, F hel';

  function legalFor(province: string): string[] {
    const state = stateFrom(europe, setup);
    const unit = state.units.find((u) => u.province === province);
    if (!unit) throw new Error(`No Unit on ${province}`);
    return legalOrders(europe, state, unit).map(formatOrder);
  }

  it('lists convoyed Moves for an Army that Fleets at sea could carry', () => {
    const texts = legalFor('lon');
    expect(texts).toContain('A lon - bel');
    expect(texts).toContain('A lon - bre');
    expect(texts).toContain('A lon - bel via convoy');
    expect(texts).not.toContain('A lon - ven');
  });

  it('lists Convoy Orders for a Fleet at sea, for Armies of any Nation', () => {
    const texts = legalFor('nth');
    expect(texts).toContain('F nth C A lon - bel');
    expect(texts).toContain('F nth C A kie - lon');
  });

  it('lists no Convoy Orders for a Fleet in port', () => {
    const state = stateFrom(europe, 'england: A lon, F lvp, F nth');
    const unit = state.units.find((u) => u.province === 'lvp');
    if (!unit) throw new Error('no unit');
    expect(legalOrders(europe, state, unit).some((o) => o.kind === 'convoy')).toBe(false);
  });

  it('only lists Orders that adjudicate accepts', () => {
    const state = stateFrom(europe, setup);
    for (const unit of state.units) {
      for (const order of legalOrders(europe, state, unit)) {
        const { results } = adjudicate(europe, state, [order]);
        const result = results.orders.find((r) => !r.implicit && r.order === order);
        expect(result?.outcome, `${formatOrder(order)}: ${result?.reason}`).not.toBe('invalid');
      }
    }
  });
});
