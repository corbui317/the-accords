# Computer Seats: a rules engine picks legal moves, a language model negotiates

A Computer Seat will use a rules engine to list legal, sensible Orders and a small, cheap language model to chat in Channels, make (and break) deals, and choose among those Orders. The server holds one API key. We chose this split so a Computer can never submit an illegal Order and model costs stay low. Building the language-model part is deferred: it comes after the core game works.

## Consequences

- Computers may bluff and break deals, like Players.
- Every model call costs money, so calls must be limited per Phase.
