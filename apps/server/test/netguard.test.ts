import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { endpointProblem, guardedFetch, guardedLookup, isPublicAddress } from '../src/netguard.ts';
import { sendWebPush } from '../src/webpush.ts';

describe('isPublicAddress', () => {
  it.each([
    '8.8.8.8',
    '1.1.1.1',
    '172.32.0.1',
    '100.63.255.255',
    '100.128.0.1',
    '169.253.1.1',
    '2606:4700:4700::1111',
    '2a00:1450:4001::200e',
    '::ffff:8.8.8.8',
    '::ffff:808:808',
  ])('%s is public', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });

  it.each([
    '0.0.0.0',
    '0.1.2.3',
    '10.0.0.1',
    '10.255.255.255',
    '100.64.0.1',
    '100.127.255.255',
    '127.0.0.1',
    '127.255.255.254',
    '169.254.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '192.0.2.1',
    '198.18.0.1',
    '224.0.0.1',
    '239.255.255.255',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::2',
    'fc00::1',
    'fd00:ec2::254',
    'fe80::1',
    'fe80::1%eth0',
    'fec0::1',
    'ff02::1',
    '2001:db8::1',
    '2001:0:4136:e378:8000:63bf:3fff:fdd2',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.1',
    '::ffff:a9fe:a9fe',
    '0:0:0:0:0:ffff:192.168.0.1',
    '::127.0.0.1',
    '64:ff9b::7f00:1',
    '64:ff9b::a9fe:a9fe',
    '2002:7f00:1::',
    '2002:a00:1::1',
    'not an address',
    '',
  ])('%s is not', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });
});

describe('endpointProblem', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/xyz',
    'https://web.push.apple.com/QXYZ',
    'https://8.8.8.8/push',
    'https://[2606:4700:4700::1111]/push',
    'https://push.example.test:8443/send',
  ])('accepts %s', (endpoint) => {
    expect(endpointProblem(endpoint)).toBeNull();
  });

  it.each([
    'http://push.example.test/send',
    'ftp://push.example.test/send',
    'not a url',
    '',
    'https://user:secret@push.example.test/send',
    'https://127.0.0.1/send',
    'https://127.0.0.1:8080/send',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.1.2.3/send',
    'https://192.168.1.10/send',
    'https://100.64.0.5/send',
    'https://[::1]/send',
    'https://[::ffff:127.0.0.1]/send',
    'https://[::ffff:7f00:1]/send',
    'https://[0:0:0:0:0:ffff:7f00:1]/send',
    'https://[fd00:ec2::254]/send',
    // Other ways to write 127.0.0.1.
    'https://2130706433/send',
    'https://0x7f000001/send',
    'https://0x7f.1/send',
    'https://127.1/send',
    'https://0177.0.0.1/send',
    'https://localhost/send',
    'https://app.localhost/send',
    'https://printer.local/send',
    'https://metadata.google.internal/send',
  ])('refuses %s', (endpoint) => {
    expect(endpointProblem(endpoint)).not.toBeNull();
  });
});

describe('guardedLookup', () => {
  type Answer = { address: string; family: number };
  const resolving = (...answers: Answer[]) =>
    guardedLookup((_host, _options, done) => done(null, answers));
  const ask = (lookup: ReturnType<typeof guardedLookup>, all: boolean) =>
    new Promise<{ err: Error | null; address: unknown }>((resolve) =>
      lookup('push.example.test', { all, family: 0 }, (err, address) => resolve({ err, address })),
    );

  it('refuses a name that resolves to 127.0.0.1', async () => {
    const { err } = await ask(resolving({ address: '127.0.0.1', family: 4 }), false);
    expect(err?.message).toMatch(/not on the public internet/);
  });

  it('refuses a name when any one of its answers is private', async () => {
    const lookup = resolving(
      { address: '8.8.8.8', family: 4 },
      { address: '::ffff:10.0.0.1', family: 6 },
    );
    expect((await ask(lookup, true)).err).not.toBeNull();
  });

  it('lets a public answer through, one address or all of them', async () => {
    const lookup = resolving({ address: '8.8.8.8', family: 4 });
    expect(await ask(lookup, false)).toEqual({ err: null, address: '8.8.8.8' });
    expect((await ask(lookup, true)).address).toEqual([{ address: '8.8.8.8', family: 4 }]);
  });

  it('passes on a lookup failure', async () => {
    const lookup = guardedLookup((_h, _o, done) => done(new Error('ENOTFOUND'), []));
    expect((await ask(lookup, false)).err?.message).toBe('ENOTFOUND');
  });
});

