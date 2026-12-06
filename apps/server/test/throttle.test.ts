import { describe, expect, it } from 'vitest';
import { Throttle } from '../src/throttle.ts';

describe('Throttle', () => {
  it('blocks a key after the limit of failures until the window ends', () => {
    const throttle = new Throttle(3, 1000);
    for (let i = 0; i < 2; i++) throttle.failed('ada', 0);
    expect(throttle.blocked('ada', 0)).toBe(false);
    throttle.failed('ada', 0);
    expect(throttle.blocked('ada', 500)).toBe(true);
    expect(throttle.blocked('bob', 500)).toBe(false);
    expect(throttle.blocked('ada', 1000)).toBe(false);
  });

  it('forgets failures after a success', () => {
    const throttle = new Throttle(2, 1000);
    throttle.failed('ada', 0);
    throttle.succeeded('ada');
    throttle.failed('ada', 0);
    expect(throttle.blocked('ada', 0)).toBe(false);
  });
});
