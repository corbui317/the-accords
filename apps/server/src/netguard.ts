import { lookup as dnsLookup } from 'node:dns';
import type { LookupAddress } from 'node:dns';
import type { LookupFunction } from 'node:net';
import { request } from 'node:https';
import { parseIp, unmapIp } from './ip.ts';
import type { ParsedIp } from './ip.ts';

// Keeps the server from being used to reach machines on its own network. A Player chooses the
// address a push is sent to, so it must be a public https address, whether it is written as an IP
// (checked when it is saved and again before each send) or a name (checked inside the DNS lookup
// of the connection that is made, so a name cannot answer one thing now and another later).

// IPv4 ranges that are not the public internet: [first address, prefix length].
const blockedV4: [string, number][] = [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, including cloud metadata (169.254.169.254)
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // old 6to4 relays
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, and the broadcast address
];

function v4Number(bytes: number[]): number {
  return ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>> 0;
}

function v4Public(bytes: number[]): boolean {
  const n = v4Number(bytes);
  return !blockedV4.some(([base, bits]) => {
    const first = v4Number(base.split('.').map(Number));
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (n & mask) >>> 0 === (first & mask) >>> 0;
  });
}

function v6Public(g: number[]): boolean {
  const high = g[0]!;
  // ::/96 is the unspecified address, loopback and the old IPv4-compatible form: none is public.
  if (g.slice(0, 6).every((x) => x === 0)) return false;
  if ((high & 0xfe00) === 0xfc00) return false; // fc00::/7 unique local
  if ((high & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
  if ((high & 0xffc0) === 0xfec0) return false; // fec0::/10 old site-local
  if ((high & 0xff00) === 0xff00) return false; // ff00::/8 multicast
  if (high === 0x2001 && g[1] === 0x0db8) return false; // documentation
  if (high === 0x2001 && g[1] === 0) return false; // Teredo
  if (high === 0x0100 && g.slice(1, 4).every((x) => x === 0)) return false; // discard-only
  // Forms that carry an IPv4 address: it is that address that must be public.
  if (high === 0x0064 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return v4Public([g[6]! >> 8, g[6]! & 255, g[7]! >> 8, g[7]! & 255]); // NAT64
  }
  if (high === 0x2002) return v4Public([g[1]! >> 8, g[1]! & 255, g[2]! >> 8, g[2]! & 255]); // 6to4
  return true;
}

function ipPublic(ip: ParsedIp): boolean {
  const plain = unmapIp(ip);
  return plain.version === 4 ? v4Public(plain.bytes) : v6Public(plain.groups);
}

// True when the text is an IP address on the public internet. Anything that is not an address, or
// is one of the private, loopback, link-local, CGNAT, multicast or reserved ranges (IPv4-mapped
// IPv6 judged as the IPv4 address it holds), is false.
export function isPublicAddress(text: string): boolean {
  const ip = parseIp(text);
  return ip !== null && ipPublic(ip);
}

// Names that mean "this machine or this network" whatever they resolve to.
const localName = /(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/;

// Why a push endpoint cannot be used, or null when it can (for a name, only its shape is judged
// here; where it points is checked when the connection is made). `new URL` reads every textual
// form of an IPv4 address (`2130706433`, `0x7f.1`, `127.1`) as the dotted form it means, and the
// bracketed IPv6 forms normalised, so the check sees the address and not the disguise.
export function endpointProblem(endpoint: unknown): string | null {
  let url: URL;
  try {
    url = new URL(String(endpoint));
  } catch {
    return 'That is not a push address';
  }
  if (url.protocol !== 'https:') return 'A push address must use https';
  if (url.username || url.password) return 'A push address cannot hold a password';
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) return 'That is not a push address';
  const ip = parseIp(host);
  if (ip) return ipPublic(ip) ? null : 'A push address must be on the public internet';
  if (localName.test(host.replace(/\.$/, ''))) {
    return 'A push address must be on the public internet';
  }
  return null;
}

// A DNS lookup for net.connect that refuses names which resolve to anywhere private. The check is
// made on the very addresses the connection will use, so there is no gap to rebind a name in.
type Resolve = (
  host: string,
  options: { all: true; verbatim: true },
  done: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void,
) => void;

export function guardedLookup(resolve: Resolve = dnsLookup as Resolve): LookupFunction {
  return (host, options, done) => {
    resolve(host, { all: true, verbatim: true }, (err, addresses) => {
      if (err) return done(err, '');
      const wanted = options.family === 4 || options.family === 6 ? options.family : 0;
      const usable = addresses.filter((a) => !wanted || a.family === wanted);
      // One private answer among public ones is enough to refuse: the resolver may hand it out.
      if (usable.length === 0 || usable.some((a) => !isPublicAddress(a.address))) {
        const refused = new Error(`${host} is not on the public internet`) as NodeJS.ErrnoException;
        refused.code = 'EACCES';
        return done(refused, '');
      }
      if (options.all) return done(null, usable);
      done(null, usable[0]!.address, usable[0]!.family);
    });
  };
}

// POSTs to a push endpoint over https with the guarded lookup, follows no redirects, and gives up
// after `timeoutMs` in all (not only when the connection goes quiet). The answer is its status;
// the body is dropped. Matches the part of `fetch` that sendWebPush uses.
export function guardedFetch(
  url: string,
  init: { method: string; headers: Record<string, string>; body: Uint8Array },
  timeoutMs = 10_000,
  lookup = guardedLookup(),
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      { method: init.method, headers: init.headers, lookup, agent: false },
      (res) => {
        clearTimeout(timer);
        res.destroy();
        resolve(new Response(null, { status: res.statusCode ?? 502 }));
      },
    );
    const timer = setTimeout(() => {
      req.destroy(new Error(`The push service did not answer within ${timeoutMs / 1000} s`));
    }, timeoutMs);
    req.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    req.end(init.body);
  });
}
