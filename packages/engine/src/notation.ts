import type { Coast, NationId, Order, ProvinceId, UnitRef } from './types.js';

/**
 * The short text notation for Orders, used in tests and later by the UI:
 *
 *   A par H                 Hold            F stp/sc H
 *   A par - bur             Move            F spa/nc - mao      A lon - nwy via convoy
 *   A mar S A par - bur     Support a Move  A mar S A par H     Support a Hold
 *   F nth C A lon - nwy     Convoy
 *   A par R bur             Retreat         A par D             Disband
 *   build A par             Build           build F stp/sc
 */
export class OrderParseError extends Error {
  constructor(text: string, detail: string) {
    super(`Cannot read order "${text}": ${detail}`);
    this.name = 'OrderParseError';
  }
}

interface Place {
  province: ProvinceId;
  coast?: Coast;
}

function parsePlace(token: string): Place | undefined {
  const match = /^([a-z][a-z0-9_]*)(?:\/([a-z]+))?$/.exec(token.toLowerCase());
  if (!match) return undefined;
  const province = match[1] as ProvinceId;
  return match[2] === undefined ? { province } : { province, coast: match[2] };
}

function placeText(place: Place): string {
  return place.coast === undefined ? place.province : `${place.province}/${place.coast}`;
}

function unitRefAt(tokens: string[], index: number): UnitRef | undefined {
  const letter = tokens[index]?.toUpperCase();
  const token = tokens[index + 1];
  if ((letter !== 'A' && letter !== 'F') || token === undefined) return undefined;
  const place = parsePlace(token);
  if (!place) return undefined;
  const ref: UnitRef = { type: letter === 'A' ? 'army' : 'fleet', province: place.province };
  if (place.coast !== undefined) ref.coast = place.coast;
  return ref;
}

export function parseOrder(text: string, nation: NationId): Order {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  const fail = (detail: string): never => {
    throw new OrderParseError(text, detail);
  };
  const keyword = (index: number): string | undefined => tokens[index]?.toUpperCase();

  if (keyword(0) === 'BUILD') {
    const unit = unitRefAt(tokens, 1);
    if (!unit || tokens.length !== 3) return fail('expected "build A prov" or "build F prov"');
    return { kind: 'build', nation, unit };
  }

  const unit = unitRefAt(tokens, 0);
  if (!unit) return fail('expected a Unit such as "A par" or "F stp/sc"');
  const verb = keyword(2);
  const placeAt = (index: number): Place => {
    const token = tokens[index];
    const place = token === undefined ? undefined : parsePlace(token);
    return place ?? fail('expected a Province');
  };
  const expectLength = (length: number): void => {
    if (tokens.length !== length) fail('unexpected extra words');
  };

  switch (verb) {
    case 'H':
      expectLength(3);
      return { kind: 'hold', nation, unit };
    case 'D':
      expectLength(3);
      return { kind: 'disband', nation, unit };
    case 'R': {
      const to = placeAt(3);
      expectLength(4);
      return to.coast === undefined
        ? { kind: 'retreat', nation, unit, to: to.province }
        : { kind: 'retreat', nation, unit, to: to.province, toCoast: to.coast };
    }
    case '-': {
      const to = placeAt(3);
      const via = keyword(4) === 'VIA' && keyword(5) === 'CONVOY';
      expectLength(via ? 6 : 4);
      const order: Order = { kind: 'move', nation, unit, to: to.province };
      if (to.coast !== undefined) order.toCoast = to.coast;
      if (via) order.viaConvoy = true;
      return order;
    }
    case 'S': {
      const target = unitRefAt(tokens, 3);
      if (!target) return fail('expected the supported Unit');
      if (tokens.length === 5 || (tokens.length === 6 && keyword(5) === 'H')) {
        return { kind: 'support', nation, unit, target };
      }
      if (keyword(5) === '-') {
        const to = placeAt(6);
        expectLength(7);
        return { kind: 'support', nation, unit, target, to: to.province };
      }
      return fail('expected "-", "H" or nothing after the supported Unit');
    }
    case 'C': {
      const target = unitRefAt(tokens, 3);
      if (!target || keyword(5) !== '-') return fail('expected "C A prov - prov"');
      const to = placeAt(6);
      expectLength(7);
      return { kind: 'convoy', nation, unit, target, to: to.province };
    }
    default:
      return fail('expected H, -, S, C, R or D after the Unit');
  }
}

function unitText(unit: UnitRef): string {
  return `${unit.type === 'army' ? 'A' : 'F'} ${placeText(unit)}`;
}

export function formatOrder(order: Order): string {
  switch (order.kind) {
    case 'hold':
      return `${unitText(order.unit)} H`;
    case 'disband':
      return `${unitText(order.unit)} D`;
    case 'move': {
      const via = order.viaConvoy ? ' via convoy' : '';
      return `${unitText(order.unit)} - ${placeText({ province: order.to, ...coastOf(order.toCoast) })}${via}`;
    }
    case 'support':
      return order.to === undefined
        ? `${unitText(order.unit)} S ${unitText(order.target)} H`
        : `${unitText(order.unit)} S ${unitText(order.target)} - ${order.to}`;
    case 'convoy':
      return `${unitText(order.unit)} C ${unitText(order.target)} - ${order.to}`;
    case 'retreat':
      return `${unitText(order.unit)} R ${placeText({ province: order.to, ...coastOf(order.toCoast) })}`;
    case 'build':
      return `build ${unitText(order.unit)}`;
  }
}

function coastOf(coast: Coast | undefined): { coast?: Coast } {
  return coast === undefined ? {} : { coast };
}
