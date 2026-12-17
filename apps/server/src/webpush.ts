// Web Push without npm packages: the VAPID signature (RFC 8292) and the encrypted payload
// (RFC 8291, aes128gcm) with Web Crypto only. Tested in apps/server/test/webpush.test.ts.
import { endpointProblem, guardedFetch } from './netguard.ts';

export type PushSubscription = { endpoint: string; p256dh: string; auth: string };
export type Vapid = { subject: string; publicKey: string; privateKey: string };

// The public half of a P-256 private key (both base64url, public as the 65-byte uncompressed
// point). Web Crypto cannot derive it, and the server stores only the private key.
export function vapidPublicKey(privateKey: string): string {
  const p = 2n ** 256n - 2n ** 224n + 2n ** 192n + 2n ** 96n - 1n;
  const mod = (a: bigint) => ((a % p) + p) % p;
  const inv = (a: bigint) => {
    let r = 1n;
    let base = mod(a);
    for (let e = p - 2n; e > 0n; e >>= 1n, base = mod(base * base)) if (e & 1n) r = mod(r * base);
    return r;
  };
  type Point = [bigint, bigint] | null;
  const add = (a: Point, b: Point): Point => {
    if (!a) return b;
    if (!b) return a;
    const [x1, y1] = a;
    const [x2, y2] = b;
    if (x1 === x2 && mod(y1 + y2) === 0n) return null;
    const m = x1 === x2 ? mod(3n * x1 * x1 - 3n) * inv(2n * y1) : mod(y2 - y1) * inv(x2 - x1);
    const l = mod(m);
    const x3 = mod(l * l - x1 - x2);
    return [x3, mod(l * (x1 - x3) - y1)];
  };
  let point: Point = null;
  let step: Point = [
    0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n,
    0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n,
  ];
  let d = BigInt(
    '0x' + [...b64uToBytes(privateKey)].map((b) => b.toString(16).padStart(2, '0')).join(''),
  );
  for (; d > 0n; d >>= 1n, step = add(step, step)) if (d & 1n) point = add(point, step);
  if (!point) throw new Error('Not a valid private key');
  const hex = (n: bigint) =>
    n
      .toString(16)
      .padStart(64, '0')
      .match(/../g)!
      .map((h) => parseInt(h, 16));
  return bytesToB64u(new Uint8Array([4, ...hex(point[0]), ...hex(point[1])]));
}

const enc = new TextEncoder();

export function b64uToBytes(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function bytesToB64u(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  bytes: number,
) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    bytes * 8,
  );
  return new Uint8Array(bits);
}

// Test hook: fixed sender key pair and salt. Real sends leave it out and get fresh random ones.
export type Fixed = { senderPrivate: string; senderPublic: string; salt: string };

// The request body for a push service: salt | record size | key id (sender public key) | ciphertext.
export async function encryptPayload(
  sub: Pick<PushSubscription, 'p256dh' | 'auth'>,
  payload: Uint8Array,
  fixed?: Fixed,
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublic = b64uToBytes(sub.p256dh);
  const authSecret = b64uToBytes(sub.auth);
  const salt = fixed ? b64uToBytes(fixed.salt) : crypto.getRandomValues(new Uint8Array(16));

  let senderPublic: Uint8Array<ArrayBuffer>;
  let senderPrivateKey: CryptoKey;
  if (fixed) {
    senderPublic = b64uToBytes(fixed.senderPublic);
    senderPrivateKey = await importPrivate(fixed.senderPrivate, fixed.senderPublic, ['deriveBits']);
  } else {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
      'deriveBits',
    ]);
    senderPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    senderPrivateKey = pair.privateKey;
  }

  const uaKey = await crypto.subtle.importKey(
    'raw',
    uaPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, senderPrivateKey, 256),
  );
  const prk = await hkdf(
    authSecret,
    shared,
    concat(enc.encode('WebPush: info\0'), uaPublic, senderPublic),
    32,
  );
  const cek = await hkdf(salt, prk, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, prk, enc.encode('Content-Encoding: nonce\0'), 12);

  // One record: the data, then the 0x02 delimiter that marks the last record.
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce },
      aes,
      concat(payload, new Uint8Array([2])),
    ),
  );
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = senderPublic.length;
  return concat(header, senderPublic, sealed);
}

async function importPrivate(
  privateKey: string,
  publicKey: string,
  usages: ('sign' | 'deriveBits')[],
) {
  const pub = b64uToBytes(publicKey);
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    d: privateKey,
    x: bytesToB64u(pub.slice(1, 33)),
    y: bytesToB64u(pub.slice(33, 65)),
  };
  const alg = usages.includes('sign') ? 'ECDSA' : 'ECDH';
  return crypto.subtle.importKey('jwk', jwk, { name: alg, namedCurve: 'P-256' }, false, usages);
}

// The Authorization header that proves the server owns the VAPID keys (JWT, ES256).
export async function vapidAuthorization(endpoint: string, vapid: Vapid, nowSeconds: number) {
  const audience = new URL(endpoint).origin;
  const part = (o: object) => bytesToB64u(enc.encode(JSON.stringify(o)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
    aud: audience,
    exp: nowSeconds + 12 * 3600,
    sub: vapid.subject,
  })}`;
  const key = await importPrivate(vapid.privateKey, vapid.publicKey, ['sign']);
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(unsigned)),
  );
  return `vapid t=${unsigned}.${bytesToB64u(sig)}, k=${vapid.publicKey}`;
}

export type SendResult = { status: 'sent' | 'gone' | 'failed'; code: number };

// How long a push service gets to answer before the send is abandoned.
export const sendTimeoutMs = 10_000;

// Sends one notification. 'gone' (404/410) means the Player's browser dropped the subscription; an
// endpoint that is not a public https address is 'gone' too (it is dropped, never contacted). A
// send that takes longer than the timeout is 'failed'.
export async function sendWebPush(
  sub: PushSubscription,
  message: object,
  vapid: Vapid,
  options: { ttlSeconds?: number; fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<SendResult> {
  // A literal IP is judged here, as it may have been saved before this check existed; a name is
  // judged inside the connection's DNS lookup (guardedFetch).
  if (endpointProblem(sub.endpoint)) return { status: 'gone', code: 0 };
  const timeoutMs = options.timeoutMs ?? sendTimeoutMs;
  const body = await encryptPayload(sub, enc.encode(JSON.stringify(message)));
  const init = {
    method: 'POST',
    headers: {
      Authorization: await vapidAuthorization(sub.endpoint, vapid, Math.floor(Date.now() / 1000)),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(options.ttlSeconds ?? 3600),
      Urgency: 'normal',
    },
    body,
  };
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stalled = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      abort.abort();
      resolve(null);
    }, timeoutMs);
  });
  try {
    const sending = options.fetch
      ? options.fetch(sub.endpoint, { ...init, signal: abort.signal })
      : guardedFetch(sub.endpoint, init, timeoutMs);
    // If the timeout wins, the late answer (or its error) is ignored.
    sending.catch(() => {});
    const res = await Promise.race([sending, stalled]);
    if (!res) return { status: 'failed', code: 0 };
    await res.body?.cancel();
    if (res.ok) return { status: 'sent', code: res.status };
    return {
      status: res.status === 404 || res.status === 410 ? 'gone' : 'failed',
      code: res.status,
    };
  } finally {
    clearTimeout(timer);
  }
}
