import { describe, expect, it } from 'vitest';
import { gameService } from '../src/game-service';
import { apiClient } from './support';

describe('saveOrders without a valid sign-in', () => {
  const phase = '00000000-0000-0000-0000-000000000000';

  it('says to sign in when there is no session', async () => {
    const service = gameService(apiClient());
    await expect(service.saveOrders(phase, [])).rejects.toThrow('Not signed in');
  });

  it('says to sign in when the session cookie is expired or garbage', async () => {
    const service = gameService(apiClient('accords_session=not.a.token'));
    await expect(service.saveOrders(phase, [])).rejects.toThrow('Not signed in');
  });
});
