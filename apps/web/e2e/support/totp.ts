import { createHmac } from 'node:crypto';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(secret: string): Buffer {
  const bits = [...secret.replace(/[\s=]/g, '').toUpperCase()]
    .map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0'))
    .join('');
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

// The six-digit code an authenticator app shows for a secret at a time (RFC 6238, 30 s steps).
export function totpCode(secret: string, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0xf;
  const value = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, '0');
}

const lastStep = new Map<string, number>();

// A code that has not been used yet: the server rejects a code it has already accepted, so when the
// current one was used, wait for the next 30 s step.
export async function freshTotpCode(secret: string): Promise<string> {
  const step = () => Math.floor(Date.now() / 30_000);
  while (lastStep.get(secret) === step()) await new Promise((r) => setTimeout(r, 500));
  lastStep.set(secret, step());
  return totpCode(secret);
}
