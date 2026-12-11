// Failed sign-in and sign-up attempts, counted per key (a username, an address) in memory, so that
// passwords and the join code cannot be guessed by trying many. A key with `limit` failures in a
// window is refused until the window ends.
export class Throttle {
  private failures = new Map<string, { count: number; until: number }>();
  private limit: number;
  private windowMs: number;
  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  blocked(key: string, now = Date.now()): boolean {
    const entry = this.failures.get(key);
    return Boolean(entry && entry.until > now && entry.count >= this.limit);
  }

  failed(key: string, now = Date.now()): void {
    const entry = this.failures.get(key);
    if (entry && entry.until > now) entry.count++;
    else this.failures.set(key, { count: 1, until: now + this.windowMs });
    if (this.failures.size > 10_000) {
      for (const [k, e] of this.failures) if (e.until <= now) this.failures.delete(k);
    }
  }

  succeeded(key: string): void {
    this.failures.delete(key);
  }
}
