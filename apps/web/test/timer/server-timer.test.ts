import { describe, expect, it } from 'vitest';
import { adminSql, inviteCode, newPlayer, passDeadline, waitFor } from '../support';

// The server's own timer and sweeps, with nothing from the tests to resolve Phases. These run on
// their own after the other database tests (`npm run test:db`, vitest.timer.config.ts), with the
// minute timer on; everywhere else the tests resolve Phases themselves (see ../global-setup.ts).

// A started Game: Ada is England, Bo is France; the other Nations are in Civil Disorder.
async function startedGame() {
  const ada = await newPlayer('Ada');
  const bo = await newPlayer('Bo');
  const gameId = await ada.service.createGame('Timer', { nation_assignment: 'pick' });
  await bo.service.joinGame(await inviteCode(ada, gameId));
  await ada.service.claimNation(gameId, 'england');
  await bo.service.claimNation(gameId, 'france');
  const phaseId = await ada.service.startGame(gameId);
  return { ada, gameId, phaseId };
}

type T = Awaited<ReturnType<typeof startedGame>>;
const state = async (t: T, id: string) =>
  (await t.ada.service.listPhases(t.gameId)).find((p) => p.id === id);

describe('the server on its own', () => {
  it('resolves a Phase within a minute of its Deadline, with nothing else to wake it', async () => {
    const t = await startedGame();
    await passDeadline(t.phaseId);
    await waitFor(
      'the timer to resolve the Phase',
      async () => !!(await state(t, t.phaseId))?.resolved_at,
      65_000,
    );
  }, 75_000);

  it('resolves every Phase past its Deadline when the database asks', async () => {
    const a = await startedGame();
    const b = await startedGame();
    const open = await startedGame();
    await passDeadline(a.phaseId);
    await passDeadline(b.phaseId);
    // A NOTIFY with no Phase: look at every open Phase.
    await adminSql('select public.poke_resolver()');
    await waitFor('both late Phases to resolve', async () => {
      const done = await Promise.all([a, b].map((g) => state(g, g.phaseId)));
      return done.every((p) => p?.resolved_at) && true;
    });
    expect((await state(open, open.phaseId))?.resolved_at).toBeNull();
  });
});
