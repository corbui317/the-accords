import { execFileSync } from 'node:child_process';

export type LocalSupabase = {
  url: string;
  publishableKey: string;
  secretKey: string;
  mailUrl: string;
  jwtSecret: string;
};

let cached: LocalSupabase | undefined;

// Reads the running local Supabase's URL and keys (the CLI's well-known local publishable and secret keys, not real secrets).
export function localSupabase(): LocalSupabase {
  if (!cached) {
    const out = execFileSync('npx', ['supabase', 'status', '-o', 'json'], {
      cwd: new URL('../../../..', import.meta.url).pathname,
      encoding: 'utf8',
    });
    const s = JSON.parse(out.slice(out.indexOf('{')));
    cached = {
      url: s.API_URL,
      publishableKey: s.PUBLISHABLE_KEY,
      secretKey: s.SECRET_KEY,
      mailUrl: s.MAILPIT_URL ?? s.INBUCKET_URL,
      jwtSecret: s.JWT_SECRET,
    };
  }
  return cached;
}
