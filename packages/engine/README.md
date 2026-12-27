# @accords/engine

The Accords rules engine: a pure, deterministic adjudicator for the classic rules. It knows
nothing about the web, a database or people. Everything goes in and out as plain data, so the
server, the browser and Computer Seats can all run it.

The rules are in [`RULEBOOK.md`](../../RULEBOOK.md). Where the rule book is silent the engine
follows the DATC's preferred option, recorded in
[ADR 0005](../../docs/adr/0005-impossible-orders-and-coasts-follow-the-datc.md),
[0006](../../docs/adr/0006-convoys-to-adjacent-provinces-and-paradoxes.md) and
[0007](../../docs/adr/0007-automatic-disbands-farthest-from-home.md).

Everything below is exported from the single entry point, `@accords/engine`.

## The seam

```ts
import { adjudicate, initialState } from '@accords/engine';
import { europe } from '@accords/maps';

let state = initialState(europe);
const { results, nextState } = adjudicate(europe, state, orders);
```

### `initialState(map): GameState`

Spring of the Map's `firstYear` with each Nation's starting Units and home Supply Centers.

### `formatDate(season, year): string`

The date a Player reads: "Spring 1901", or "Spring, Year 1" for a year below 1000.

### `adjudicate(map, state, orders): { results, nextState }`

Resolves the current Phase, whichever kind it is (`state.phase`):

| Phase         | Orders accepted             | Next state                                   |
| ------------- | --------------------------- | -------------------------------------------- |
| `orders`      | hold, move, support, convoy | a retreat Phase if any Unit was dislodged    |
| `retreats`    | retreat, disband            | the next orders Phase, or Winter (see below) |
| `adjustments` | build, disband              | Spring of the next year                      |

After Autumn the engine updates Supply Center ownership, removes Nations with no Supply Centers
and no Units, declares a Solo Victory (`finished: true`, `winner`) when a Nation holds more than
half of the Map's Supply Centers, and otherwise goes to Winter only if some Nation has a build
or a disband to make. Retreat and adjustment Phases are skipped when nobody has anything to do.

`results` has:

- `orders`: one entry per Order, `{ order, outcome, reason?, implicit? }`. `outcome` is one of
  `succeeded`, `bounced`, `cut`, `dislodged`, `invalid`, `failed` or `disbanded`. A Unit with no
  Order gets an entry for an implicit Hold (`implicit: true`); automatic disbands are implicit
  `disband` entries. Every outcome other than a plain success has a human-readable `reason`.
- `dislodged`: each dislodged Unit with the Province its attacker came from, `byConvoy` when the
  attacker travelled by Convoy, and the legal `retreats` (`{ province, coast? }`).
- `standoffs`: Provinces left empty by a standoff.

Orders are never rejected with an exception: an impossible Order is an `invalid` result and its
Unit holds. `adjudicate` throws only if the Game is already finished. The result does not
depend on the order of the Order list, and the inputs are never changed.

### `legalOrders(map, state, unit): Order[]`

Every legal Order for a Unit in the current Phase: Holds, Moves (one per reachable coast, and
convoyed Moves when Fleets at sea make a route possible), Supports and Convoys in an orders
Phase; retreats and a disband in a retreat Phase; a disband in Winter when the Nation must
disband. For a dislodged Unit, pass the Unit from `state.dislodged`. Everything listed is
accepted by `adjudicate`.

### `legalBuilds(map, state, nation): Order[]`

Every build a Nation could make in a Winter Phase (none when it has no spare Supply Center, no
empty owned home, or is in Civil Disorder).

### `pendingNations(map, state): NationId[]`

The Nations that have something to submit in the current Phase, so that a server can end the
Phase early once all of them have. Nations in Civil Disorder, eliminated Nations and a finished
Game give none.

### `validateMap(mapData): MapProblem[]`

Checks a Map file and returns every problem found (empty when the Map is sound). Each problem has
a `code` and a `message` that names the Provinces involved.

### `parseOrder(text, nation): Order` and `formatOrder(order): string`

The short Order notation. `parseOrder` throws `OrderParseError` on text it cannot read, and
`parseOrder(formatOrder(order), order.nation)` gives back an equal Order.

```
A par H                  Hold                     F stp/sc H
A par - bur              Move                     F spa/nc - mao      A lon - nwy via convoy
A mar S A par - bur      Support a Move           A mar S A par H     Support a Hold
F nth C A lon - nwy      Convoy
A par R bur              Retreat                  A par D             Disband
build A par              Build                    build F stp/sc
```

## Data

- `MapData`: a Map is one JSON-friendly object: first year, Nations, Provinces (kind, Supply Center flag,
  home, coasts), Army adjacency, Fleet adjacency (per coast: `"spa/nc"`), starting Units and an
  optional art reference.
- `GameState`: year, season, phase, Units, Supply Center owners, dislodged Units, standoffs,
  eliminated Nations, Nations in Civil Disorder, and `finished` / `winner`. It round-trips
  through `JSON.stringify` unchanged.
- `Order`, `OrderResult`, `Results`, `Adjudication`: see `src/types.ts`.

## Testing helpers

`@accords/engine/testing` exports `stateFrom(map, "england: F lon, A lvp", options)` to build a
state from text and `orders(state, "A lon - bel", "france: build A par")` to parse Orders (the
Nation comes from the Unit standing on the Province unless given before a colon).

## Tests

The DATC cases are restated in `packages/maps/test/rules/datc/` in our own words and Province ids, each test named
with its DATC number. Run everything from the repository root with `npm test`.
