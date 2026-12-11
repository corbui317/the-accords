import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  bytesToB64u,
  encryptPayload,
  sendWebPush,
  vapidAuthorization,
  vapidPublicKey,
} from '../src/webpush.ts';

// Inputs of the worked example in RFC 8291 appendix A (public test keys, not secrets).
const rfc = {
  plaintext: 'When I grow up, I want to be a watermelon',
  senderPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  senderPublic:
    'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  uaPublic:
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
};
const b = (s: string) => Buffer.from(s, 'base64url');

// The browser's side, written with node:crypto (the code under test uses Web Crypto).
function browserDecrypt(body: Buffer): string {
  const salt = body.subarray(0, 16);
  const idLength = body[20] as number;
  const senderPublic = body.subarray(21, 21 + idLength);
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(b(rfc.uaPrivate));
  const shared = ecdh.computeSecret(senderPublic);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), b(rfc.uaPublic), senderPublic]);
  const prk = Buffer.from(hkdfSync('sha256', shared, b(rfc.auth), info, 32));
  const cek = Buffer.from(hkdfSync('sha256', prk, salt, 'Content-Encoding: aes128gcm\0', 16));
  const nonce = Buffer.from(hkdfSync('sha256', prk, salt, 'Content-Encoding: nonce\0', 12));
  const sealed = body.subarray(21 + idLength);
  const d = createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(sealed.subarray(sealed.length - 16));
  const plain = Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]);
  expect(plain[plain.length - 1]).toBe(2);
  return plain.subarray(0, plain.length - 1).toString();
}
describe('Web Push payloads', () => {
  it('the browser can decrypt what the server encrypts', async () => {
    const body = await encryptPayload(
      { p256dh: rfc.uaPublic, auth: rfc.auth },
      new TextEncoder().encode(rfc.plaintext),
      { senderPrivate: rfc.senderPrivate, senderPublic: rfc.senderPublic, salt: rfc.salt },
    );
    expect(browserDecrypt(Buffer.from(body))).toBe(rfc.plaintext);
  });

  it('uses fresh keys for every send', async () => {
    const sub = { p256dh: rfc.uaPublic, auth: rfc.auth };
    const a = await encryptPayload(sub, new TextEncoder().encode('hi'));
    const c = await encryptPayload(sub, new TextEncoder().encode('hi'));
    expect(bytesToB64u(a)).not.toBe(bytesToB64u(c));
    expect(browserDecrypt(Buffer.from(a))).toBe('hi');
  });
});

describe('VAPID', () => {
  it('works out the public key from the private key', () => {
    expect(vapidPublicKey(rfc.senderPrivate)).toBe(rfc.senderPublic);
    expect(vapidPublicKey(rfc.uaPrivate)).toBe(rfc.uaPublic);
  });

  it('signs a token a push service can verify', async () => {
    // Any P-256 pair works as VAPID keys; the RFC's sender pair is a public test pair.
    const vapid = {
      subject: 'mailto:ops@example.test',
      publicKey: rfc.senderPublic,
      privateKey: rfc.senderPrivate,
    };
    const header = await vapidAuthorization(
      'https://push.example.test/send/abc',
      vapid,
      1_700_000_000,
    );
    const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(header) as RegExpExecArray;
    expect(key).toBe(rfc.senderPublic);
    const [h, c, sig] = (token as string).split('.');
    expect(JSON.parse(b(h as string).toString())).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(JSON.parse(b(c as string).toString())).toEqual({
      aud: 'https://push.example.test',
      exp: 1_700_000_000 + 12 * 3600,
      sub: 'mailto:ops@example.test',
    });
    const x = bytesToB64u(b(rfc.senderPublic).subarray(1, 33));
    const y = bytesToB64u(b(rfc.senderPublic).subarray(33));
    const pub = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x, y }, format: 'jwk' });
    expect(
      verify(
        'sha256',
        Buffer.from(`${h}.${c}`),
        { key: pub, dsaEncoding: 'ieee-p1363' },
        b(sig as string),
      ),
    ).toBe(true);
  });
});

describe('sending', () => {
  const sub = {
    endpoint: 'https://push.example.test/send/abc',
    p256dh: rfc.uaPublic,
    auth: rfc.auth,
  };
  const vapid = {
    subject: 'mailto:ops@example.test',
    publicKey: rfc.senderPublic,
    privateKey: rfc.senderPrivate,
  };
  const via = (status: number) => (async () => new Response(null, { status })) as typeof fetch;

  it.each([
    [201, 'sent'],
    [410, 'gone'],
    [404, 'gone'],
    [500, 'failed'],
    [429, 'failed'],
  ])('push service answering %i is %s', async (code, status) => {
    expect(await sendWebPush(sub, { title: 'x' }, vapid, { fetch: via(code) })).toEqual({
      status,
      code,
    });
  });

  it('posts an encrypted body the browser can read', async () => {
    let seen: { body: Uint8Array; headers: Record<string, string> } | undefined;
    const spy = (async (_url: string, init: RequestInit) => {
      seen = { body: init.body as Uint8Array, headers: init.headers as Record<string, string> };
      return new Response(null, { status: 201 });
    }) as unknown as typeof fetch;
    await sendWebPush(sub, { title: 'Hello' }, vapid, { fetch: spy });
    expect(seen?.headers['Content-Encoding']).toBe('aes128gcm');
    expect(JSON.parse(browserDecrypt(Buffer.from(seen?.body as Uint8Array)))).toEqual({
      title: 'Hello',
    });
  });
});
