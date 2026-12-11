import { useEffect, useState } from 'react';
import type { GameRow } from './game-service';
import { games } from './games';
import { Link } from './Link';

const statusText = { lobby: 'Waiting for Players', active: 'In play', finished: 'Finished' };

export function GamesList() {
  const [list, setList] = useState<GameRow[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    games
      .listGames()
      .then(setList)
      .catch((e: Error) => setError(e.message));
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
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
