# Arcania v3 mechanics review

**Keep the movement and combat rules for the next playtest.** The most promising source of depth is deciding where to end a turn. A Hero can step closer to summon farther forward, hold a Mana Well for next turn, or reserve the last AP for an attack. Each option changes what the opponent can do. The largest learning risk comes earlier, when players are asked to judge a hand before seeing how movement affects Card targets.

## What a new player encounters

The default Solo match is ready to start. Changing a loadout exposes eight Heroes and eight decks per Seat. The opening hand then allows 64 selections of zero to three of seven Cards, counting hand positions separately. A beginner has little basis for deciding which to replace.

Keeping all seven was viable in all 800 sampled openings. With Balanced Starter, a mean of 5.6 hand positions were playable, giving 26.7 legal Card and target combinations before moving. These counts include equivalent placements and duplicate Cards. They measure how much a player can inspect, not the number of good strategies. Setup now states the goal and separates AP from Mana. The opening prompt recommends keeping the hand on a first game.

The first irreversible mistake to watch for is moving into melee with the last AP. The Hero reaches the enemy but cannot attack. Starting attacks also closes Movement and can skip straight to Card Play. If players regularly miss this, preview the AP remaining on the destination and explain why attacks were skipped. Keep the ability to spend the last AP on purpose.

## Decisions worth preserving

- **Position and timing.** Hold a flank Well for an extra Mana at the next refresh or leave it to threaten a Hero. A Unit can hold the Well instead, at the cost of committing a piece. Compare this with occupying War Foundry to open a new summon location.
- **Combat sequencing.** A lethal hit can still draw counterdamage. Unit armor refreshes on the owner's turn, so two attackers focusing on one Unit can achieve more than spreading damage. Ask players to predict both survivors and the attacker's final Hex before they commit.
- **Mana in reserve.** Spending the last Mana now can leave no answer to the opponent. A faster response resolves first and can invalidate the original target. Only 932 of 13,197 priority decisions in the bot sample offered an alternative to passing. Forced passes already happen automatically. Explain speed and resolution order when a legal response first appears. Avoid front-loading the full stack rules.

## Where variety may be misleading

Warden and Builder have the same Hero rules when paired with the same deck. Six pairs of Cards share cost and effect data, including Rune Runner and Pathfinder. Different names can still affect deck construction through copy limits and rarity. Rune Charm mentions dropping on defeat while Warded Buckle omits it, even though both follow the same Item rule. First standardize wording. Then test whether each duplicate serves a deck-building purpose before merging or differentiating it. Preserve old journal IDs.

## Evidence and limits

Run `bun run build:browser-engine` and `node scripts/arcania-decisions.mjs` with Node 22 or newer. The script uses the shipping WebAssembly engine for seeds 0–99. It gives Runekeeper each published deck against Pyromancer with Ember Burn, with both keeping all Cards. For response counts it replays the default Balanced Starter versus Ember Burn bot Duel through the player projection. Of 100 Duels, 98 finished within 600 commands. Counts include partial games and each priority holder separately.

The bot always keeps its hand and favors closing distance and damage. It cannot establish whether humans understand the rules or whether defending Wells is competitive. The [paired Hero study](../adr/0032-arcania-arena.md) covers a different set of matchups. Neither experiment measures 2v2 learning.

## Next playtest

1. Give five first-time players default Solo without coaching. Ask them to explain the goal, summon a Unit and finish a turn. Record time to first intentional play, requests for help and unintended phase transitions.
2. At first contact ask what happens if they spend their last AP, attack a weaker Unit, or leave a Well. At the first optional response ask which effect resolves first. Record predictions before showing results. Separate missed interface cues from misunderstood rules.
3. Replay one position with experienced players, once contesting a Well and once pressing the Hero. Swap sides and ask what change in the opposing hand would reverse their choice. Look for credible reasons to change plans. If one line wins regardless of the reply, investigate that position before adding more mechanics.

Prioritize repeated misunderstandings across players. If players can predict outcomes but consistently choose the same line, investigate incentives and balance next.
