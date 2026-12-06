// A stand-in for Google's token endpoint, for tests only (GOOGLE_TOKEN_URL points here). The code
// the test sends to the callback becomes the Google account's `sub`; a code starting "other-app"
// gets an ID token meant for another app.
import { createServer } from 'node:http';

createServer(async (req, res) => {
  let text = '';
  for await (const chunk of req) text += chunk;
  const form = new URLSearchParams(text);
  const code = form.get('code') ?? '';
  if (!form.get('code_verifier') || form.get('grant_type') !== 'authorization_code') {
    res.writeHead(400, { 'content-type': 'application/json' });
    return res.end('{"error":"invalid_request"}');
  }
  const claims = {
    iss: 'https://accounts.google.com',
    aud: code.startsWith('other-app') ? 'another-client' : form.get('client_id'),
    sub: code,
    email: `${code}@example.test`,
    exp: Math.floor(Date.now() / 1000) + 300,
  };
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ id_token: `${part({ alg: 'none' })}.${part(claims)}.` }));
}).listen(9999);
