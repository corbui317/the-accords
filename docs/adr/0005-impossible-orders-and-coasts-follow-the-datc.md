# Impossible Orders hold, and coasts follow the DATC's preferred options

The rule book says an impossible Order is treated as a Hold and is silent on coasts, so the engine takes the Diplomacy Adjudicator Test Cases' preferred option wherever they offer a choice (sections 6.A and 6.B). Each impossible Order stays in the results with outcome `invalid` and a reason, and its Unit holds (and can still receive Support to hold).

- A Fleet Move to a two-coast Province that names no coast is accepted only when exactly one coast is reachable from where the Fleet stands; if both are reachable the Order is invalid. A named coast the Fleet cannot reach makes the Order invalid.
- The coast written for the ordered Unit itself is ignored: the Unit moves from the coast it is really on. An Army Order that names a coast ignores it.
- Support ignores coasts at both ends of the supported Move. The supporter must be able to move into the destination Province from the coast it really stands on.
- Two or more Orders for the same Unit are all invalid and the Unit holds, so that the result never depends on the order of the Order list.
- Orders for a Unit that is not there, of the wrong type, or belonging to another Nation are invalid.

## Consequences

- `legalOrders` is built from the same checks as `adjudicate`, so everything it lists is accepted.
