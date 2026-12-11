import { describe, expect, it } from 'vitest';
import { GameError, callFunction } from '../src/game.ts';

describe('create_game', () => {
  it('refuses a Map id that is not in the catalogue', async () => {
    const err = await callFunction('p', 'create_game', {
      p_name: 'x',
      p_settings: { map_id: 'mars' },
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GameError);
    expect((err as GameError).message).toBe('Unknown Map');
  });
});
