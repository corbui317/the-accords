# The Accords

A web strategy game for phone and desktop, for a group of friends, played with the classic Diplomacy rules on a choice of Maps.

## Players and seats

**Game**:
One match on a **Map**, from the first **Phase** until a **Solo Victory** or a **Draw**.
_Avoid_: Match, room, lobby

**Nation**:
One of the powers a **Map** defines, controlled by exactly one **Seat** in a **Game**.
_Avoid_: Power, country, faction, empire

**Seat**:
The controller of a **Nation** in a **Game**: either a **Player** or a **Computer**.
_Avoid_: Slot

**Game Settings**:
The choices the **Host** makes for one **Game**: its **Map**, **Deadlines**, **Computer** **Seats**, and whether **Nations** are assigned at random (the default) or picked by **Players**.
_Avoid_: Options, config, lobby rules

**Player**:
A person controlling a **Nation**. Every **Seat** is a **Player** unless it is explicitly marked as a **Computer**.
_Avoid_: User, human

**Computer**:
A **Seat** played by the game rather than a person: it chooses **Orders** and also negotiates in **Channels**.
_Avoid_: AI, bot, CPU

**Civil Disorder**:
The state of a **Nation** whose **Seat** has no controller: its **Units** hold and it builds nothing.
_Avoid_: Abandoned, idle

**Host**:
The **Player** who creates a **Game**, invites the others, marks **Computer** **Seats** and sets the **Deadlines**.
_Avoid_: Admin, owner, creator

**Operator**:
The person who runs an Accords server for their friends and can reset any **Player**'s password. There is one at a time. Often a **Player** too, but a separate role from the **Host** of any **Game**.
_Avoid_: Admin, hoster, server owner

**Sign-up invite code**:
A single-use code the **Operator** makes so one friend can create an account when the server is invite-only. It expires after 7 days. Not the link a **Host** sends to bring someone into a **Game**.
_Avoid_: Join code

## Board

**Map**:
One of several worlds a **Game** can be played on, defining its own **Nations**, **Provinces** and **Supply Centers**.
_Avoid_: Board

**Supply Center**:
A **Province** that lets the **Nation** owning it support one **Unit**.
_Avoid_: City, center, SC

**Province**:
A named region of the **Map** that can hold at most one **Unit**.
_Avoid_: Territory, space, tile

**Unit**:
An Army or Fleet belonging to a **Nation**, occupying one **Province**.
_Avoid_: Piece, troop

## Play

**Order**:
A **Seat**'s secret instruction for one **Unit** in a **Phase**: Hold, Move, Support or Convoy (or a retreat or build in those **Phases**).
_Avoid_: Command, move

**Missed Orders**:
A **Seat** that submits no **Orders** by a **Deadline**: its **Units** hold. After two **Phases** of **Missed Orders** in a row, the **Host** is prompted to hand the **Nation** to a **Computer** or a new **Player**.
_Avoid_: NMR, timeout

**Phase**:
One step of a **Game** in which all **Seats** submit **Orders** at once, which are then resolved together.
_Avoid_: Round, step

**Deadline**:
The time by which **Orders** for a **Phase** are due. Each kind of **Phase** has its own length, set by the **Host**; a **Phase** ends early once every **Seat** has submitted.
_Avoid_: Timer, turn limit

**Solo Victory**:
The end of a **Game** when one **Nation** holds more than half of the **Map**'s **Supply Centers**.
_Avoid_: Win, conquest

**Draw**:
The end of a **Game** by unanimous vote of the **Nations** still in it, shared among them.
_Avoid_: Tie, stalemate

## Negotiation

**Channel**:
A private conversation among a fixed set of **Nations**: two, a group, or all of them (the public **Channel**).
_Avoid_: Chat room, thread, press
