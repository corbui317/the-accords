import { describe, expect, it } from 'vitest';
import { apiClient, newPlayer, password, signIn } from './support';

const baseUrl = process.env.ACCORDS_URL ?? 'http://localhost:8080';

describe('sign-in', () => {
  it('ends the session on the server at sign-out', async () => {
    const ada = await newPlayer('Ada');
    const { cookie } = await signIn({ username: ada.username, password });
    const session = apiClient(cookie);
    expect(await session('GET', 'session')).toMatchObject({ username: ada.username });
    await session('POST', 'sign-out');
    // The same cookie, kept by someone who copied it, no longer works.
    await expect(session('GET', 'session')).rejects.toThrow('Not signed in');
  });

  it('refuses a username for a while after five wrong passwords', async () => {
    const ada = await newPlayer('Ada');
    for (let i = 0; i < 5; i++) {
      const wrong = await signIn({ username: ada.username, password: 'wrong-password' });
      expect(wrong.status).toBe(400);
    }
    const right = await signIn({ username: ada.username, password });
    expect(right.status).toBe(429);
    expect(right.data.error).toMatch(/too many failed attempts/i);
    expect(right.cookie).toBeUndefined();
  });

  it('answers 400 to a body that is not a JSON object', async () => {
    const ada = await newPlayer('Ada');
    await expect(ada.call('POST', 'rpc/create_game', null)).rejects.toThrow('Send a JSON object');
  });

  it('serves the app for a malformed path', async () => {
    const res = await fetch(`${baseUrl}/%E0%A4%A`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/text\/html/);
  });
});
