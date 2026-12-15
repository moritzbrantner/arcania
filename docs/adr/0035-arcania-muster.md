# Arcania version 5 · Muster

Version 5 appends [127 Cards](../../rune-lanes-core/src/arcania/muster-cards.jsonl) to the [version 4 catalog](0034-arcania-distinct-cards.md). The expansion contains 40 Units, 55 Spells, 20 Items and 12 Buildings. The [four new recipes](../../rune-lanes-core/src/arcania/muster-decks.jsonl) follow the same 60-Card construction rules. Versions 1–4 retain their original catalog, recipes and shuffle order.

## Playing a large Unit

A player who holds the central Well can spend four Mana next turn. **Siege Beetle** costs all four. It needs a summon Hex with at least two open neighbors. Its hourglass shows one turn. Protect that Hex until the start of your next turn to receive a Unit with 4 attack, 5 Unit armor and 1 of its 2 AP. An opponent can spend a move to block the site, or use a push to strand your own piece on it.

These are initial playtest values. Larger Units require more income and expose the player to more disruption.

| Muster Unit cost | Own turn starts before arrival | Open neighboring Hexes | Example |
| --- | --- | --- | --- |
| 4 Mana | 1 | 2–3 | Siege Beetle |
| 5 Mana | 1 | 3–4 | Tempest Roc |
| 6 Mana | 2 | 4–5 | Skybreaker |

- Pay Mana immediately. Normal summon origins, phase restrictions and priority apply. Check space when playing the Card and again when it resolves. Count distinct on-board Hexes without a piece, blocked terrain or another site. Buildings and dropped Items leave a Hex available. A response that removes the required space can cause the order to fail.
- On resolution mark the destination. A site cannot hold a second site. Pieces may still enter, leave and fight there. Only the center needs to be unoccupied at completion. The surrounding Hexes are available for defense immediately after resolution.
- At each start of the owner's turn, refresh Mana, draw and refresh existing pieces, then advance that owner's sites in order of creation. At zero, any occupying piece blocks the summon and the Card goes to discard. Knockout also cancels outstanding sites. There is no Mana refund. A successful Unit enters with half AP rounded down. It cannot provide Well income until a later turn.
- **Arrival** triggers once on entry, including after Muster. Scorch damages adjacent enemies, Bind roots them, Mend restores adjacent allies, Guard gives them consumable shield, and Supply draws a Card. Entry and its printed effect resolve together. Moving or exchanging positions does not repeat an Arrival.

## Other tactical choices

**Gust** pushes and **Undertow** pulls one Hex on a straight line. The landing must be in bounds and unoccupied. **Mirror Step** exchanges your Hero with one of your Units. These are forced moves, so Rooted permits them. Pieces collect eligible Items when they land. Check each pending attack's reach and each pending effect's target again at resolution. An attacker pushed out of reach spends its AP and misses.

**Pincer** rewards having two enemies of the target adjacent to it. **Lonely Road** rewards separating the target from its allies. Other conditional damage checks for missing HP or Unit armor, Rooted or a Building under the target. Evaluate conditions at resolution. Siphon restores the caster only for actual HP or Unit armor lost, excluding shield and excess damage. A pulse centers on the caster. Healing pulses include the caster.

## Playtest evidence

In early runs the control decks lacked durable Units. We adjusted their recipes and gave Rime Lynx and Frostjaw one additional Unit armor. Bots now consider Wells, open sites, immediate Arrival effects and opportunities to combine Rooted with conditional damage. They still rank individual legal actions without planning several turns ahead.

After tuning, each pair of published decks played both Seat orders for seeds 20–39 with Runekeeper on both sides. Of 2,640 Duels, Seat 1 won 1,362 and Seat 2 won 1,243. Another 35 reached the 600-command limit. Each deck made 440 appearances.

| New deck | Wins | Losses | Unfinished |
| --- | ---: | ---: | ---: |
| Titan March | 232 | 204 | 4 |
| Cold Snap | 185 | 255 | 0 |
| Undertow | 213 | 226 | 1 |
| Pack Tactics | 218 | 218 | 4 |

Cold Snap, the first Seat advantage and the gap between Builder Worksite and Archer Volley Line deserve more testing. The published recipes exercised 39 of the new Cards. A separate coverage run distributed the entire catalog across twelve mixed decks. It recorded plays of all 200 Cards over 1,584 Duels, including 173 unfinished games. A recorded play means the Card was submitted, even if a response later stopped it. This checks reachability. It cannot establish human balance, individual Card win rates or 2v2 balance.

Reproduce from the repository root with the following commands.

```sh
cargo test -p rune-lanes-core --lib arcania
cargo build --release -p rune-lanes-core --example arcania_balance
target/release/examples/arcania_balance decks 20 0 5 20 > target/muster-decks.jsonl
target/release/examples/arcania_balance coverage 12 0 5 40 > target/muster-coverage.jsonl
```
