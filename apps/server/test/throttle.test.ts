import { describe, expect, it } from 'vitest';
import { addressKey } from '../src/address.ts';
import { Backoff, BusyError, Budget, Gate, mapLimit } from '../src/throttle.ts';

function clock(start = 1_000_000) {
  const time = { now: start };
  return { time, now: () => time.now };
}

describe('Backoff', () => {
  const account = { free: 5, baseMs: 60_000, maxMs: 3_600_000 };

  it('pauses an account from the 6th failure, a minute doubling to an hour', () => {
    const { time, now } = clock();
    const backoff = new Backoff(account, now);
    for (let i = 0; i < 5; i++) backoff.fail('ada');
    expect(backoff.retryAfter('ada')).toBe(0);
    backoff.fail('ada');
    expect(backoff.retryAfter('ada')).toBe(60);
    expect(backoff.retryAfter('bob')).toBe(0);
    time.now += 60_000;
    expect(backoff.retryAfter('ada')).toBe(0);
    backoff.fail('ada');
    expect(backoff.retryAfter('ada')).toBe(120);
    const waits = [];
    for (let i = 0; i < 8; i++) {
      time.now += 3_600_000;
      backoff.fail('ada');
      waits.push(backoff.retryAfter('ada'));
    }
    expect(waits.at(-1)).toBe(3600);
  });

  it('pauses an address from the 21st failure, 30 seconds doubling to 15 minutes', () => {
    const { time, now } = clock();
    const backoff = new Backoff({ free: 20, baseMs: 30_000, maxMs: 900_000 }, now);
    for (let i = 0; i < 20; i++) backoff.fail('1.2.3.4');
    expect(backoff.retryAfter('1.2.3.4')).toBe(0);
    backoff.fail('1.2.3.4');
    expect(backoff.retryAfter('1.2.3.4')).toBe(30);
    time.now += 30_000;
    backoff.fail('1.2.3.4');
    expect(backoff.retryAfter('1.2.3.4')).toBe(60);
    for (let i = 0; i < 10; i++) {
      time.now += 900_000;
      backoff.fail('1.2.3.4');
    }
    expect(backoff.retryAfter('1.2.3.4')).toBe(900);
  });

  it('counts a check from the moment it starts, and takes it back when the password was right', () => {
    const { now } = clock();
    const backoff = new Backoff(account, now);
    const started = Array.from({ length: 5 }, () => backoff.attempt('ada'));
    // Five checks are under way and count already: the next failure is the 6th.
    backoff.fail('ada');
    expect(backoff.retryAfter('ada')).toBe(60);
    const other = new Backoff(account, now);
    const six = Array.from({ length: 6 }, () => other.attempt('ada'));
    expect(other.retryAfter('ada')).toBe(60);
    for (const attempt of six) attempt.undo();
    expect(other.retryAfter('ada')).toBe(0);
    expect(other.size).toBe(0);
    for (const attempt of started) attempt.undo();
  });

  it('forgets a success', () => {
    const { now } = clock();
    const backoff = new Backoff(account, now);
    for (let i = 0; i < 4; i++) backoff.fail('ada');
    backoff.clear('ada');
    backoff.fail('ada');
    backoff.fail('ada');
    expect(backoff.retryAfter('ada')).toBe(0);
  });

  it('forgets an account that has been quiet for a day', () => {
    const { time, now } = clock();
    const backoff = new Backoff(account, now);
    for (let i = 0; i < 6; i++) backoff.fail('ada');
    time.now += 25 * 3_600_000;
    backoff.fail('ada');
    expect(backoff.retryAfter('ada')).toBe(0);
  });

  it('does not grow without bound', () => {
    const { now } = clock();
    const backoff = new Backoff({ ...account, maxKeys: 100 }, now);
    for (let i = 0; i < 500; i++) backoff.fail(`name${i}`);
    expect(backoff.size).toBeLessThanOrEqual(100);
  });

  it('still counts a new key when every other key is paused', () => {
    const { now } = clock();
    const backoff = new Backoff({ free: 0, baseMs: 60_000, maxMs: 3_600_000, maxKeys: 10 }, now);
    for (let i = 0; i < 10; i++) backoff.fail(`name${i}`);
    backoff.fail('ada');
    expect(backoff.retryAfter('ada')).toBe(60);
  });
});

describe('Budget', () => {
  it('allows 60 requests a minute per address', () => {
    const { time, now } = clock();
    const budget = new Budget(60, 60_000, now);
    for (let i = 0; i < 60; i++) expect(budget.take('1.2.3.4')).toBe(0);
    expect(budget.take('1.2.3.4')).toBe(60);
    expect(budget.take('5.6.7.8')).toBe(0);
    time.now += 30_000;
    expect(budget.take('1.2.3.4')).toBe(30);
    time.now += 30_000;
    expect(budget.take('1.2.3.4')).toBe(0);
  });
});

describe('addressKey', () => {
  it('keeps IPv4 as it is', () => {
    expect(addressKey('203.0.113.7')).toBe('203.0.113.7');
  });

  it('counts IPv6 per /64', () => {
    const a = addressKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd');
    expect(a).toBe(addressKey('2001:0db8:0001:0002::1'));
    expect(a).not.toBe(addressKey('2001:db8:1:3::1'));
    expect(addressKey('2001:db8::1')).toBe(addressKey('2001:db8:0:0:ffff::2'));
  });

  it('counts a mapped IPv4 address as the IPv4 address', () => {
    expect(addressKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(addressKey('::ffff:cb00:7107')).toBe('203.0.113.7');
  });
});

describe('Gate', () => {
  function work() {
    let finish!: () => void;
    const done = new Promise<void>((resolve) => (finish = resolve));
    return { finish, run: () => done };
  }

  it('lets two run, makes a third wait and refuses past the queue', async () => {
    const gate = new Gate(2, 2);
    const started: number[] = [];
    const jobs = [work(), work(), work(), work(), work()];
    const results = jobs.map((job, i) =>
      gate.run(() => {
        started.push(i);
        return job.run();
      }),
    );
    await Promise.resolve();
    expect(started).toEqual([0, 1]);
    // Two running, two waiting (jobs 2 and 3): the fifth is refused.
    await expect(results[4]).rejects.toBeInstanceOf(BusyError);
    jobs[0]!.finish();
    await results[0];
    await Promise.resolve();
    expect(started).toEqual([0, 1, 2]);
    for (const job of jobs) job.finish();
    await Promise.all(results.slice(0, 4));
    expect(started).toEqual([0, 1, 2, 3]);
    // Free again.
    await expect(gate.run(async () => 'ok')).resolves.toBe('ok');
  });
});

describe('mapLimit', () => {
  it('runs at most six at a time and all of them', async () => {
    let running = 0;
    let most = 0;
    const done: number[] = [];
    await mapLimit(
      Array.from({ length: 20 }, (_, i) => i),
      6,
      async (i) => {
        running++;
        most = Math.max(most, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running--;
        done.push(i);
      },
    );
    expect(most).toBe(6);
    expect(done).toHaveLength(20);
  });
});
