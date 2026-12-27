// A refusal the Player is told about (a 400): see main.ts.
export class AccountError extends Error {}
// A wrong password: counts towards the sign-in throttle (see throttle.ts).
export class GuessError extends AccountError {}
// A missing or wrong invite code. A wrong one (`guess`) counts against the address; a missing one
// is only a Player who has not been given a code yet.
export class InviteError extends AccountError {
  guess: boolean;
  constructor(message: string, guess = false) {
    super(message);
    this.guess = guess;
  }
}
// A missing or wrong setup code (the first account on a server). Counts like an invite code.
export class SetupError extends InviteError {}
