# Private games for friends, with classic rules

The first version is for a friend group playing private games joined by invite, not a public game with matchmaking, ranking or moderation. It follows the classic Diplomacy rules faithfully (simultaneous orders, Hold/Move/Support/Convoy, no dice, retreats, winter builds) on a choice of Maps (see ADR 0004). Every Seat is a person unless the host marks it as a Computer.

## Consequences

- Computer Seats are in scope from the start, so the game needs a way to generate legal, plausible Orders.
