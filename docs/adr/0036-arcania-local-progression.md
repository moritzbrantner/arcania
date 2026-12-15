# Arcania version 6 · Local progression

## Decision

Give the player a reason to try multiple Heroes and to practice a particular Hero. Progress opens choices for the first three turns. Every Hero, deck and Card is available immediately. Levels grant no passive increases to HP, attack, Mana or AP.

The first release uses one local profile per browser storage area. It has no login or link to a hosted Account. In Solo, both loadouts use the local profile's available Runes for the selected Hero. Duel, 2v2 and spectator play allow every Rune for every seat and award no XP. A shared device cannot reliably attribute those games to a single player.

## Earning choices

A completed Solo match awards 100 profile XP and 100 mastery XP for the player's Hero. Winning adds 50 profile XP. Meeting the Hero goal adds 50 mastery XP once that match, even on a loss. Each track starts at level 1. Advancing from level N costs 100 × N XP, carrying over the remainder. These rates are initial tuning choices.

The Hero goals reward a specific action in one match. Only successfully resolved actions count. Muster counts on entry, an attack must be initiated by the Hero, and a response must resolve while an older action remains pending.

| Hero | Goal |
| --- | --- |
| Runekeeper | Collect 3 bonus Mana from Wells |
| Pyromancer | Resolve 3 Spells |
| Chronomancer | Resolve 2 responses |
| Warden | Summon 4 Units |
| Battlemage | Land a Hero attack and resolve a Spell |
| Barbarian | Defeat a Unit with the Hero's attack |
| Archer | Land 2 Hero attacks from 2 Hexes away |
| Builder | Place 2 Buildings |

Choose Steady (no shift) or one Rune per seat at setup. A turn index counts that player's own refreshes. The Mana shift adds to the normal refresh including Well income. The AP shift applies only to the Hero. Unit AP, base stats and all later refreshes are unchanged.

| Choice | Available from | Shift |
| --- | --- | --- |
| Steady | Start | None |
| Reserve | Start | 1 Mana from turn 1 to 2 |
| Surge | Mastery 2 on this Hero | 1 Mana from turn 2 to 1 |
| Stride | Profile level 2 | 1 Hero AP from turn 2 to 1 |
| Ambush | Profile level 3 | 1 Hero AP from turn 1 to 2 |
| Undercurrent | Profile level 4 | 1 Mana from turn 2 to 3 |
| Breakthrough | First goal on this Hero | 1 Hero AP from turn 3 to 2 |

## Persistence and replay

The core validates the frozen choice against the ruleset and reconstructs match facts from accepted commands. The client owns unlock eligibility, profile storage and XP. Versions 1–5 resume under their original rules without rewards. Each new Solo journal includes a random 128-bit identifier. On completion or reload the client merges a single result by identifier. Replacing an unfinished match earns nothing.

The versioned profile stores the display name and results (identifier, Hero, win and goal flags). It contains no hands or active match. Backups merge missing results and use the incoming name. A malformed stored profile blocks updates without overwriting the original. Storage-denied frames use memory until closed or reloaded. These records are editable by the owner. Future hosted progression will need its own trusted match completion records.

## Balance check

Run `cargo run --release -p rune-lanes-core --example arcania_balance -- runes 24 0 6 50` and repeat with Hero indices 2 and 5 in place of 0. Each pair of choices plays both seat orders with deck 0 over seeds 50–73. Of 3,024 Duels, 179 reached the 600-command limit. Reserve won 167 and lost 109 of the finished Chronomancer Duels it entered. Undercurrent won 144 and lost 102 with the Runekeeper, with another 42 unfinished.

Equal resource totals leave room for timing advantages, especially if a match ends before repayment. Test those combinations with more decks and human players before treating the choices as balanced.
