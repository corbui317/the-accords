import type { GameRow, SeatRow } from './game-service';

// Seats the Host is asked about: a Player who has missed two Phases in a row. Only the Host of a
// Game in play is prompted, never about their own Nation; Seats already in Civil Disorder or held by a Computer never are.
export const missedLimit = 2;

export function seatsToPrompt(game: GameRow, seats: SeatRow[], userId: string): SeatRow[] {
  if (game.host_id !== userId || game.status !== 'active') return [];
  return seats.filter(
    (s) =>
      s.kind === 'player' &&
      s.user_id !== null &&
      s.user_id !== userId &&
      s.missed_count >= missedLimit,
  );
}
