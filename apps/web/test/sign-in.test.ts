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

  it('refuses an account for a while after five wrong passwords', async () => {
    const ada = await newPlayer('Ada');
    for (let i = 0; i < 5; i++) {
      const wrong = await signIn({ username: ada.username, password: 'wrong-password' });
      expect(wrong.status).toBe(400);
    }
    // The sixth wrong password is still checked, and starts the pause.
    expect((await signIn({ username: ada.username, password: 'wrong-password' })).status).toBe(400);
    const right = await signIn({ username: ada.username, password });
    expect(right.status).toBe(429);
    expect(right.data.error).toMatch(/too many failed attempts/i);
    expect(right.data.retryAfter).toBeGreaterThan(0);
    expect(right.cookie).toBeUndefined();
  });

  it('applies the pause however the username is typed', async () => {
    const ada = await newPlayer('Ada');
    for (let i = 0; i < 6; i++) {
      await signIn({ username: ` ${ada.username.toUpperCase()} `, password: 'wrong-password' });
    }
    expect((await signIn({ username: ada.username, password })).status).toBe(429);
  });

  it('pauses a name that matches no account, as typed', async () => {
    const name = `nobody_${Math.random().toString(36).slice(2, 8)}`;
    const statuses = [];
    for (let i = 0; i < 8; i++) {
      statuses.push((await signIn({ username: name, password: 'wrong-password' })).status);
    }
    expect(statuses).toEqual([400, 400, 400, 400, 400, 400, 429, 429]);
  });

  it('checks no more passwords when ten are sent at once than when they are sent one by one', async () => {
    const ada = await newPlayer('Ada');
    const answers = await Promise.all(
      Array.from({ length: 10 }, () =>
        signIn({ username: ada.username, password: 'wrong-password' }),
      ),
    );
    // Six are checked (the sixth starts the pause), four are refused without a check.
    expect(answers.filter((a) => a.status === 400)).toHaveLength(6);
    expect(answers.filter((a) => a.status === 429)).toHaveLength(4);
  });

  it('answers 503 with a retry hint when too many password checks are waiting', async () => {
    const answers = await Promise.all(
      Array.from({ length: 120 }, (_, i) =>
        fetch(`${baseUrl}/api/sign-in`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: baseUrl },
          body: JSON.stringify({ username: `nobody_busy_${i}`, password: 'wrong-password' }),
        }),
      ),
    );
    const busy = answers.filter((a) => a.status === 503);
    expect(busy.length).toBeGreaterThan(0);
    expect(busy[0]!.headers.get('retry-after')).toMatch(/^\d+$/);
    expect(answers.every((a) => a.status === 400 || a.status === 503)).toBe(true);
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
