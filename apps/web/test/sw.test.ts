import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

// Runs public/sw.js against a fake service worker scope and delivers a push to it.
type Shown = { title: string; options: { body: string; data: { url: string } } };

async function push(data: { json: () => unknown; text: () => string } | null) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const shown: Shown[] = [];
  const self = {
    addEventListener: (name: string, fn: (event: unknown) => void) => (listeners[name] = fn),
    skipWaiting: () => undefined,
    clients: { claim: () => undefined },
    location: { origin: 'https://accords.test' },
    registration: {
      showNotification: (title: string, options: Shown['options']) => {
        shown.push({ title, options });
        return Promise.resolve();
      },
    },
  };
  runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, URL });
  let waiting: Promise<unknown> | undefined;
  listeners.push?.({ data, waitUntil: (p: Promise<unknown>) => (waiting = p) });
  await waiting;
  return { shown, waited: waiting !== undefined };
}

describe('the service worker showing a push', () => {
  it('shows the notification the server sent', async () => {
    const body = { title: 'Friday', body: 'Autumn 1901 has begun.', url: '/games/1' };
    const { shown } = await push({ json: () => body, text: () => JSON.stringify(body) });
    expect(shown[0]).toMatchObject({ title: 'Friday', options: { data: { url: '/games/1' } } });
  });

  it('still shows something when the payload is plain text (review)', async () => {
    const { shown, waited } = await push({
      json: () => JSON.parse('not json'),
      text: () => 'Your Orders are wanted',
    });
    expect(waited).toBe(true);
    expect(shown[0]).toMatchObject({
      title: 'The Accords',
      options: { body: 'Your Orders are wanted', data: { url: '/' } },
    });
  });

  it('shows a plain notification when there is no payload', async () => {
    const { shown } = await push(null);
    expect(shown[0]?.title).toBe('The Accords');
  });
});
