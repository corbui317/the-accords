import { createHash, randomBytes } from 'node:crypto';
import { AccountError } from './accounts.ts';

// Optional Google sign-in: on only when the Operator sets both GOOGLE_CLIENT_ID and
// GOOGLE_CLIENT_SECRET. OAuth 2.0 authorization code flow with state and PKCE.
const clientId = process.env.GOOGLE_CLIENT_ID ?? '';
const clientSecret = process.env.GOOGLE_CLIENT_SECRET ?? '';
export const googleOn = Boolean(clientId && clientSecret);
// Tests point these at a stand-in for Google.
const authUrl = process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const tokenUrl = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';

// Where to send the Player to sign in with Google, and the state and verifier to keep until they
// come back.
export function googleStart(redirectUri: string) {
  const state = randomBytes(16).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const url = new URL(authUrl);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email',
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return { url: url.href, state, verifier };
}

// Trades the code Google sent back for the Google account's id (`sub`) and email. The ID token
// comes straight from Google over TLS, so its claims are checked but not its signature.
export async function googleClaims(
  code: string,
  verifier: string,
  redirectUri: string,
): Promise<{ sub: string; email: string | undefined }> {
  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }),
  });
  const { id_token } = (await res.json().catch(() => ({}))) as { id_token?: string };
  try {
    const claims = JSON.parse(
      Buffer.from(id_token?.split('.')[1] ?? '', 'base64url').toString(),
    ) as { iss?: string; aud?: string; exp?: number; sub?: unknown; email?: string };
    if (
      res.ok &&
      ['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss ?? '') &&
      claims.aud === clientId &&
      (claims.exp ?? 0) * 1000 > Date.now() &&
      typeof claims.sub === 'string'
    ) {
      return { sub: claims.sub, email: claims.email };
    }
  } catch {
    // Not an ID token: refused below.
  }
  throw new AccountError('Google sign-in failed');
}
