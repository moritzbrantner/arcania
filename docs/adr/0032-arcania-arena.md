# Arcania version 3 playtest

New matches use version 3. Versions 1 and 2 retain their arena, Hero stats and Mana rewards. Version 3 inherits the [version 2 Card changes](0031-arcania-playtest.md). The choices below are playtest settings.

## Arena

Keep the original starts and extend the board one ring beyond them. Both sides can now deploy behind their Hero or approach around the flanks without lengthening the shortest route to contact.

| Mode | Radius | Hexes | Neutral Mana Wells in axial coordinates |
|---|---:|---:|---|
| Duel | 4 | 61 | (0, 0), (−2, 0), (2, 0) |
| 2v2 | 5 | 91 | (0, 0), (0, 2), (−2, 2), (0, −2), (2, −2) |

In Duel each Hero starts three steps from the center and one flank Well, five from the other. In 2v2 each Hero starts two steps from its nearest Well. All seats in each mode have the same set of distances. The fountains are the existing [neutral Mana Wells](0016-neutral-buildings-and-mana-well-migration.md). Each adds one Mana to its occupant's controller at the start of that controller's turn. Bonuses stack. The blue plus in the roster shows the current occupation bonus if held. Leaving changes the forecast without removing Mana already received.

## Heroes

| Hero | HP | Attack | AP | Unit kill reward |
|---|---:|---:|---:|---|
| Barbarian | 22 → 18 | 3 → 2 | 2 | +1 Mana on a kill from the Hero's own attack. Counterdamage no longer earns Mana. |
| Chronomancer | 16 → 17 | 1 → 2 | 4 | None |

Barbarian retains a reward for initiating combat. Since each piece can attack only once per turn, successive defensive kills cannot fund a chain of responses. Chronomancer keeps its mobility and has more damage on both attacks and counters.

## Bot experiments

The [paired Duel method](0031-arcania-playtest.md) uses the same policy for both seats. Balanced Starter and Unit Pressure each run all 28 pairings in both seat orders. A set of ten seeds across both decks covers 1,120 Duels and 280 appearances for each Hero. Wins below count all appearances. Unfinished games at the 600-command limit count separately.

| Seeds 0–9 | Barbarian wins | Chronomancer wins | Unfinished Duels |
|---|---:|---:|---:|
| Version 2 | 257 | 32 | 36 |
| New board, previous Hero rules | 256 | 32 | 40 |
| New board and stats, counter rewards retained | 168 | 137 | 43 |
| Version 3 | 168 | 137 | 43 |

The change in wins came primarily from stats. Removing counter rewards limits how much Mana can be earned defensively but had no net effect on Barbarian wins in this comparison. With the new stats, placing the flank Wells at (−2, 1) and (2, −1) instead produced 57 unfinished games. Moving the starts all the way to the new edge with the old stats and those diagonal Wells produced 70.

We then checked the selected changes on seeds 10–19, which were excluded from tuning. All 2,240 Duels finished. Barbarian won 272 of 280 appearances in version 2 and 189 in version 3. Chronomancer won 24 and 152 respectively. In direct meetings Barbarian went from 40 wins out of 40 to 28 out of 40. Battlemage and Archer won 226 and 218 games in version 3. The current bot pursues nearby enemies and does not plan around holding Wells. These results measure bot play and do not establish human win rates or 2v2 balance.

Reproduce the check from the repository root. The optional last argument is the first seed, defaulting to zero.

```sh
cargo build --release -p rune-lanes-core --example arcania_balance
for version in 2 3; do
  for deck in 0 4; do
    target/release/examples/arcania_balance heroes 10 "$deck" "$version" 10 > "check-v$version-$deck.jsonl"
  done
done
```
