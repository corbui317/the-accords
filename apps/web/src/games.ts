import { api } from './api';
import { gameService } from './game-service';

export const games = gameService(api);

export const pendingInviteKey = 'accords.pendingInvite';

export function inviteUrl(code: string): string {
  return `${window.location.origin}/join/${code}`;
}

export function nationName(nations: { id: string; name: string }[], id: string): string {
  return nations.find((n) => n.id === id)?.name ?? id;
}
