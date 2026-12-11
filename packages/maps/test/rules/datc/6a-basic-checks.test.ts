import { describe, expect, it } from 'vitest';
import { play } from './helpers.ts';

describe('DATC 6.A basic checks', () => {
  it('6.A.1 a Fleet cannot move to a Province that is not next to it', () => {
    const r = play('england: F nth', ['F nth - pic']);
    expect(r.outcome('F nth - pic')).toBe('invalid');
    expect(r.at('nth')).toBe('F nth');
  });

  it('6.A.2 an Army cannot move into the sea', () => {
    const r = play('england: A lvp', ['A lvp - iri']);
    expect(r.outcome('A lvp - iri')).toBe('invalid');
    expect(r.reason('A lvp - iri')).toMatch(/sea/);
    expect(r.at('lvp')).toBe('A lvp');
  });

  it('6.A.3 a Fleet cannot move to an inland Province', () => {
    const r = play('germany: F kie', ['F kie - mun']);
    expect(r.outcome('F kie - mun')).toBe('invalid');
    expect(r.at('kie')).toBe('F kie');
  });

  it('6.A.4 a Unit cannot move to its own Province', () => {
    const r = play('germany: F kie', ['F kie - kie']);
    expect(r.outcome('F kie - kie')).toBe('invalid');
    expect(r.at('kie')).toBe('F kie');
  });

  it('6.A.5 a Move to its own Province with a Convoy', () => {
    // The Move and the Support for it are impossible, so the Army holds, with no Support, and
    // is dislodged by the supported German Fleet.
    const r = play('england: F nth, A yor, A lvp; germany: F lon, A wal', [
      'F nth C A yor - yor',
      'A yor - yor',
      'A lvp S A yor - yor',
      'F lon - yor',
      'A wal S F lon - yor',
    ]);
    expect(r.outcome('A yor - yor')).toBe('invalid');
    expect(r.outcome('A lvp S A yor - yor')).toBe('invalid');
    expect(r.dislodged()).toEqual(['yor']);
    expect([r.nationAt('yor'), r.at('lvp'), r.at('wal')]).toEqual(['germany', 'A lvp', 'A wal']);
  });

  it('a Move to its own Province by Convoy is invalid and the Unit still defends with a Support to hold', () => {
    const r = play('england: F nth, A yor, A lvp; germany: F lon, A wal', [
      'F nth C A yor - yor',
      'A yor - yor via convoy',
      'A lvp S A yor',
      'F lon - yor',
      'A wal S F lon - yor',
    ]);
    expect(r.outcome('A yor - yor via convoy')).toBe('invalid');
    expect(r.at('yor')).toBe('A yor');
    expect(r.dislodged()).toEqual([]);
    expect(r.at('lon')).toBe('F lon');
  });

  it("6.A.6 an Order for another Nation's Unit is ignored", () => {
    const r = play('england: F lon', ['germany: F lon - nth']);
    expect(r.outcome('F lon - nth')).toBe('invalid');
    expect(r.reason('F lon - nth')).toMatch(/another Nation/);
    expect(r.at('lon')).toBe('F lon');
  });

  it('6.A.7 only Armies can be convoyed', () => {
    const r = play('england: F lon, F nth', ['F lon - bel', 'F nth C A lon - bel']);
    expect(r.outcome('F lon - bel')).toBe('invalid');
    expect([r.at('lon'), r.at('nth'), r.at('bel')]).toEqual(['F lon', 'F nth', undefined]);
  });

  it('only Armies can be convoyed, with a Fleet ordered as the convoyed Unit', () => {
    const r = play('england: F lon, F nth', ['F lon - bel', 'F nth C F lon - bel']);
    expect(r.outcome('F lon - bel')).toBe('invalid');
    expect(r.outcome('F nth C F lon - bel')).toBe('invalid');
    expect(r.at('lon')).toBe('F lon');
  });

  it('6.A.8 a Unit cannot support itself to hold, so it can be dislodged', () => {
    const r = play('austria: F tri; italy: A ven, A tyl', [
      'F tri S F tri',
      'A ven - tri',
      'A tyl S A ven - tri',
    ]);
    expect(r.outcome('F tri S F tri')).toBe('invalid');
    expect(r.at('tri')).toBe('A tri');
    expect(r.dislodged()).toEqual(['tri']);
  });

  it('6.A.9 a Fleet must follow the coast to move between coastal Provinces', () => {
    const r = play('italy: F rom', ['F rom - ven']);
    expect(r.outcome('F rom - ven')).toBe('invalid');
    expect(r.at('rom')).toBe('F rom');
  });

  it('6.A.10 Support into a Province the supporter cannot reach is invalid', () => {
    const r = play('austria: A ven; italy: F rom, A apu', [
      'A ven H',
      'F rom S A apu - ven',
      'A apu - ven',
    ]);
    expect(r.outcome('F rom S A apu - ven')).toBe('invalid');
    expect(r.at('ven')).toBe('A ven');
    expect(r.at('apu')).toBe('A apu');
  });

  it('6.A.11 a simple bounce leaves both Units where they were', () => {
    const r = play('austria: A vie; italy: A ven', ['A vie - tyl', 'A ven - tyl']);
    expect(r.at('vie')).toBe('A vie');
    expect(r.at('ven')).toBe('A ven');
    expect(r.at('tyl')).toBeUndefined();
    expect(r.outcome('A vie - tyl')).toBe('bounced');
    expect(r.standoffs()).toEqual(['tyl']);
  });

  it('6.A.12 a bounce of three Units leaves all three in place', () => {
    const r = play('austria: A vie; germany: A mun; italy: A ven', [
      'A vie - tyl',
      'A mun - tyl',
      'A ven - tyl',
    ]);
    expect([r.at('vie'), r.at('mun'), r.at('ven'), r.at('tyl')]).toEqual([
      'A vie',
      'A mun',
      'A ven',
      undefined,
    ]);
  });
});

