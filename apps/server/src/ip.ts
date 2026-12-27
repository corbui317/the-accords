import { isIPv4, isIPv6 } from 'node:net';

// An IP address read from text, as its numbers. IPv6 comes as eight 16-bit groups, with an
// embedded dotted IPv4 tail (`::ffff:1.2.3.4`) folded into the last two groups. A zone suffix
// (`fe80::1%eth0`) is dropped and brackets are ignored. Anything that is not an address is null.
export type ParsedIp = { version: 4; bytes: number[] } | { version: 6; groups: number[] };

export function parseIp(text: string): ParsedIp | null {
  let s = text.trim();
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  const zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone);
  if (isIPv4(s)) return { version: 4, bytes: s.split('.').map(Number) };
  if (!isIPv6(s)) return null;
  let tail: number[] = [];
  const lastColon = s.lastIndexOf(':');
  const dotted = s.slice(lastColon + 1);
  if (dotted.includes('.')) {
    const b = dotted.split('.').map(Number);
    tail = [b[0]! * 256 + b[1]!, b[2]! * 256 + b[3]!];
    s = s.slice(0, lastColon + 1) + '0:0';
  }
  const [head = '', rest, ...extra] = s.split('::');
  if (extra.length) return null;
  const left = head ? head.split(':') : [];
  const right = rest === undefined ? [] : rest ? rest.split(':') : [];
  const fill = rest === undefined ? 0 : 8 - left.length - right.length;
  if (fill < 0 || (rest === undefined && left.length !== 8)) return null;
  const groups = [...left, ...Array<string>(fill).fill('0'), ...right].map((g) => parseInt(g, 16));
  if (groups.length !== 8 || groups.some((g) => Number.isNaN(g))) return null;
  if (tail.length) groups.splice(6, 2, ...tail);
  return { version: 6, groups };
}

// IPv4-mapped IPv6 (`::ffff:a.b.c.d`) is the IPv4 address it wraps.
export function unmapIp(ip: ParsedIp): ParsedIp {
  if (ip.version === 6 && ip.groups.slice(0, 5).every((g) => g === 0) && ip.groups[5] === 0xffff) {
    const [hi, lo] = [ip.groups[6]!, ip.groups[7]!];
    return { version: 4, bytes: [hi >> 8, hi & 255, lo >> 8, lo & 255] };
  }
  return ip;
}
