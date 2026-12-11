import { manualResolver, timedResolver } from './support';

// The tests pass Deadlines by hand and resolve Phases themselves (resolveNow), so the server's
// minute timer must not resolve one in between: it is off while they run, and on again after.
// The timer's own tests run alone afterwards (test/timer, vitest.timer.config.ts).
export default async function setup() {
  await manualResolver();
  return timedResolver;
}
