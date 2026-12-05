import { describe, expect, it } from 'vitest';
import { parseStatus } from './parse-status.mjs';

describe('parseStatus', () => {
  it('reads the JSON even when the CLI prints text before it', () => {
    expect(parseStatus('A new version is available.\n{"SECRET_KEY":"k"}\n')).toEqual({
      SECRET_KEY: 'k',
    });
  });

  it('reads plain JSON', () => {
    expect(parseStatus('{"a":1}')).toEqual({ a: 1 });
  });
});
