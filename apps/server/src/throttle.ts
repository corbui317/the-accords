// Guesses at passwords and invite codes are slowed down in memory (a restart forgets them, which is
// fine: the pauses are minutes long). Three small tools, used by main.ts and accounts.ts:
//
//   Backoff  counts failures per key (an account, an address). The first `free` cost nothing; each
//            after that pauses the key for `baseMs`, doubling every time up to `maxMs`.
//   Budget   counts every request per key in a fixed window, so one address cannot make the server
//            run password checks as fast as it can send them.
//   Gate     lets only a few password checks run at once, with a short queue behind them.
//
// A password check counts when it starts (Backoff.attempt) and is taken back if it turns out right,
// so checks sent side by side are all counted before any is answered. All three take the clock as
// an argument so tests can move it.

export class Backoff {
  private entries = new Map<string, { n: number; until: number; last: number }>();
  private options: {
    free: number;
    baseMs: number;
    maxMs: number;
    forgetMs?: number;
    maxKeys?: number;
  };
  private now: () => number;
  constructor(options: Backoff['options'], now: () => number = Date.now) {
    this.options = options;
    this.now = now;
  }

  // Seconds the key must still wait, 0 when it may try.
  retryAfter(key: string): number {
    const entry = this.entries.get(key);
    const left = entry ? entry.until - this.now() : 0;
    return left > 0 ? Math.ceil(left / 1000) : 0;
  }

  // Counts a failure that is already known.
  fail(key: string): void {
    this.attempt(key);
  }

  // Counts a check that has not been answered yet. `undo` takes it back, for one that was right.
  attempt(key: string): { undo: () => void } {
    const now = this.now();
    let entry = this.entries.get(key);
    const forget = this.options.forgetMs ?? 24 * 3_600_000;
    if (!entry || now - Math.max(entry.last, entry.until) > forget) {
      entry = { n: 0, until: 0, last: now };
    }
    // Touched keys move to the end, so the oldest are first when the map is trimmed.
    this.entries.delete(key);
    this.entries.set(key, entry);
    const before = entry.until;
    entry.n += 1;
    entry.last = now;
    let set = before;
    if (entry.n > this.options.free) {
      const pause = Math.min(
        this.options.maxMs,
        this.options.baseMs * 2 ** Math.min(30, entry.n - this.options.free - 1),
      );
      set = entry.until = now + pause;
    }
    this.trim(now, key);
    let open = true;
    const mine = entry;
    return {
      undo: () => {
        if (!open) return;
        open = false;
        if (this.entries.get(key) !== mine) return;
        mine.n -= 1;
        // The pause this check started goes with it, unless a later check has set a longer one.
        if (mine.until === set) mine.until = before;
        if (mine.n <= 0 && mine.until <= this.now()) this.entries.delete(key);
      },
    };
  }

  // The key proved itself (the right password): it starts over.
  clear(key: string): void {
    this.entries.delete(key);
  }

  // Never drops `keep`, the key being counted right now: its failure must count.
  private trim(now: number, keep: string): void {
    const max = this.options.maxKeys ?? 10_000;
    if (this.entries.size <= max) return;
    for (const [k, e] of this.entries) {
      if (k !== keep && e.until <= now && now - e.last > 60_000) this.entries.delete(k);
    }
    // Still full: drop the keys that were touched longest ago and are not paused.
    for (const [k, e] of this.entries) {
      if (this.entries.size <= max) break;
      if (k !== keep && e.until <= now) this.entries.delete(k);
    }
  }

  get size(): number {
    return this.entries.size;
  }
}

export class Budget {
  private windows = new Map<string, { start: number; count: number }>();
  private max: number;
  private windowMs: number;
  private now: () => number;
  constructor(max = 60, windowMs = 60_000, now: () => number = Date.now) {
    this.max = max;
    this.windowMs = windowMs;
    this.now = now;
  }

  // Spends one request. Returns 0 when it is within budget, else the seconds until the next window.
  take(key: string): number {
    const now = this.now();
    let w = this.windows.get(key);
    if (!w || now - w.start >= this.windowMs) w = { start: now, count: 0 };
    w.count += 1;
    this.windows.set(key, w);
    if (this.windows.size > 10_000) {
      for (const [k, v] of this.windows) if (now - v.start >= this.windowMs) this.windows.delete(k);
    }
    return w.count > this.max ? Math.max(1, Math.ceil((w.start + this.windowMs - now) / 1000)) : 0;
  }
}

// Thrown when a key is paused or over budget; `seconds` is how long to wait.
export class ThrottledError extends Error {
  seconds: number;
  constructor(seconds: number) {
    super(`Too many attempts. Try again in ${waitText(seconds)}`);
    this.seconds = seconds;
  }
}

// Thrown when too many password checks are already waiting.
export class BusyError extends Error {
  constructor() {
    super('The server is busy. Try again in a few seconds');
  }
}

export function waitText(seconds: number): string {
  if (seconds < 90) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minutes`;
}

export class Gate {
  private running = 0;
  private waiting: (() => void)[] = [];
  private slots: number;
  private queue: number;
  constructor(slots: number, queue: number) {
    this.slots = slots;
    this.queue = queue;
  }

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.running >= this.slots) {
      if (this.waiting.length >= this.queue) throw new BusyError();
      // The slot is handed over as it is freed, so `running` stays the same.
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      this.running++;
    }
    try {
      return await work();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.running--;
    }
  }
}

// Runs `work` on every item, at most `limit` at a time.
export async function mapLimit<T>(items: T[], limit: number, work: (item: T) => Promise<void>) {
  let next = 0;
  const lane = async () => {
    while (next < items.length) await work(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}

// Wrong passwords and invite codes: from the 21st failure an address waits 30 seconds, doubling to
// 15 minutes. Wrong passwords: from the 6th an account waits a minute, doubling to an hour.
export const addressFailures = new Backoff({ free: 20, baseMs: 30_000, maxMs: 15 * 60_000 });
export const accountFailures = new Backoff({ free: 5, baseMs: 60_000, maxMs: 60 * 60_000 });
// Every password route: 60 requests a minute per address.
export const passwordBudget = new Budget(60, 60_000);
// At most two scrypt checks at once, 32 more waiting; then the server says it is busy.
export const passwordChecks = new Gate(2, 32);
