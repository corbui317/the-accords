// The app server's JSON API. The session is an HTTP-only cookie the browser sends by itself.

export type Me = {
  id: string;
  username: string;
  displayName: string;
  twoFactor: boolean;
  operator: boolean;
  mustChangePassword: boolean;
};

export type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `The server answered ${res.status}`);
  return data as T;
}