describe('connecting', () => {
  const servers: ReturnType<typeof createServer>[] = [];
  afterEach(() => {
    for (const s of servers.splice(0)) s.close();
  });

  async function listener() {
    let connections = 0;
    const sockets = new Set<import('node:net').Socket>();
    const server = createServer((socket) => {
      connections++;
      sockets.add(socket);
      socket.on('error', () => {});
    });
    server.on('close', () => sockets.forEach((s) => s.destroy()));
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return { port: (server.address() as AddressInfo).port, connections: () => connections };
  }

  const init = { method: 'POST', headers: {}, body: new Uint8Array([1]) };

  it('refuses a hostname that resolves to 127.0.0.1 before connecting to it', async () => {
    const target = await listener();
    await expect(guardedFetch(`https://localhost:${target.port}/send`, init)).rejects.toThrow(
      /not on the public internet/,
    );
    expect(target.connections()).toBe(0);
  });

  it('abandons a service that stalls, after the timeout', async () => {
    const target = await listener();
    // Allow the loopback address here only, so a real connection can be made and left to stall
    // (it accepts the connection and never answers the TLS handshake).
    const open = ((_h: string, o: { all?: boolean }, done: (...a: unknown[]) => void) =>
      o.all
        ? done(null, [{ address: '127.0.0.1', family: 4 }])
        : done(null, '127.0.0.1', 4)) as unknown as ReturnType<typeof guardedLookup>;
    const started = Date.now();
    await expect(
      guardedFetch(`https://stall.example.test:${target.port}/send`, init, 200, open),
    ).rejects.toThrow(/did not answer/);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(target.connections()).toBe(1);
  });
});

describe('sending', () => {
  afterEach(() => vi.useRealTimers());

  const sub = {
    endpoint: 'https://push.example.test/send/abc',
    p256dh:
      'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  };
  const vapid = {
    subject: 'mailto:ops@example.test',
    publicKey:
      'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
    privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  };

  it('gives up on an endpoint that never answers, after 10 seconds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let signal: AbortSignal | undefined;
    const stalling = ((_url: string, init: RequestInit) => {
      signal = init.signal ?? undefined;
      return new Promise<Response>(() => {});
    }) as unknown as typeof fetch;
    const sending = sendWebPush(sub, { title: 'x' }, vapid, { fetch: stalling });
    let result: unknown;
    void sending.then((r) => (result = r));
    // The key work before the send is real (Web Crypto): wait until the send is under way.
    while (!signal) await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(9_900);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    expect(result).toEqual({ status: 'failed', code: 0 });
    expect(signal?.aborted).toBe(true);
  });

  it('drops a subscription whose address is not public, without contacting it', async () => {
    let called = false;
    const spy = (async () => {
      called = true;
      return new Response(null, { status: 201 });
    }) as typeof fetch;
    for (const endpoint of [
      'https://127.0.0.1/x',
      'https://[::ffff:7f00:1]/x',
      'http://a.test/x',
    ]) {
      expect(await sendWebPush({ ...sub, endpoint }, {}, vapid, { fetch: spy })).toEqual({
        status: 'gone',
        code: 0,
      });
    }
    expect(called).toBe(false);
  });
});
