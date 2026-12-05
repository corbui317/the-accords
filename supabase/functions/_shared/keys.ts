// Supabase's keys as the Edge Function runtime provides them. SUPABASE_SECRET_KEYS and
// SUPABASE_PUBLISHABLE_KEYS are JSON objects of named keys (hosted: "default", plus our
// "scheduler" secret key); the local CLI also sets them, with only "default". The single-key
// variables SUPABASE_SECRET_KEY / SUPABASE_PUBLISHABLE_KEY are the documented local fallback.
// Pass `Deno.env.toObject()` as env. Tested in keys.test.ts.
export type Env = Record<string, string | undefined>;

function named(env: Env, plural: string, single: string): Record<string, string> {
  const json = env[plural];
  if (json) {
    try {
      const parsed = JSON.parse(json) as unknown;
      if (parsed && typeof parsed === 'object') return parsed as Record<string, string>;
    } catch {
      // fall through to the single key
    }
  }
  const one = env[single];
  return one ? { default: one } : {};
}

// The key this function uses to call Supabase's own APIs with full access.
export function serverKey(env: Env): string {
  const keys = named(env, 'SUPABASE_SECRET_KEYS', 'SUPABASE_SECRET_KEY');
  return keys['default'] ?? Object.values(keys)[0] ?? '';
}

// The publishable key, for calls made with a Player's own token (same as the browser sends).
export function publishableKey(env: Env): string {
  const keys = named(env, 'SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_PUBLISHABLE_KEY');
  return keys['default'] ?? Object.values(keys)[0] ?? '';
}

function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// True when the request's `apikey` header is our scheduler's secret key: the `scheduler` key when
// there is one (hosted), otherwise the default secret key (local). Publishable keys, Player
// tokens and the empty key never match.
export function fromScheduler(req: Request, env: Env): boolean {
  const keys = named(env, 'SUPABASE_SECRET_KEYS', 'SUPABASE_SECRET_KEY');
  const expected = keys['scheduler'] ?? keys['default'] ?? '';
  return expected !== '' && same(req.headers.get('apikey') ?? '', expected);
}
