import type { IncomingMessage } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clientAddress } from '../src/address.ts';

function request(headers: Record<string, string>): IncomingMessage {
  return { headers, socket: { remoteAddress: '10.0.0.1' } } as unknown as IncomingMessage;
}

describe('clientAddress', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is the connection address by default', () => {
    expect(clientAddress(request({ 'cf-connecting-ip': '1.2.3.4' }))).toBe('10.0.0.1');
  });

  it('is the last x-forwarded-for entry when DOMAIN is set', () => {
    vi.stubEnv('DOMAIN', 'accords.example.com');
    expect(clientAddress(request({ 'x-forwarded-for': '9.9.9.9, 5.6.7.8' }))).toBe('5.6.7.8');
  });

  it('is CF-Connecting-IP when TRUST_CLOUDFLARE is true', () => {
    vi.stubEnv('TRUST_CLOUDFLARE', 'true');
    expect(clientAddress(request({ 'cf-connecting-ip': '1.2.3.4' }))).toBe('1.2.3.4');
  });

  it('falls back to the connection address when the header is missing', () => {
    vi.stubEnv('TRUST_CLOUDFLARE', 'true');
    expect(clientAddress(request({}))).toBe('10.0.0.1');
  });

  it('ignores CF-Connecting-IP when DOMAIN is set, since Caddy passes it through', () => {
    vi.stubEnv('TRUST_CLOUDFLARE', 'true');
    vi.stubEnv('DOMAIN', 'accords.example.com');
    const req = request({ 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '5.6.7.8' });
    expect(clientAddress(req)).toBe('5.6.7.8');
  });
});
