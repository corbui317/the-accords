import { describe, expect, it } from 'vitest';
import { gameService } from '../src/game-service';
import { anonymousClient, clientWithSession } from './support';

// save-orders has JWT verification on, so the gateway (not the function) answers a bad or missing
// token with a 401 that has no "Sign in first" body. The service turns that into the same message.
describe('saveOrders without a valid sign-in', () => {
  const phase = '00000000-0000-0000-0000-000000000000';

  it('says to sign in when there is no session', async () => {
    const service = gameService(anonymousClient());
    await expect(service.saveOrders(phase, [])).rejects.toThrow('Sign in first');
  });

  it('says to sign in when the token is expired or garbage', async () => {
    const service = gameService(clientWithSession('not.a.token'));
    await expect(service.saveOrders(phase, [])).rejects.toThrow('Sign in first');
  });
});
