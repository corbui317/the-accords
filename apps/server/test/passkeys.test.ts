import { describe, expect, it } from 'vitest';
import { Challenges } from '../src/passkeys.ts';

describe('Challenges', () => {
  it('is spent once, for its purpose and account only', () => {
    const challenges = new Challenges();
    challenges.issue('c1', 'add', 'ada');
    expect(challenges.take('c1', 'remove', 'ada')).toBe(false);
    challenges.issue('c2', 'add', 'ada');
    expect(challenges.take('c2', 'add', 'ada')).toBe(true);
    expect(challenges.take('c2', 'add', 'ada')).toBe(false);
  });

  it('expires after five minutes', () => {
    const time = { now: 0 };
    const challenges = new Challenges(() => time.now);
    challenges.issue('c', 'sign-in', null);
    time.now += 5 * 60_000 + 1;
    expect(challenges.take('c', 'sign-in', null)).toBe(false);
  });

  it('lets one owner hold only a few, so it cannot push out the others', () => {
    const challenges = new Challenges(Date.now, 20, 4);
    challenges.issue('ada', 'sign-in', null, '203.0.113.7');
    for (let i = 0; i < 100; i++) challenges.issue(`flood${i}`, 'sign-in', null, '198.51.100.1');
    expect(challenges.take('ada', 'sign-in', null)).toBe(true);
    expect(challenges.take('flood0', 'sign-in', null)).toBe(false);
    expect(challenges.take('flood99', 'sign-in', null)).toBe(true);
  });
});
