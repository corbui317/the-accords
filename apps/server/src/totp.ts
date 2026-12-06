import { createHmac, randomBytes } from 'node:crypto';

// Time-based one-time codes from an authenticator app (RFC 6238: SHA-1, 30 s steps, six digits).

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function newTotpSecret(): string {
  let bits = '';
  for (const byte of randomBytes(20)) bits += byte.toString(2).padStart(8, '0');
  return bits.replace(/.{5}/g, (b) => alphabet[parseInt(b, 2)]!);
}

export function isTotpSecret(secret: unknown): secret is string {
  return typeof secret === 'string' && /^[A-Z2-7]{32}$/.test(secret);
}

function decode(secret: string): Buffer {
  const bits = [...secret].map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
}

export function currentStep(at = Date.now()): number {
  return Math.floor(at / 30_000);
}

export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', decode(secret)).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0xf;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

// The step a code belongs to, allowing one step of clock drift either way, or null.
export function codeStep(secret: string, code: unknown): number | null {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) return null;
  const now = currentStep();
  for (const step of [now - 1, now, now + 1]) {
    if (totpCode(secret, step) === code.trim()) return step;
  }
  return null;
}

export function totpUri(secret: string, username: string): string {
  const issuer = encodeURIComponent('The Accords');
  return `otpauth://totp/${issuer}:${encodeURIComponent(username)}?secret=${secret}&issuer=${issuer}`;
}
