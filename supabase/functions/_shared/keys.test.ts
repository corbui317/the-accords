import { describe, expect, it } from 'vitest';
import { fromScheduler, publishableKey, serverKey } from './keys';

const asking = (apikey?: string) =>
  new Request('http://x', { method: 'POST', headers: apikey ? { apikey } : {} });

describe('fromScheduler', () => {
  const hosted = { SUPABASE_SECRET_KEYS: '{"default":"sb_secret_d","scheduler":"sb_secret_s"}' };

  it('accepts the scheduler key when there is one, and nothing else', () => {
    expect(fromScheduler(asking('sb_secret_s'), hosted)).toBe(true);
    expect(fromScheduler(asking('sb_secret_d'), hosted)).toBe(false);
    expect(fromScheduler(asking('sb_publishable_p'), hosted)).toBe(false);
    expect(fromScheduler(asking(), hosted)).toBe(false);
  });

  it('falls back to the default secret key (local), then to the single-key variable', () => {
    expect(
      fromScheduler(asking('sb_secret_d'), { SUPABASE_SECRET_KEYS: '{"default":"sb_secret_d"}' }),
    ).toBe(true);
    expect(fromScheduler(asking('sb_secret_o'), { SUPABASE_SECRET_KEY: 'sb_secret_o' })).toBe(true);
  });

  it('refuses everything when no key is configured', () => {
    expect(fromScheduler(asking(''), {})).toBe(false);
    expect(fromScheduler(asking('x'), { SUPABASE_SECRET_KEYS: 'not json' })).toBe(false);
  });
});

describe('serverKey and publishableKey', () => {
  it('use the default named key, or the single-key fallback', () => {
    expect(serverKey({ SUPABASE_SECRET_KEYS: '{"scheduler":"s","default":"d"}' })).toBe('d');
    expect(serverKey({ SUPABASE_SECRET_KEY: 'o' })).toBe('o');
    expect(publishableKey({ SUPABASE_PUBLISHABLE_KEYS: '{"default":"p"}' })).toBe('p');
    expect(publishableKey({ SUPABASE_PUBLISHABLE_KEY: 'q' })).toBe('q');
    expect(publishableKey({})).toBe('');
  });

  it('serverKey never returns the scheduler key', () => {
    expect(() => serverKey({ SUPABASE_SECRET_KEYS: '{"scheduler":"s"}' })).toThrow(/default/);
    expect(serverKey({ SUPABASE_SECRET_KEYS: '{"scheduler":"s","default":"d"}' })).not.toBe('s');
  });

  it('serverKey says so when there is no secret key at all', () => {
    expect(() => serverKey({})).toThrow(/SUPABASE_SECRET_KEY/);
  });
});
