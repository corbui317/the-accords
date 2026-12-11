import { useEffect, useState } from 'react';
import type { GamePreview } from './game-service';
import { catalogue } from '@accords/maps';
import { games, nationName } from './games';
import { navigate } from './router';

export function Join({ code }: { code: string }) {
  const [preview, setPreview] = useState<GamePreview | null | undefined>(undefined);
  const [error, setError] = useState('');

  useEffect(() => {
    games
      .previewInvite(code)
      .then(setPreview)
      .catch((e: Error) => setError(e.message));
  }, [code]);

  async function join() {
    setError('');
    try {
      navigate(`/games/${await games.joinGame(code)}`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (preview === undefined && !error)
    return (
      <div className="paper" aria-busy="true">
        Loading…
      </div>
    );
  if (preview === null) {
    return (
      <div className="paper">
        <h1>Invite not found</h1>
        <p>That invite link is not valid.</p>
      </div>
    );
  }
  return (
    <div className="paper">
      <h1>Join a Game</h1>
      {preview?.seat_nation ? (
        <p>
          {preview.host_name} invites you to take over{' '}
          <strong>
            {nationName(catalogue[preview.map_id]?.nations ?? [], preview.seat_nation)}
          </strong>{' '}
          in <strong>{preview.name}</strong>.
        </p>
      ) : (
        preview && (
          <p>
            {preview.host_name} invites you to <strong>{preview.name}</strong> ({preview.members} of{' '}
            {preview.player_seats} Players so far).
          </p>
        )
      )}
      {preview?.is_member ? (
        <button type="button" onClick={() => navigate(`/games/${preview.game_id}`)}>
          Open Game
        </button>
      ) : (
        <button type="button" onClick={join}>
          {preview?.seat_nation
            ? `Take over ${nationName(catalogue[preview.map_id]?.nations ?? [], preview.seat_nation)}`
            : 'Join Game'}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
