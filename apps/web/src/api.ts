// The app server's JSON API. The session is an HTTP-only cookie the browser sends by itself.

export type Me = {
  id: string;
  username: string;
  displayName: string;
  twoFactor: boolean;
  operator: boolean;
  mustChangePassword: boolean;
  hasPassword: boolean;
};

/** An error from the app server; a refused save carries a reason per failing Order. */
export class ApiError extends Error {
  problems: { index: number; reason: string }[];
  constructor(message: string, problems: { index: number; reason: string }[] = []) {
    super(message);
    this.problems = problems;
  }
}

export type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? `The server answered ${res.status}`, data.problems);
  return data as T;
}
