# Arcania version 2 playtest

New Arcania games use version 2. Version 1 journals continue to use their original costs and summon locations, including on replay. The [version 1 decisions](0030-arcania.md) otherwise apply. These are playtest changes to Arcania only.

## Rules and Cards

* Iron Colossus costs 4 Mana, down from 6. Rift Gauntlet costs 4, down from 5. This lets a Hero with one occupied Mana Well afford either. Iron Colossus still enters with zero AP because half of one rounds down.
* War Foundry implements the [approved additional summon location](../specs/gameplay-decisions.md). An occupied War Foundry lets the occupant's controller summon Units to adjacent empty Hexes. The occupant may be a Hero or Unit. The location is checked when announcing the summon. Leaving ends permission for future summons. It does not extend Building placement or Spell range. Its existing allied attack bonus still applies. Selecting this particular Building and limiting summons to the controller in 2v2 are playtest decisions.
* Item wording now gives activation priority and distinguishes Unit armor from Hero shield. Priority 0 cannot beat an existing stack entry. Healing still resolves up to the target's maximum. A trial requiring prior injury was dropped after it increased unfinished Hero Duels with Balanced Starter from 36 to 68 out of 560.
* Spectating is a journal preference. The policy chooses an index from the same legal options as Solo. The client schedules each command. Reloading pauses playback. A new bot Duel uses the same save slot as other local modes.

## Measuring balance

Run the following from the repository root. Each invocation writes one JSON record per Duel to stdout and a summary to stderr. Arguments select what varies, seed count, the fixed zero-based catalog index, and rules version. Omit the version to use the current rules. Replace the final argument with 1 to reproduce the original rules.

```sh
cargo build --release -p rune-lanes-core --example arcania_balance
target/release/examples/arcania_balance heroes 10 0 2 > heroes-starter.jsonl
target/release/examples/arcania_balance heroes 10 4 2 > heroes-pressure.jsonl
target/release/examples/arcania_balance decks 10 0 2 > decks-runekeeper.jsonl
target/release/examples/arcania_balance decks 10 1 2 > decks-pyromancer.jsonl
```

Each set consists of 28 distinct pairings, 10 seeds (0 through 9) and both seat orders. Reusing the seed keeps the random stream fixed by seat. It does not give a deck the identical opening hand in opposite seats. Each entry plays 140 Duels. Winner indices are zero-based. A null winner indicates an unfinished Duel at the 600-command experiment limit. Turns count individual turns begun. Card counts measure plays announced, including those later losing their target.

## First results

Each cell gives wins / losses / unfinished. The same deterministic policy controls both seats.

| Hero | Balanced Starter | Unit Pressure |
|---|---:|---:|
| Barbarian | 127 / 2 / 11 | 130 / 10 / 0 |
| Archer | 99 / 33 / 8 | 100 / 40 / 0 |
| Battlemage | 92 / 38 / 10 | 98 / 42 / 0 |
| Pyromancer | 81 / 55 / 4 | 86 / 54 / 0 |
| Warden | 41 / 85 / 14 | 49 / 91 / 0 |
| Builder | 41 / 85 / 14 | 49 / 91 / 0 |
| Runekeeper | 30 / 105 / 5 | 29 / 111 / 0 |
| Chronomancer | 13 / 121 / 6 | 19 / 121 / 0 |

| Deck | Runekeeper | Pyromancer |
|---|---:|---:|
| Builder Worksite | 109 / 25 / 6 | 96 / 40 / 4 |
| Unit Pressure | 89 / 51 / 0 | 81 / 58 / 1 |
| Ember Burn | 75 / 65 / 0 | 76 / 63 / 1 |
| Balanced Starter | 65 / 71 / 4 | 65 / 73 / 2 |
| Tempo Lines | 62 / 78 / 0 | 65 / 75 / 0 |
| Rune Fortress | 56 / 78 / 6 | 50 / 86 / 4 |
| Barbarian Fury Line | 54 / 86 / 0 | 59 / 81 / 0 |
| Archer Volley Line | 42 / 98 / 0 | 62 / 78 / 0 |

Across the four version 2 sets, Seat 1 won 1,249 Duels and Seat 2 won 941. Another 50 reached the limit. The effect varies by loadout. With Balanced Starter, Seat 2 won 271 and Seat 1 won 253.

In the 560 Runekeeper deck Duels, Iron Colossus went from zero plays to nine and Rift Gauntlet from zero to four. No winner changed in that set. War Foundry appeared in 14 plays. This sample gives little evidence about its extra location. With Balanced Starter, 16 of 560 Hero results changed from version 1.

The bot keeps its opening hand, pursues nearby enemies and favors direct damage. It lacks long-term planning for Mana Wells, saving responses and using mobility. The next comparison should test another policy before changing Hero stats. Prioritize Barbarian against Chronomancer, then check whether Builder Worksite retains its lead against opponents that contest occupied Buildings.
