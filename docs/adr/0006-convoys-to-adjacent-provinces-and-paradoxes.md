# Convoys: explicit "via convoy" for adjacent Provinces, and the Szykman rule for paradoxes

The rule book says a convoy paradox makes the convoyed Move fail, and is silent on Armies that could reach a neighbouring Province either by land or by Convoy. The engine follows the DATC's preferred options (section 4.4 and 6.F, 6.G).

- An Army Move to an adjacent Province is a land Move, even when a Fleet has been ordered to convoy it. It goes by Convoy only when its Order says so (`A nwy - swe via convoy`). A Move to a Province that is not adjacent always needs a Convoy.
- A Move that goes by Convoy and finds no unbroken chain of convoying Fleets fails. It does not fall back to land. Two Units can swap places only when at least one of them goes by Convoy.
- A convoyed Army that fails to arrive does not cut Support.
- A convoy paradox (the Army's Move decides whether its own Convoy is dislodged) is settled with the Szykman rule: the convoyed Move fails as if it held, the other Orders in the cycle are then resolved normally. The Fleets are not punished.
- A Unit dislodged by an Army that arrived by Convoy may retreat to the Province the Army came from, because that Province is not on the Fleets' route (see the retreat rules).

## Consequences

- The Order notation and `legalOrders` list both forms for an adjacent destination when Fleets make a route possible.
