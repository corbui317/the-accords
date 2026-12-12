import type { IncomingMessage } from 'node:http';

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
