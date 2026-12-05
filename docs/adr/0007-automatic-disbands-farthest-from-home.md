# Automatic disbands: farthest from home first, Fleets before Armies, then by name

When a Nation has more Units than Supply Centers and gives too few disband Orders (or is in Civil Disorder), the game disbands Units for it. The rule book says "starting with those farthest from home" and nothing more, so the engine follows the DATC's preferred tie-breaks (section 6.J).

- Distance is the number of moves from the nearest home Supply Center of the Nation, owned or not, counted along the paths that kind of Unit can take: Armies over land Provinces only, Fleets over sea and coastal Provinces by Fleet adjacency. Convoys are ignored. A Unit that cannot reach any home Supply Center counts as infinitely far.
- At equal distance Fleets go before Armies.
- At equal distance and type, the Unit whose Province name comes first alphabetically goes first.
- Disband Orders the Nation did give are used first, in the order given; extra Orders beyond the number needed, repeated Orders for the same Unit, and Orders for Units the Nation does not have are invalid. A Nation in Civil Disorder builds nothing, and all its disbands are automatic.

## Consequences

- The automatic disbands appear in the results as implicit `disband` Orders, listed in the order they were taken.