describe('Order validation beyond the DATC', () => {
  it('rejects an Order for a Unit that is not there, with a reason', () => {
    const r = play('england: A lvp', ['england: A edi - cly', 'A lvp H']);
    expect(r.outcome('england: A edi - cly')).toBe('invalid');
    expect(r.reason('england: A edi - cly')).toMatch(/no Army in Edinburgh/);
  });

  it('rejects an Order that names the wrong type of Unit for the Province', () => {
    const r = play('england: A lvp', ['F lvp - iri']);
    expect(r.outcome('F lvp - iri')).toBe('invalid');
    expect(r.reason('F lvp - iri')).toMatch(/no Fleet in Liverpool/);
    expect(r.at('lvp')).toBe('A lvp');
  });

  it('treats two Orders for one Unit as invalid and holds the Unit', () => {
    const r = play('england: A lvp', ['A lvp - yor', 'A lvp - wal']);
    expect(r.nextState.units).toEqual([{ nation: 'england', type: 'army', province: 'lvp' }]);
    expect(r.results.orders.filter((o) => o.outcome === 'invalid')).toHaveLength(2);
  });

  it('rejects a retreat or build Order in an orders Phase', () => {
    const r = play('england: A lvp', ['A lvp R yor']);
    expect(r.outcome('A lvp R yor')).toBe('invalid');
  });

  it('rejects a Convoy Order from a Fleet that is not in a sea', () => {
    const r = play('england: F lon, A yor', ['F lon C A yor - bel']);
    expect(r.outcome('F lon C A yor - bel')).toBe('invalid');
    expect(r.reason('F lon C A yor - bel')).toMatch(/sea/);
  });

  it('rejects a Support whose supporter cannot move into the destination', () => {
    const r = play('england: A lvp, A yor', ['A lvp S A yor - nth']);
    expect(r.outcome('A lvp S A yor - nth')).toBe('invalid');
  });

  it('accepts a Support for a Unit that has no matching Order but marks it failed', () => {
    const r = play('england: A lvp, A yor', ['A lvp S A yor - wal', 'A yor H']);
    expect(r.outcome('A lvp S A yor - wal')).toBe('failed');
  });
});
