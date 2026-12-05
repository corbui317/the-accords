import { useCallback, useEffect, useState } from 'react';
import { europe } from '@accords/maps';
import type { GameState } from '@accords/engine';
import type { GameRow, MemberRow, PhaseRow, SeatRow } from './game-service';
import { games, inviteUrl, nationName } from './games';
import { Board } from './Board';
import { Link } from './Link';

type Loaded = { game: GameRow; seats: SeatRow[]; members: MemberRow[]; phases: PhaseRow[] };

export function GameScreen({ id, userId }: { id: string; userId: string }) {
  const [data, setData] = useState<Loaded | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'map' | 'game'>('map');

  const load = useCallback(async () => {
    const game = await games.getGame(id);
    if (!game) return setData(null);
    const [seats, members, phases] = await Promise.all([
      games.listSeats(id),
      games.listMembers(id),
      games.listPhases(id),
    ]);
    setData({ game, seats, members, phases });
  }, [id]);

  useEffect(() => {
    load().catch((e: Error) => setError(e.message));
  }, [load]);

  async function act(fn: () => Promise<unknown>) {
    setError('');
    try {
      await fn();
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (data === undefined) return <div aria-busy="true">{error || 'Loading…'}</div>;
  if (data === null) {
    return (
      <>
        <h1>Game not found</h1>
        <p>
          <Link to="/">Back to your Games</Link>
        </p>
      </>
    );
  }

  const { game, seats, members, phases } = data;
  const isHost = game.host_id === userId;
  const names = new Map(members.map((m) => [m.user_id, m.profiles?.display_name ?? '']));
  const mySeat = seats.find((s) => s.user_id === userId);
  const phase = phases.find((p) => p.id === game.current_phase_id);
  const boardState = phase?.state_before as GameState | undefined;
  const active = game.status !== 'lobby' && boardState !== undefined;

  return (
    <>
      <p>
        <Link to="/">Your Games</Link>
      </p>
      <h1>{game.name}</h1>
      <p>
        {europe.name} · {game.status === 'lobby' ? 'Waiting for Players' : 'In play'} ·{' '}
        {game.nation_assignment === 'random' ? 'Nations dealt at random' : 'Players pick Nations'}
      </p>

      {game.status === 'lobby' && (
        <>
          <label>
            Invite link
            <input
              readOnly
              value={inviteUrl(game.invite_code)}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <h2>Players ({members.length})</h2>
          <ul aria-label="Players">
            {members.map((m) => (
              <li key={m.user_id}>{m.profiles?.display_name}</li>
            ))}
          </ul>
        </>
      )}

      {active ? (
        <div className="game-layout">
          <div className="tabs" role="tablist" aria-label="Game views">
            {(['map', 'game'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                id={`tab-${t}`}
                aria-selected={tab === t}
                aria-controls={`pane-${t}`}
                onClick={() => setTab(t)}
              >
                {t === 'map' ? 'Map' : 'Game'}
              </button>
            ))}
          </div>
          <div
            className="pane board-pane"
            role="tabpanel"
            id="pane-map"
            aria-labelledby="tab-map"
            data-active={tab === 'map'}
          >
            <Board map={europe} state={boardState} />
          </div>
          <div
            className="pane side-pane"
            role="tabpanel"
            id="pane-game"
            aria-labelledby="tab-game"
            data-active={tab === 'game'}
          >
            {phase && (
              <p>
                {phase.season === 'spring' ? 'Spring' : 'Autumn'} {phase.year}, {phase.kind} Phase.
                Deadline {new Date(phase.deadline).toLocaleString()}.
              </p>
            )}

            <h2>Nations</h2>
            <ul aria-label="Seats" className="seats">
              {seats.map((s) => {
                const who = s.user_id
                  ? (names.get(s.user_id) ?? 'Player')
                  : s.kind === 'computer'
                    ? 'Computer'
                    : game.status === 'lobby'
                      ? 'Open'
                      : 'Civil Disorder';
                const canClaim =
                  game.status === 'lobby' &&
                  game.nation_assignment === 'pick' &&
                  s.kind === 'player' &&
                  !s.user_id &&
                  members.some((m) => m.user_id === userId);
                return (
                  <li key={s.id}>
                    <span
                      className="swatch"
                      aria-hidden="true"
                      style={{ background: europe.nations.find((n) => n.id === s.nation)?.color }}
                    />
                    {nationName(europe.nations, s.nation)}: {who}
                    {s.user_id === userId && ' (you)'}
                    {boardState && (
                      <small>
                        {' '}
                        ·{' '}
                        {
                          Object.values(boardState.supplyCenters).filter((n) => n === s.nation)
                            .length
                        }{' '}
                        Supply Centers,{' '}
                        {boardState.units.filter((u) => u.nation === s.nation).length} Units
                      </small>
                    )}
                    {canClaim && (
                      <button
                        type="button"
                        onClick={() => act(() => games.claimNation(id, s.nation))}
                      >
                        Claim {nationName(europe.nations, s.nation)}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {game.status === 'active' && mySeat && (
              <p>You are {nationName(europe.nations, mySeat.nation)}.</p>
            )}
          </div>
        </div>
      ) : (
        <>
          {phase && (
            <p>
              {phase.season === 'spring' ? 'Spring' : 'Autumn'} {phase.year}, {phase.kind} Phase.
              Deadline {new Date(phase.deadline).toLocaleString()}.
            </p>
          )}

          <h2>Nations</h2>
          <ul aria-label="Seats" className="seats">
            {seats.map((s) => {
              const who = s.user_id
                ? (names.get(s.user_id) ?? 'Player')
                : s.kind === 'computer'
                  ? 'Computer'
                  : game.status === 'lobby'
                    ? 'Open'
                    : 'Civil Disorder';
              const canClaim =
                game.status === 'lobby' &&
                game.nation_assignment === 'pick' &&
                s.kind === 'player' &&
                !s.user_id &&
                members.some((m) => m.user_id === userId);
              return (
                <li key={s.id}>
                  <span
                    className="swatch"
                    aria-hidden="true"
                    style={{ background: europe.nations.find((n) => n.id === s.nation)?.color }}
                  />
                  {nationName(europe.nations, s.nation)}: {who}
                  {s.user_id === userId && ' (you)'}
                  {boardState && (
                    <small>
                      {' '}
                      ·{' '}
                      {
                        Object.values(boardState.supplyCenters).filter((n) => n === s.nation).length
                      }{' '}
                      Supply Centers, {boardState.units.filter((u) => u.nation === s.nation).length}{' '}
                      Units
                    </small>
                  )}
                  {canClaim && (
                    <button
                      type="button"
                      onClick={() => act(() => games.claimNation(id, s.nation))}
                    >
                      Claim {nationName(europe.nations, s.nation)}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {game.status === 'active' && mySeat && (
            <p>You are {nationName(europe.nations, mySeat.nation)}.</p>
          )}
        </>
      )}

      {game.status === 'lobby' && isHost && (
        <button type="button" onClick={() => act(() => games.startGame(id))}>
          Start Game
        </button>
      )}
      {game.status === 'lobby' && !isHost && <p>Waiting for the Host to start the Game.</p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
