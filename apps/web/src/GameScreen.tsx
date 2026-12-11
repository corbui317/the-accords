import { useCallback, useEffect, useRef, useState } from 'react';
import { artCatalogue, catalogue } from '@accords/maps';
import { formatOrder, unitKeyOf } from '@accords/engine';
import type { GameState, Order, Results } from '@accords/engine';
import type { GameView } from './game-service';
import { ApiError } from './api';
import { games, inviteUrl, nationName } from './games';
import { Board } from './Board';
import { Channels } from './Channels';
import { Countdown } from './Countdown';
import { Link } from './Link';
import { useOrderEntry } from './OrderPanel';
import { seatsToPrompt } from './host';
import { resultHighlights, resultMarks, sortPhases } from './history';

type Loaded = NonNullable<GameView>;
type AnyPhase = Loaded['past_phases'][number];

// Every Phase of the Game in the order it was played.
const playedOf = (d: Loaded): AnyPhase[] =>
  sortPhases([...(d.phase ? [d.phase] : []), ...d.past_phases]);

const noOrders: Order[] = [];
const seasonName: Record<string, string> = { spring: 'Spring', autumn: 'Autumn', winter: 'Winter' };

export function GameScreen({ id, userId }: { id: string; userId: string }) {
  const [data, setData] = useState<Loaded | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'map' | 'game' | 'channels'>('map');
  const [unread, setUnread] = useState(0);
  const [viewId, setViewId] = useState<string | null>(null);
  const [reassign, setReassign] = useState('');
  // Results of past Phases, loaded when history opens them (a resolved Phase never changes).
  const [pastResults, setPastResults] = useState<Record<string, unknown>>({});
  const requested = useRef(new Set<string>());
  const [draft, setDraft] = useState<Order[] | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);
  // After a refused save: why each Order failed, and the Orders stay as entered.
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const refused = useRef(false);
  const latest = useRef<Order[]>(noOrders);

  const load = useCallback(async () => setData(await games.gameView(id)), [id]);

  useEffect(() => {
    load().catch((e: Error) => setError(e.message));
  }, [load]);

  // A slow refresh picks up a new Phase, a changed Game and who has submitted.
  useEffect(() => {
    const timer = setInterval(() => void load().catch((e: Error) => setError(e.message)), 15_000);
    return () => clearInterval(timer);
  }, [load]);

  // History opens a past Phase: load its results and those of the Phase before it.
  useEffect(() => {
    if (!data || !viewId) return;
    const played = playedOf(data);
    const at = played.findIndex((p) => p.id === viewId);
    const wanted = [played[at], played[at - 1]].filter(
      (p) =>
        p?.resolved_at &&
        p.id !== data.phase?.id &&
        !(p.id in pastResults) &&
        !requested.current.has(p.id),
    );
    for (const p of wanted) {
      // Asked once: a refresh or another result arriving does not ask again while this one is out.
      requested.current.add(p!.id);
      games
        .phaseResults(p!.id)
        .then((r) => setPastResults((all) => ({ ...all, [p!.id]: r })))
        .catch((e: Error) => {
          requested.current.delete(p!.id);
          setError(e.message);
        });
    }
  }, [data, viewId, pastResults]);

  // A new Phase starts from the Orders saved for it: a refused list from the Phase before does
  // not carry over.
  const phaseIdNow = data?.phase?.id;
  useEffect(() => {
    refused.current = false;
    setReasons({});
    setDraft(null);
  }, [phaseIdNow]);

  async function act(fn: () => Promise<unknown>) {
    setError('');
    try {
      await fn();
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const phaseNow = data?.phase ?? undefined;
  const mySeatNow = data?.seats.find((s) => s.user_id === userId);
  const stateNow = phaseNow?.state_before as GameState | undefined;
  const closed = !data?.can_order;
  const myOrders = draft ?? data?.my_orders?.orders ?? noOrders;
  if (pending.current === 0) latest.current = myOrders;
  const entry = useOrderEntry({
    map: data ? catalogue[data.game.map_id] : undefined,
    state: stateNow,
    nation: mySeatNow?.nation ?? '',
    orders: myOrders,
    disabled: closed || !stateNow || !mySeatNow,
    reasons,
    onChange: saveOrders,
  });

  // Orders are saved as they change, one request at a time; changing them withdraws a submission.
  function saveOrders(change: (latest: Order[]) => Order[]) {
    if (!phaseNow) return;
    const phaseId = phaseNow.id;
    const orders = change(latest.current);
    latest.current = orders;
    setDraft(orders);
    setError('');
    pending.current += 1;
    saving.current = saving.current
      .then(() => games.saveOrders(phaseId, orders, false))
      .then(() => {
        refused.current = false;
        setReasons({});
        return load();
      })
      .catch((e: Error) => {
        setError(e.message);
        const problems = e instanceof ApiError ? e.problems : [];
        if (problems.length === 0) return;
        refused.current = true;
        setReasons(
          Object.fromEntries(
            problems.flatMap((p) => {
              const order = orders[p.index];
              return order ? [[unitKeyOf(order), p.reason]] : [];
            }),
          ),
        );
      })
      .finally(() => {
        pending.current -= 1;
        if (pending.current === 0 && !refused.current) setDraft(null);
      });
  }

  if (data === undefined) return <div aria-busy="true">{error || 'Loading…'}</div>;
  if (data === null) {
    return (
      <div className="paper">
        <h1>Game not found</h1>
        <p>
          <Link to="/">Back to your Games</Link>
        </p>
      </div>
    );
  }

  const { game, seats, members, submissions, invites } = data;
  const drawVotes = data.draw_votes;
  const map = catalogue[game.map_id];
  const art = artCatalogue[game.map_id];
  if (!map || !art) {
    return (
      <div className="paper">
        <h1>Unknown Map</h1>
        <p>This Game is played on a Map this server does not have.</p>
      </div>
    );
  }
  const submitted = new Map(submissions.map((x) => [x.seat_id, x.submitted]));
  const iSubmitted = mySeatNow ? submitted.get(mySeatNow.id) === true : false;
  const isHost = game.host_id === userId;
  const names = new Map(members.map((m) => [m.user_id, m.profiles?.display_name ?? '']));
  const mySeat = seats.find((s) => s.user_id === userId);
  const phase = data.phase ?? undefined;
  // History: any past Phase can be shown with everyone's Orders and what became of them.
  const played = playedOf(data);
  const resultsOf = (p: AnyPhase | undefined) =>
    (p && p.id === phase?.id ? phase.results : p && pastResults[p.id]) as
      Results | null | undefined;
  const viewIndex = played.findIndex((p) => p.id === (viewId ?? phase?.id));
  const viewed = played[viewIndex] ?? phase;
  const past = viewed !== undefined && viewed.id !== phase?.id;
  const shown = viewed?.resolved_at ? (resultsOf(viewed) ?? null) : null;
  const boardState = viewed?.state_before as GameState | undefined;
  const phaseTitle = (p: AnyPhase) =>
    (p.state_before as GameState).finished
      ? `Final position, ${seasonName[p.season]} ${p.year}`
      : `${seasonName[p.season]} ${p.year}, ${p.kind}`;
  const mapMarks = shown && past ? resultMarks(shown) : entry.marks;
  const mapHighlights = shown && past ? resultHighlights(shown) : entry.highlights;
  const arrivedBy = past ? resultsOf(played[viewIndex - 1]) : (data.arrived_by as Results | null);
  const prompts = seatsToPrompt(game, seats, userId);
  const nationLabel = (nation: string) => nationName(map.nations, nation);
  const active = game.status !== 'lobby' && boardState !== undefined;
  // The end of the Game: the engine's winner, or a Draw shared by the Nations still in it.
  const endState = game.status === 'finished' ? stateNow : undefined;
  const drawShared =
    endState && !endState.winner
      ? map.nations.filter((n) => !endState.eliminated.includes(n.id)).map((n) => n.name)
      : [];
  const votes = new Map(drawVotes.map((v) => [v.seat_id, v.agree]));
  const canVote =
    game.status === 'active' &&
    !game.paused &&
    !past &&
    mySeat !== undefined &&
    !stateNow?.eliminated.includes(mySeat.nation);
  const myVote = mySeat ? votes.get(mySeat.id) : undefined;

  return (
    <>
      <p>
        <Link to="/">Your Games</Link>
      </p>
      <h1>{game.name}</h1>
      <p>
        {map.name} ·{' '}
        {game.status === 'lobby'
          ? 'Waiting for Players'
          : game.status === 'finished'
            ? 'Finished'
            : 'In play'}{' '}
        · {game.nation_assignment === 'random' ? 'Nations dealt at random' : 'Players pick Nations'}
      </p>

      {endState && (
        <section aria-label="Game over" className="game-over">
          <h2>Game over</h2>
          {endState.winner ? (
            <p>
              Solo Victory: {nationName(map.nations, endState.winner)} wins with more than half of
              the Supply Centers.
            </p>
          ) : (
            <p>The Game ended in a Draw, shared by {drawShared.join(', ')}.</p>
          )}
          <p>
            <small>The final Map is below. Step back through the Game with History.</small>
          </p>
        </section>
      )}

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
            {(['map', 'game', 'channels'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                id={`tab-${t}`}
                aria-selected={tab === t}
                aria-controls={`pane-${t}`}
                onClick={() => setTab(t)}
              >
                {t === 'map' ? 'Map' : t === 'game' ? 'Game' : 'Channels'}
                {t === 'channels' && unread > 0 && (
                  <span className="unread" aria-label={`${unread} unread`}>
                    {unread}
                  </span>
                )}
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
            {played.length > 1 && (
              <nav className="history" aria-label="History">
                <button
                  type="button"
                  disabled={viewIndex <= 0}
                  onClick={() => setViewId(played[viewIndex - 1]?.id ?? null)}
                >
                  ◀ Earlier
                </button>
                <span aria-live="polite">
                  Viewing {viewed && phaseTitle(viewed)}
                  {past ? ' (past)' : ''}
                </span>
                <button
                  type="button"
                  disabled={viewIndex < 0 || viewIndex >= played.length - 1}
                  onClick={() => {
                    const next = played[viewIndex + 1];
                    setViewId(next && next.id !== phase?.id ? next.id : null);
                  }}
                >
                  Later ▶
                </button>
                {past && (
                  <button type="button" className="quiet" onClick={() => setViewId(null)}>
                    Back to now
                  </button>
                )}
              </nav>
            )}
            <Board
              map={map}
              art={art}
              state={boardState}
              highlights={mapHighlights}
              marks={mapMarks}
              arrivals={arrivedBy ? resultMarks(arrivedBy) : []}
              onTap={mySeat && !closed && !past ? entry.tap : undefined}
            />
            {mySeat && game.status === 'active' && !past && entry.panel}
          </div>
          <div
            className="pane side-pane"
            role="tabpanel"
            id="pane-game"
            aria-labelledby="tab-game"
            data-active={tab === 'game'}
          >
            {past && shown && (
              <section aria-label="Results">
                <h2>Results: {phaseTitle(viewed)}</h2>
                <ul className="results">
                  {shown.orders
                    .filter((r) => !r.implicit)
                    .map((r, i) => (
                      <li key={i} data-outcome={r.outcome}>
                        <span
                          className="swatch"
                          aria-hidden="true"
                          style={{
                            background: map.nations.find((n) => n.id === r.order.nation)?.color,
                          }}
                        />
                        {formatOrder(r.order)}: <strong>{r.outcome}</strong>
                        {r.reason ? <small> ({r.reason})</small> : null}
                      </li>
                    ))}
                </ul>
                {shown.orders.some((r) => r.implicit) && (
                  <p>
                    <small>Units with no Orders held.</small>
                  </p>
                )}
              </section>
            )}
            {phase && !past && (
              <>
                <p>
                  {seasonName[phase.season]} {phase.year}, {phase.kind} Phase.
                </p>
                {game.status === 'active' && !game.paused && (
                  <Countdown deadline={phase.deadline} />
                )}
                {game.paused && <p>The Game is paused.</p>}
              </>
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
                  <li key={s.id} className="card">
                    <span
                      className="swatch"
                      aria-hidden="true"
                      style={{ background: map.nations.find((n) => n.id === s.nation)?.color }}
                    />
                    {nationName(map.nations, s.nation)}: {who}
                    {s.user_id === userId && ' (you)'}
                    {game.status === 'active' && s.user_id && (
                      <strong data-submitted={submitted.get(s.id) === true}>
                        {' '}
                        {submitted.get(s.id) === true ? '· Submitted' : '· Waiting'}
                      </strong>
                    )}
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
                        Claim {nationName(map.nations, s.nation)}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {game.status === 'active' && mySeat && (
              <section aria-label="Draw">
                <h2>Draw</h2>
                <p>
                  A Draw ends the Game when every Nation still in it votes yes. Votes start again
                  with each new Phase.
                </p>
                <ul aria-label="Draw votes">
                  {seats
                    .filter(
                      (s) =>
                        (s.user_id || s.kind === 'computer') &&
                        !stateNow?.eliminated.includes(s.nation),
                    )
                    .map((s) => (
                      <li key={s.id}>
                        {nationLabel(s.nation)}
                        {s.kind === 'computer' && ' (Computer)'}:{' '}
                        {votes.get(s.id) === undefined
                          ? 'not voted'
                          : votes.get(s.id)
                            ? 'yes'
                            : 'no'}
                      </li>
                    ))}
                </ul>
                {canVote && (
                  <p>
                    <button
                      type="button"
                      disabled={myVote === true}
                      onClick={() => act(() => games.voteDraw(id, true))}
                    >
                      {drawVotes.length === 0 ? 'Propose a Draw' : 'Vote yes to a Draw'}
                    </button>{' '}
                    <button
                      type="button"
                      disabled={myVote === false}
                      onClick={() => act(() => games.voteDraw(id, false))}
                    >
                      Vote no to a Draw
                    </button>
                  </p>
                )}
              </section>
            )}
            {game.status === 'active' && isHost && (
              <section aria-label="Host tools">
                <h2>Host tools</h2>
                <p>
                  <button
                    type="button"
                    onClick={() => act(() => games.setPaused(id, !game.paused))}
                  >
                    {game.paused ? 'Resume Game' : 'Pause Game'}
                  </button>{' '}
                  <button type="button" onClick={() => act(() => games.extendDeadline(id, 60))}>
                    Extend 1 hour
                  </button>{' '}
                  <button type="button" onClick={() => act(() => games.extendDeadline(id, 1440))}>
                    Extend 1 day
                  </button>
                </p>
                {prompts.length > 0 && (
                  <ul aria-label="Missed Orders">
                    {prompts.map((s) => (
                      <li key={s.id}>
                        {nationLabel(s.nation)} ({names.get(s.user_id ?? '') ?? 'Player'}) has
                        missed {s.missed_count} Phases in a row.{' '}
                        <button
                          type="button"
                          onClick={() => act(() => games.reassignNation(id, s.nation))}
                        >
                          Hand {nationLabel(s.nation)} to a new Player
                        </button>{' '}
                        <button
                          type="button"
                          onClick={() => act(() => games.handToComputer(id, s.nation))}
                        >
                          Hand {nationLabel(s.nation)} to a Computer
                        </button>{' '}
                        <button
                          type="button"
                          onClick={() => act(() => games.leaveInCivilDisorder(id, s.nation))}
                        >
                          Leave {nationLabel(s.nation)} in Civil Disorder
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {invites.length > 0 && (
                  <ul aria-label="Waiting for a new Player">
                    {invites.map((i) => (
                      <li key={i.code}>
                        <label>
                          Invite link for {nationLabel(i.nation)}
                          <input
                            readOnly
                            value={inviteUrl(i.code)}
                            onFocus={(e) => e.target.select()}
                          />
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
                <label>
                  Nation to reassign
                  <select value={reassign} onChange={(e) => setReassign(e.target.value)}>
                    <option value="">Choose a Nation</option>
                    {seats
                      .filter((s) => s.user_id !== userId)
                      .map((s) => (
                        <option key={s.id} value={s.nation}>
                          {nationLabel(s.nation)}
                          {s.kind === 'computer' ? ' (Computer)' : ''}
                        </option>
                      ))}
                  </select>
                </label>{' '}
                <button
                  type="button"
                  disabled={!reassign}
                  onClick={() =>
                    act(async () => {
                      const computer =
                        seats.find((s) => s.nation === reassign)?.kind === 'computer';
                      await (computer
                        ? games.handToPlayer(id, reassign)
                        : games.reassignNation(id, reassign));
                      setReassign('');
                    })
                  }
                >
                  Hand to a new Player
                </button>{' '}
                <button
                  type="button"
                  disabled={
                    !reassign || seats.find((s) => s.nation === reassign)?.kind === 'computer'
                  }
                  onClick={() =>
                    act(async () => {
                      await games.handToComputer(id, reassign);
                      setReassign('');
                    })
                  }
                >
                  Hand to a Computer
                </button>
              </section>
            )}
            {game.status === 'active' && mySeat && (
              <>
                <p>You are {nationName(map.nations, mySeat.nation)}.</p>
                {!closed && (
                  <button
                    type="button"
                    onClick={() =>
                      act(async () => {
                        await saving.current;
                        if (phase) await games.setSubmitted(phase.id, !iSubmitted);
                      })
                    }
                  >
                    {iSubmitted ? 'Withdraw submission' : 'Submit Orders'}
                  </button>
                )}
                {iSubmitted && <p>Your Orders are submitted.</p>}
              </>
            )}
          </div>
          {mySeat && (
            <div
              className="pane channels-pane"
              role="tabpanel"
              id="pane-channels"
              aria-labelledby="tab-channels"
              data-active={tab === 'channels'}
            >
              <Channels
                gameId={id}
                nations={map.nations.filter((n) => seats.some((s) => s.nation === n.id))}
                seats={seats}
                myNation={mySeat.nation}
                canSend={game.status === 'active'}
                poll={game.status === 'active'}
                visible={tab === 'channels' || !window.matchMedia('(max-width: 899px)').matches}
                onUnread={setUnread}
                phaseLabel={(phaseId) => {
                  const p = played.find((x) => x.id === phaseId);
                  return p ? `${seasonName[p.season]} ${p.year}, ${p.kind}` : '';
                }}
              />
            </div>
          )}
        </div>
      ) : (
        <>
          {phase && (
            <p>
              {seasonName[phase.season]} {phase.year}, {phase.kind} Phase. Deadline{' '}
              {new Date(phase.deadline).toLocaleString()}.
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
                    style={{ background: map.nations.find((n) => n.id === s.nation)?.color }}
                  />
                  {nationName(map.nations, s.nation)}: {who}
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
                      Claim {nationName(map.nations, s.nation)}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {game.status === 'active' && mySeat && (
            <p>You are {nationName(map.nations, mySeat.nation)}.</p>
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
