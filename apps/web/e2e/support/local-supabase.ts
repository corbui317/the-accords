import { execFileSync } from 'node:child_process';

export type LocalSupabase = {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  mailUrl: string;
  jwtSecret: string;
};

let cached: LocalSupabase | undefined;

// Reads the running local Supabase's URL and keys (well-known local development keys, not secrets).
export function localSupabase(): LocalSupabase {
  if (!cached) {
    const out = execFileSync('npx', ['supabase', 'status', '-o', 'json'], {
      cwd: new URL('../../../..', import.meta.url).pathname,
      encoding: 'utf8',
    });
    const s = JSON.parse(out.slice(out.indexOf('{')));
    cached = {
      url: s.API_URL,
      anonKey: s.ANON_KEY ?? s.PUBLISHABLE_KEY,
      serviceRoleKey: s.SERVICE_ROLE_KEY ?? s.SECRET_KEY,
      mailUrl: s.MAILPIT_URL ?? s.INBUCKET_URL,
      jwtSecret: s.JWT_SECRET,
    };
  }
  return cached;
}
