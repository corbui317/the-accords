import { describe, expect, it } from 'vitest';
import { formatOrder, parseOrder } from '../src/index.js';

describe('Order notation', () => {
  const samples = [
    'A par H',
    'F lon H',
    'F stp/sc H',
    'A par - bur',
    'F spa/nc - mao',
    'F con - bul/ec',
    'A lon - nwy via convoy',
    'A mar S A par - bur',
    'A mar S A par H',
    'F mao S F stp/nc - bar',
    'F nth C A lon - nwy',
    'A par R bur',
    'F stp/sc R bot',
    'A par D',
    'build A par',
    'build F stp/sc',
  ];

  it.each(samples)('parse then format gives back "%s"', (text) => {
    expect(formatOrder(parseOrder(text, 'france'))).toBe(text);
  });

  it('reads Province and coast ids in any case as lowercase', () => {
    expect(parseOrder('A Par - Bur', 'france')).toEqual({
      kind: 'move',
      nation: 'france',
      unit: { type: 'army', province: 'par' },
      to: 'bur',
    });
    expect(formatOrder(parseOrder('F STP/SC - BOT', 'russia'))).toBe('F stp/sc - bot');
  });

  it('reads a support without a trailing H as support to hold', () => {
    expect(parseOrder('A mar S A par', 'france')).toEqual({
      kind: 'support',
      nation: 'france',
      unit: { type: 'army', province: 'mar' },
      target: { type: 'army', province: 'par' },
    });
  });

  it('builds a Move with the issuing Nation, destination and coast', () => {
    expect(parseOrder('F con - bul/ec', 'turkey')).toEqual({
      kind: 'move',
      nation: 'turkey',
      unit: { type: 'fleet', province: 'con' },
      to: 'bul',
      toCoast: 'ec',
    });
  });

  it('ignores extra spaces and letter case of keywords', () => {
    expect(formatOrder(parseOrder('  a  par   -  bur ', 'france'))).toBe('A par - bur');
  });

  it.each(['', 'A', 'X par H', 'A par - ', 'A par Q bur', 'A par - bur extra', 'build par'])(
    'rejects the malformed text "%s"',
    (text) => {
      expect(() => parseOrder(text, 'france')).toThrow(/Cannot read order/);
    },
  );
});
