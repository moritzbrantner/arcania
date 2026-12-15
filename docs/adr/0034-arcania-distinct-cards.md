# Arcania version 4 Card catalog

New matches use 73 Cards. Two Cards count as duplicates when they have the same Mana cost, typed Card data and summon permissions. The comparison includes targeting, priority, range and effect amounts. Names, art, flavor and rarity do not distinguish their actions. A difference in cost alone can change a turn, so those Cards stay separate.

| Retired Card | Retained Card |
| --- | --- |
| Warded Buckle | Rune Charm |
| Pathfinder | Rune Runner |
| Glass Duelist | Ridge Berserker |
| Armory Survey | Runic Insight |
| Piercing Volley | Prism Ray |
| Deadeye Mark | Eclipse Strike |

Keep the earlier published entry in each pair. Ridge Berserker is Basic and Glass Duelist was Advanced. This changes deck construction and the number of copies of that effect a custom deck can include.

## Published decks

Keep all eight decks at 60 Cards and retain the existing copy and rarity limits. Unit Pressure uses Ridge Berserker for Glass Duelist. Archer Volley Line uses Eclipse Strike for Deadeye Mark. Three groups of four copies would exceed the limits if merged directly. Use Blade Dancer for Glass Duelist in Barbarian Fury Line, Relic Bearer for Pathfinder and Ember Lance for Piercing Volley in Archer Volley Line. These substitutions keep an attacking Unit, a mobile Unit and a ranged damage Spell respectively. They are playtest choices and may change deck strength.

## Saves and verification

Keep the original ordered source data for versions 1–3. Select the catalog before interpreting custom counts, expanding a deck or shuffling. Use that same catalog for all match actions and projections. Never interpret a historical hand index using the current catalog. New matches use the current catalog even after resuming an old match.

Run `cargo test -p rune-lanes-core --lib arcania` for uniqueness, deck limits and historical replay. Run `bun run build:browser-engine` and `node scripts/arcania-decisions.mjs` to check the published browser catalog and sample play. The [v3 mechanics review](../specs/arcania-mechanics-review.md) records the pre-change baseline.
