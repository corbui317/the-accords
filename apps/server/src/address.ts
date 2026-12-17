import type { IncomingMessage } from 'node:http';
import { parseIp, unmapIp } from './ip.ts';

// The client's address, for sign-in throttling. With TRUST_CLOUDFLARE=true (behind a Cloudflare
// Tunnel, DOMAIN empty) it is the CF-Connecting-IP header. Behind the bundled proxy (DOMAIN set) it is the one
// Caddy put last in x-forwarded-for. Otherwise, or when the header is missing, it is the
// connection's.
export function clientAddress(req: IncomingMessage): string {
  const cloudflare =
    process.env.TRUST_CLOUDFLARE === 'true' &&
    !process.env.DOMAIN &&
    req.headers['cf-connecting-ip'];
  if (typeof cloudflare === 'string') return cloudflare.trim();
  const forwarded = process.env.DOMAIN && req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') return forwarded.split(',').pop()!.trim();
  return req.socket.remoteAddress ?? '';
}

// What the sign-in throttle counts an address as: IPv4 as it is, IPv6 as its /64 (one household or
// host gets a whole /64, so changing the last 64 bits dodges nothing), IPv4-mapped IPv6 as the
// IPv4 address. Text that is not an address is kept as it is.
export function addressKey(address: string): string {
  const parsed = parseIp(address);
  if (!parsed) return address;
  const ip = unmapIp(parsed);
  if (ip.version === 4) return ip.bytes.join('.');
  return `${ip.groups
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(':')}::/64`;
}
