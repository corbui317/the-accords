import type { IncomingMessage, ServerResponse } from 'node:http';

// Headers on every response. Scripts, styles, images, fonts and connections come from this server
// only. Google sign-in is a plain link that leaves the page, and push needs nothing from the page
// (the browser talks to its push service itself), so only `form-action` names Google. There is no
// HSTS: TLS belongs to the proxy in front.
const policy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com",
  "frame-ancestors 'none'",
].join('; ');

export function setSecurityHeaders(res: ServerResponse): void {
  res.setHeader('content-security-policy', policy);
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('referrer-policy', 'same-origin');
}

// A request that changes something must come from a page of this server: its Origin (or, without
// one, its Referer) names the host the request was sent to. A form on another site can make a
// browser send our cookie, but cannot make it send our Origin.
export function sameOrigin(req: IncomingMessage): boolean {
  const host = req.headers.host;
  const from = req.headers.origin ?? req.headers.referer;
  if (!host || typeof from !== 'string') return false;
  try {
    return new URL(from).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

// Every value a cookie name has in the request's Cookie header.
export function cookieValues(req: IncomingMessage, name: string): string[] {
  const values: string[] = [];
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) values.push(v.join('='));
  }
  return values;
}
