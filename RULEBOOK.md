# The Accords: Rule Book

The Accords is a game of negotiation and conquest. There are no dice and no luck. Each Nation moves its forces in secret, at the same moment as everyone else, and the only way to get ahead is to persuade others to help you, and to choose wisely whom to trust.

Words in **bold** are defined in the [glossary](GLOSSARY.md).

## 1. Goal

A **Nation** wins outright (a **Solo Victory**) the moment it controls more than half of the **Supply Centers** on the **Map**. The **Nations** still in the **Game** may instead agree, unanimously, to end it in a **Draw** shared among all of them.

## 2. The board

- The **Map** is divided into **Provinces**: land, sea, and coastal (land that touches sea).
- Some **Provinces** are **Supply Centers**. Each **Nation** starts owning its home **Supply Centers**; the rest are neutral.
- A coastal **Province** may have two separate coasts. A Fleet there sits on one specific coast, and can only move along that coast.
- A **Province** can hold one **Unit** at most.

## 3. Units

- **Armies** move on land: land and coastal **Provinces**.
- **Fleets** move on water: sea and coastal **Provinces**. A Fleet may move between two coastal **Provinces** only if they share a coastline.
- Every **Unit** has the same strength. No **Unit** is stronger than another on its own.

## 4. The calendar

The **Game** runs in years. Each year has these **Phases**, in order:

1. **Spring orders**: every **Unit** receives an **Order**.
2. **Spring retreats**: **Units** pushed out of their **Province** retreat or disband.
3. **Autumn orders**.
4. **Autumn retreats**.
5. **Winter adjustments**: **Supply Center** ownership is updated, and **Nations** build or disband **Units**.

Retreat and adjustment **Phases** are skipped when nobody has anything to do in them.

## 5. Orders

In an orders **Phase**, each **Unit** gets exactly one **Order**. **Orders** are secret until the **Phase** resolves, and can be changed freely until the **Deadline**.

- **Hold**: stay put. A **Unit** with no **Order** holds.
- **Move**: go to an adjacent **Province** the **Unit** can enter.
- **Support**: lend strength to another **Unit** (yours or anyone's), either to its **Hold** or to its **Move** into a named **Province**. The supporting **Unit** must be able to move into that **Province** itself (ignoring which coast). A **Unit** that supports stays where it is.
- **Convoy**: a Fleet in a sea **Province** carries an Army across the water. A chain of Fleets can carry an Army along a path of sea **Provinces** from one coast to another. The Army is ordered to **Move** to its destination, and each Fleet on the path is ordered to **Convoy** it.

An **Order** that is impossible (for example, moving to a **Province** that is not adjacent) is treated as a **Hold**.

## 6. Resolving orders

All **Orders** are revealed and resolved at once.

**Strength.** A **Unit** has strength 1, plus 1 for each successful **Support** it receives for what it is doing.

**Moving in.** A **Move** into a **Province** succeeds only if it is stronger than every other **Unit** trying to enter that **Province**, and stronger than the **Unit** defending it, if there is one. Equal strength means nobody gets in: a standoff. Everyone involved stays where they were.

**Dislodging.** When a **Move** succeeds into an occupied **Province**, the defending **Unit** is dislodged and must retreat.

**Cutting support.** A **Support** fails (it is cut) if the supporting **Unit** is attacked from any **Province** other than the one its **Support** is aimed at. It is also cut if the supporting **Unit** is dislodged, even by a **Unit** coming from that **Province**. An attack cuts **Support** even when the attack itself fails.

**No friendly fire.** A **Nation** can never dislodge one of its own **Units**. **Support** a **Nation** gives to someone else's attack on one of its own **Units** does not count.

**No swapping.** Two **Units** cannot trade places by moving directly into each other's **Province**: the stronger one wins and the weaker one is dislodged, or if they are equal both stay put. A swap is possible only when at least one of them travels by **Convoy**.

**Circles.** Three or more **Units** moving in a closed loop (A to B, B to C, C to A) all succeed, provided no outside **Unit** interferes.

**Convoys.** A convoyed Army fails to arrive if any Fleet it needs is dislodged and no other unbroken chain of convoying Fleets remains. If a convoy's outcome would contradict itself (the convoyed Army's attack decides whether its own convoy survives), the convoyed **Move** fails as if it had held.

## 7. Retreats

A dislodged **Unit** must retreat to an adjacent **Province** that it could normally move into and that is:

- empty,
- not the **Province** its attacker came from, and
- not left empty by a standoff in this **Phase**.

If it cannot retreat, or its owner chooses not to, it is disbanded. If two **Units** retreat to the same **Province**, both are disbanded. A retreat with no **Order** by the **Deadline** is a disband.

## 8. Winter adjustments

**Ownership.** After the Autumn retreats, a **Nation** takes ownership of every **Supply Center** that one of its **Units** occupies. A **Supply Center** stays owned while it is empty, until another **Nation** occupies it at the end of an Autumn.

**Building and disbanding.** Each **Nation** then compares how many **Supply Centers** it owns with how many **Units** it has.

- Fewer **Units**: it may build the difference, one new **Unit** per home **Supply Center** that it still owns and that is empty. Builds it cannot place are lost.
- More **Units**: it must disband the difference, choosing which. If it gives no choice by the **Deadline**, the game disbands **Units** for it, starting with those farthest from home.

A **Nation** with no **Supply Centers** and no **Units** is out of the **Game**.

## 9. Talking

Players may talk at any time in **Channels**: privately with one other **Nation**, in a group, or publicly with everyone. Nothing said is binding. Promises can be kept or broken, and that goes for **Computer** **Seats** too.

## 10. Running a Game

These rules belong to The Accords' online play rather than to the board.

- **Game Settings.** The **Host** chooses the **Map**, the length of each kind of **Phase**, which **Seats** are **Computers**, and whether **Nations** are dealt at random (the default) or picked.
- **Deadlines.** A **Phase** resolves at its **Deadline**, or as soon as every **Seat** has submitted.
- **Missed Orders.** A **Seat** that misses a **Deadline** has its **Units** hold (and, in other **Phases**, the defaults above apply). After two missed **Phases** in a row, the **Host** is asked whether to hand that **Nation** to a **Computer** or a new **Player**.
- **Civil Disorder.** A **Nation** with nobody controlling it holds every **Unit** and builds nothing.
- **Host tools.** The **Host** can pause the **Game**, extend a **Deadline**, and reassign a **Nation**.
- **History.** Once a **Phase** resolves, everyone's **Orders** are shown, and every past **Phase** can be replayed on the **Map**.
