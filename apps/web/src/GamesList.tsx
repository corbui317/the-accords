import { useEffect, useState } from 'react';
import type { GameRow } from './game-service';
import { games } from './games';
import { Link } from './Link';

const statusText = { lobby: 'Waiting for Players', active: 'In play', finished: 'Finished' };

export function GamesList() {
  const [list, setList] = useState<GameRow[] | null>(null);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [error, setError] = useState('');

  // Refreshed every so often, so new messages show up as unread counts.
  useEffect(() => {
    const load = () =>
      Promise.all([games.listGames(), games.gameUnread()])
        .then(([rows, counts]) => {
          setList(rows);
          setUnread(Object.fromEntries(counts.map((c) => [c.game_id, c.unread])));
        })
        .catch((e: Error) => setError(e.message));
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 15_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="paper">
      <h1>Your Games</h1>
      <p>
        <Link to="/new">Create a Game</Link>
      </p>
      {list?.length === 0 && <p>You are not in any Games yet.</p>}
      <ul aria-label="Games">
        {list?.map((g) => (
          <li key={g.id} className="card">
            <Link to={`/games/${g.id}`}>{g.name}</Link> — {statusText[g.status]}
            {(unread[g.id] ?? 0) > 0 && (
              <span className="unread" aria-label={`${unread[g.id]} unread`}>
                {unread[g.id]}
              </span>
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
