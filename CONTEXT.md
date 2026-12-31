# Rune Lanes

Rune Lanes is a card/board game hybrid about heroes summoning units and casting spells on a shared hex arena.

Owner-approved gameplay direction, including decisions still awaiting
implementation, is tracked in [Gameplay decisions](docs/specs/gameplay-decisions.md).
The glossary and existing ADRs describe shipped rules unless explicitly noted.

## Language

**Hero**:
The player's avatar on the board. A hero is both the source of card play and the defeat condition.
_Avoid_: wizard, commander, base

**Unit**:
A card-created board piece with attack, armor, and unit action points.
_Avoid_: creature, minion, troop

**Unit armor**:
A Unit's renewable durability. Damage lowers current Unit armor; at the beginning of its owner's turn, surviving damaged Units refresh to their max armor.
_Avoid_: health, hero armor, shield

**Muster** (Arcania):
A delayed summon that requires open neighboring Hexes. The site counts down at the start of its owner's turns. Any piece occupying the site at zero blocks arrival.

**Arrival** (Arcania):
A printed effect that happens once when a Unit enters the board.

**Spell**:
A card that creates an immediate effect from the caster hero instead of creating a unit.
_Avoid_: tactic

**Effect sequence**:
A Spell effect made of up to eight primitive effect steps that resolve strictly in listed order; each step sees the results of the steps before it, and a step whose target is gone is skipped. Draw steps always draw for the caster. Sequences cannot contain sequences.
_Avoid_: combo, effect chain, effect script

**Step selector**:
Which piece an Effect sequence step acts on: the Spell's chosen target (the default) or the caster's Hero. Only steps on the chosen target decide which pieces the Spell may target; a sequence of only caster steps targets the caster's Hero like Draw.
_Avoid_: step target, scope

**Step condition**:
An optional check on the Spell's chosen target that rune-lanes-core makes as the step is about to resolve: the target is a Hero, is a Unit, is damaged, or was destroyed. A failed check skips the step. A step on the chosen target whose condition rules out a target's class does not stop the Spell from targeting that class. Conditions that can never hold when the step is reached fail validation.
_Avoid_: trigger, filter, if-clause

**Status**:
A bounded typed condition a Spell puts on an enemy Unit or Hero for a card-defined number of the affected player's turns (at most five). A piece has at most one Status of each kind; reapplying keeps the longer remaining duration rather than adding them. Durations are counted at the end of each of the affected player's Movement Phases; a Status applied during that player's current Movement Phase counts it as the first. The card names which piece classes it can affect.
_Avoid_: buff, debuff, condition, effect

**Rooted**:
A Status that prevents voluntary movement only. A Rooted piece keeps its action points, may still attack and take every other otherwise-legal action, and a move it had queued before a responding Root stops when it resolves. Forced movement and teleportation would not be affected (Rune Lanes has neither yet).
_Avoid_: stunned, frozen, snared, immobilized

**Item card**:
A Card that equips a Carried Item to an eligible allied Carrier.
_Avoid_: equipment spell

**Carried Item**:
An Item attached to a Unit or Hero, contributing passive effects and optional activations.
_Avoid_: inventory card

**Carrier**:
A Unit or Hero that can carry Items.
_Avoid_: holder, bearer

**Item activation**:
Spending Carrier action points to use a carried Item's active effect.
_Avoid_: item trigger, equipment action

**Stat marker**:
A visible persistent counter on a Carrier that modifies combat stats.
_Avoid_: hidden buff, invisible stat mutation

**Card interaction**:
Playing a Card by spending Mana and resolving its card-created effect through the match rules, including target legality, stack entry, and Unit, Spell, or Item effect logic.
_Avoid_: card handler, play-card plumbing

**Proactive Card play**:
The active side initiating an otherwise-legal Card with an empty action stack during Movement Phase or the final Card Play step. It spends Mana only, even when the Hero has zero action points, and is unavailable during Attack Phase.
_Avoid_: main-phase Card, Hero action

**Action stack**:
The ordered pending actions and responses that resolve from the top. While it is nonempty, ordinary movement, attacks, proactive Card play, phase changes, and End Turn are blocked; eligible responses and priority passing continue. When it empties, play resumes in the phase where it began, subject to normal phase completion.
_Avoid_: action queue, reaction phase

**Priority**:
The right of a designated side to add an eligible higher-priority response or pass while the action stack is pending. Spell responses spend Mana only and may be available during Movement Phase, Attack Phase, or Card Play.
_Avoid_: initiative, active turn

**Mana**:
The resource spent to play cards. A side refreshes Mana from its Hero and occupied Mana sources at the beginning of that side's turn, while unspent Mana remains available for reactions until that side's next turn begins.
_Avoid_: energy

**Movement Phase**:
The first step of an active side's turn, when that side may move Heroes and Units and play otherwise-legal Cards by spending Mana. Card responses resolve through the existing stack, then Movement resumes. Advancing commits the side to Attack Phase.
_Avoid_: planning phase

**Attack Phase**:
The turn step after Movement Phase, when the active side may attack with Heroes and Units until choosing to finish attacks or no legal attacks remain. Proactive Card play is unavailable; eligible stack responses remain available. The side cannot return to Movement Phase.
_Avoid_: combat phase

**Card Play step**:
The post-attack turn step when the active side may play otherwise-legal Cards using remaining Mana, then end the turn with an empty action stack. The side cannot return to Movement Phase or Attack Phase.
_Avoid_: main phase, planning phase

**Mana source**:
A board hex marker that grants Mana to the side occupying it at the beginning of that side's turn.
_Avoid_: mana tile, controlled hex

**Building**:
A neutral, permanent board feature on a hex. A Building may grant an effect to the occupying side, project an aura, or be activated by its occupying Hero or Unit.
_Avoid_: structure, owned building

**Building visual identity**:
The player-facing presentation that makes a Building recognizable across 2D and 3D Board visual modes, including icon, silhouette, colors, tile base, and fallback treatment. Building visual identity is presentation-only and never changes match rules, replay data, card legality, or shared-match protocol semantics.
_Avoid_: building rules, building state, cosmetic data

**Building card**:
A Card that creates a Building on an adjacent empty hex.
_Avoid_: building spell, structure card

**Building activation**:
Spending 1 action point from a Hero or Unit occupying a Building to use that Building's activated effect.
_Avoid_: building trigger, tower action

**Building aura**:
A stat bonus a Building gives to allied pieces within its range while a piece of that Team occupies it. The bonus is part of the piece's attack, Unit armor and action points for as long as it applies, so the board shows what the rules use. It is taken back when the piece leaves the range or the Building is no longer occupied; a Unit that loses its last Unit armor this way is destroyed. An aura gives a Hero no armor.
_Avoid_: passive buff, zone effect

**Hero shield**:
A persistent damage buffer on a Hero, created by shield-granting buffs and consumed before Hero HP.
_Avoid_: hero armor, temporary health

**Hero action points**:
The Hero's per-turn action budget for Hero movement, Hero attacks, and Hero-based activations.
_Avoid_: hero movement counter

**Unit action points**:
A unit's per-turn action budget for moving and attacking.
_Avoid_: movement counter

**Melee advance**:
The movement of a surviving adjacent attacker into a destroyed Unit's hex after combat resolution.
_Avoid_: charge, push forward

**Hex**:
One tile on the arena, addressed by its position on the hex grid.
_Avoid_: cell, square

**Adjacent**:
The relationship between two neighboring hexes that share an edge.
_Avoid_: bordering tile

**Attack range**:
The maximum hex distance at which a Hero or Unit can attack an enemy piece. Range 1 means adjacent combat.
_Avoid_: reach, weapon range

**Hero passive**:
A built-in Hero identity rule active in a match without spending cards, runes, or skill points.
_Avoid_: base skill, innate perk

**Radius-3 arena**:
The 37-hex board used by the first hex version of Rune Lanes.
_Avoid_: lane board

**Starter deck**:
The system-provided legal deck recipe copied to new accounts and used by anonymous or default play.
_Avoid_: beginner deck

**Deck recipe**:
A saved list of card-template counts used to create a shuffled match deck.
_Avoid_: deck, pile

**Configured deck recipe**:
An account-owned deck recipe with a saved Hero and rune loadout for use as a match loadout.
_Avoid_: deck settings, deck profile

**Deck library**:
The set of named deck recipes owned by an account.
_Avoid_: collection

**Legal deck recipe**:
A deck recipe that satisfies Rune Lanes deck-building rules and can be used to start a match.
_Avoid_: valid deck

**Draft deck recipe**:
A saved deck recipe that does not currently satisfy deck-building rules.
_Avoid_: invalid deck

**System deck recipe**:
A predefined legal recipe shipped by Rune Lanes, used for starter/default play and AI opponent choices.
_Avoid_: AI-only deck

**Match loadout**:
The pre-match choice for one side, combining a Hero, a deck recipe or system deck recipe, and a rune loadout.
_Avoid_: build, preset

**Player dashboard**:
The root account-oriented surface that summarizes player status and routes into play, Heroes, account progression, deck, profile, and match-history workflows.
_Avoid_: match picker, landing page

**Solo match**:
A match where one human controls Player and an AI policy controls Opponent, hosted by the backend or the browser.
_Avoid_: offline match

**Solo AI policy**:
The core-owned decision policy that chooses the Opponent's next intent during a Solo match; its host schedules advancement.
_Avoid_: bot logic, enemy AI, opponent automation

**Self-play match**:
An in-memory simulation where both sides are controlled by AI policies for balance evaluation.
_Avoid_: persisted AI match, spectator match

**AI policy**:
A named ordered list of engine-owned heuristic rules that chooses legal match actions.
_Avoid_: model, bot script

**AI policy variant**:
A candidate AI policy evaluated against the default policy.
_Avoid_: experiment bot, AI build

**Rule preset**:
A typed experiment configuration that changes match setup, numeric rules, or Card definitions using existing Card effect semantics. Browser Rule presets may include custom cards and are frozen when a Solo match starts.
_Avoid_: rules patch, effect script

**Simulation suite**:
A deterministic set of loadouts, seeds, seat directions, rule presets, and policies to evaluate.
_Avoid_: batch run, benchmark

**Promotion gate**:
The required metrics a candidate AI policy must pass before becoming the default Solo AI policy.
_Avoid_: leaderboard, score cutoff

**Simulation report**:
The CLI output containing aggregate metrics, Promotion gate results, promoted policy status, and sampled replay files.
_Avoid_: replay archive, match history

**Shared match**:
A human-vs-human match reached through private Seat links. A Shared match may be a Duel with one Seat per Team or a 2v2 match with two Seats per Team.
_Avoid_: online match, lobby match

**Account**:
A sign-in identity used for profile settings and owned match history.
_Avoid_: seat

**Account preferences**:
Account-synced controls and presentation preferences such as theme, motion, animation speed, board scale, and hotkey bindings. Account preferences affect the signed-in player's client experience only; they do not change Profile identity, Hero progression, match rules, replay data, or private Seat link semantics.
_Avoid_: profile settings, hero settings, match settings

**Profile**:
The player-facing account identity, including display name, public handle, and generated avatar.
_Avoid_: public player page

**Account experience**:
Total progression earned by a signed-in account from completed matches.
_Avoid_: player score, account points

**Account level**:
A derived profile level from account experience, used for broad account progression such as generic rune unlocks.
_Avoid_: rank

**Hero mastery**:
Hero-specific experience earned by completing matches with that hero.
_Avoid_: class level, hero rank

**Skill point**:
A hero-specific point earned from hero mastery levels and spent in that hero's skill tree.
_Avoid_: talent point

**Skill tree**:
A per-hero set of unlockable passive skills.
_Avoid_: talent tree

**Skill**:
A hero-specific passive upgrade unlocked with skill points.
_Avoid_: talent, perk

**Local profile** (Arcania):
The browser record of a player’s Solo results, display name and progress across Heroes.

**Mastery** (Arcania):
Progress for a single Hero. Completing the Hero goal in a Solo match earns bonus mastery XP.

**Rune** (Arcania):
An optional pre-match choice that shifts one Mana or Hero AP between two personal turns. Steady leaves both unchanged.

**Rune**:
A generic pre-match loadout modifier unlocked by account level and equipped before a match.
_Avoid_: skill, card rune

**Rune loadout**:
The selected runes frozen into a match for one side.
_Avoid_: build, rune page

**Generated avatar**:
A profile avatar made from persisted symbol and color choices, not uploaded media.
_Avoid_: avatar upload

**Visual identity**:
The player-facing presentation that makes a Card, Unit, or Hero recognizable across match surfaces, including art, labels, colors, rarity treatment, token portrait, and unknown fallback.
_Avoid_: skin, cosmetic data, asset lookup

**Card artwork identity**:
A named artwork choice for one exact published Card revision: an artwork asset (or none) and its crop. Several Card artwork identities can represent the same revision without changing Card interactions.
_Avoid_: artwork revision, gameplay skin

**Artwork crop**:
The focal point that stays in view when artwork fills a Card frame, and the zoom around it.
_Avoid_: art offset, thumbnail

**Managed artwork asset**:
An image an Account uploaded for its Card artwork identities, as opposed to built-in Card art.
_Avoid_: avatar upload, texture

**Targeting indicator**:
A presentation-only board visual that shows the source, primary target, and optional affected footprint of a selected or queued attack or Spell.
_Avoid_: threat line, action marker, rules target

**Action preview**:
A presentation-only explanation of the currently selected or focused match action intent.
_Avoid_: rules hint, client rule

**Action availability reason**:
A presentation-only explanation for why a Card or action cannot currently be used.
_Avoid_: validation error, rules hint

**Action tray**:
A contextual presentation surface listing available actions for the selected Card, Hero, Unit, Item, or Building.
_Avoid_: action marker, command palette

**Turn checklist**:
A compact presentation summary of useful actions or resources remaining in the current turn or priority window.
_Avoid_: turn rules, todo list

**Action recap**:
A compact presentation summary of the latest visible accepted action or action sequence.
_Avoid_: replay event, match log

**Board visual mode**:
A player presentation preference that chooses between the complete 2D board and the enhanced 3D board. It is stored on the account profile or locally for anonymous and seat-link play, and never changes match state, replay data, legality, or shared-match protocol semantics.
_Avoid_: board state, match mode, rules mode

**Match chrome**:
Player-facing controls and status overlays around the Board visual mode during match and replay play.
_Avoid_: match rules, board state, HUD state

**Board model asset**:
A presentation-only 3D asset used by Board visual mode to render a Hero or Unit. It is not match state, replay data, card rules, or catalog legality.
_Avoid_: model, skin, piece data

**Board appearance variant**:
A presentation-only Hero Board visual selected by a player and rendered by Board visual mode. It can be unlocked through Hero mastery, but it never changes match rules, replay data, card legality, or frozen loadouts.
_Avoid_: skin, cosmetic data, piece data

**Procedural miniature**:
A code-generated 3D fallback representation for a Hero or Unit when no Board model asset is configured or when that asset cannot load.
_Avoid_: marker, placeholder, token

**Seat**:
One private player slot in a Shared match. A Seat controls one Participant and grants access through one Seat link.
_Avoid_: account, user

**Team**:
One of the two sides competing in a match, Player or Opponent. In 2v2, each Team has two Participants.
_Avoid_: seat, account

**Participant**:
One independent match actor with a Hero, deck, hand, Mana, turn, and owned Units.
_Avoid_: team, account

**Seat link**:
A private URL that grants access to exactly one seat in a shared match.
_Avoid_: public match link

**Match setup**:
The pre-game state where the creator has chosen a hero and the invitee has not joined or has not chosen theirs.
_Avoid_: lobby

**Active side**:
The side whose turn may submit match actions.
_Avoid_: current user

**Knockout**:
The state where a Participant's Hero has been defeated before the match ends. A knocked-out Participant no longer takes turns or controls pieces, and nothing it still had pending on the action stack resolves.
_Avoid_: death, elimination

**Forfeit**:
A match-ending claim available after the opposing seat has been disconnected for at least two minutes.
_Avoid_: surrender

**Basic card**:
A starter deck card with many copies in the deck.
_Avoid_: common card

**Advanced card**:
A starter deck card with fewer copies than a basic card and more copies than a rare card.
_Avoid_: uncommon card

**Rare card**:
A starter deck card with only one copy in the deck.
_Avoid_: legendary card

**Match archive**:
The list of replay-capable matches stored by the backend.
_Avoid_: match picker, database browser

**Match summary**:
The post-match result and reward surface for a completed match, linking the player to replay, the Player dashboard, or the Play section.
_Avoid_: result screen, post-match report

**Replay event**:
A durable record of one meaningful match occurrence, such as a turn start, draw, card play, movement, attack, unit destruction, or match end.
_Avoid_: text log line

**Replay frame**:
The match state captured immediately after a replay event.
_Avoid_: screenshot, animation frame

**Replay visibility**:
The rule that decides whether hidden card information is redacted or revealed in replay responses.
_Avoid_: debug mode

**Match scenario**:
An authored local-development starting match state loaded into the Rust rules engine to exercise a specific interaction or board condition. A match scenario creates a normal playable match instance, but is not a player-facing mode, replay format, deck recipe, or production feature.
_Avoid_: fixture, sandbox match, test deck

**Tutorial mode**:
A player-facing guided learning flow made from scripted tutorial scenes. Tutorial mode teaches mechanics without creating a persisted match, replay, archive entry, or progression.
_Avoid_: onboarding match, practice match, match scenario

**Tutorial scene**:
An authored client-side board, hand, stack, and objective state used by Tutorial mode to demonstrate one or more mechanics.
_Avoid_: fixture, dev scenario, sandbox match

**Tutorial step**:
One teaching beat inside a tutorial scene, consisting of a paused concept introduction, highlighted elements, and an expected interaction that can advance the tutorial.
_Avoid_: tooltip, prompt

**Rules wiki**:
A public player-facing reference surface that explains Rune Lanes match rules and core mechanics through linked topic pages.
_Avoid_: help center, docs site, internal rulebook

**Wiki topic**:
One rules wiki page focused on a single player-facing gameplay concept, such as Mana, Combat, or Buildings.
_Avoid_: article, mechanic page, doc page

**Wiki scene**:
A public client-side interactive demonstration embedded in a Wiki topic to illustrate one player-facing rule concept with authored board or deck recipe states. A Wiki scene does not create a Match, replay, archive entry, or progression.
_Avoid_: match scenario, dev scenario, sandbox match

**Card workshop**:
The surface for authoring custom Cards. Its Account authoring flow browses owned persisted Drafts, starts new Drafts from New-card templates, duplicates official Cards into new Drafts and edits Draft metadata, Unit stats, Spell mechanics, Item mechanics and Building mechanics. Its browser-local flow edits Rule presets and custom Cards for Solo experiments without changing hosted content or progression.

**Card Draft**:
An Account-owned editable complete Card definition with a version for concurrent-update detection and a stable catalog identity for publication and experiments. A Draft may contain validation errors; publication requires a valid definition.
_Avoid_: mutable published Card, latest Card revision

**Draft autosave**:
Unsaved edits of a Card Draft kept on the author's device, with the saved Draft version they were made against, so they can be recovered after a reload or crash. A Draft autosave never saves or publishes the Draft; saving stays explicit and is rejected when the Draft has a newer saved version until the edits are rebased onto it.
_Avoid_: auto-publish, server autosave

**New-card template**:
A core-owned starting Card definition for one buildable Card kind (Unit, Spell, Item, Building) that the Card workshop copies into a new Draft with a fresh custom ID. It adds no gameplay semantics and is unrelated to the catalog card template a Deck recipe counts.
_Avoid_: card template, blank card

**Card taxonomy**:
Descriptive faction, element, trait and Card family tags attached to an authored Card revision for discovery. Card taxonomy does not grant inherited behavior or change Card interactions.
_Avoid_: Card classes, mechanic tags

**Card revision transfer**:
A versioned portable document containing one exact published Card revision and its complete definition. Import preview distinguishes new, identical and conflicting content without overwriting an existing revision identity.
_Avoid_: latest Card export, mutable Card copy

**Card pack**:
A named collection of exact published Card revisions, identified by a stable pack identity and a positive version. Different versions of the same Card pack are distinct collections.
_Avoid_: card bundle, latest pack

**Card pack manifest**:
The description of a Card pack's contents, compatibility requirements and dependencies on exact versions of other Card packs.
_Avoid_: pack recipe, deck recipe

**Card pack transfer**:
A versioned portable document containing one exact root Card pack manifest, its complete dependency closure and every referenced exact published Card definition. Import preview reports Card and pack identity conflicts before the whole transfer can be applied.
_Avoid_: latest pack export, partial pack installation

**Card test scenario**:
A seeded experimental setup for trying authored Cards through the core command/query path. It combines the existing Workshop setup with an empty arena, adjacent enemy, clustered enemies, damaged ally or low-HP Hero layout. A prepared scenario owns the validated initial state for independent runs and reproducible resets.
_Avoid_: client simulator, test match rules

**Card evidence report**:
A descriptive paired AI-lab comparison of exact Card input snapshots using the same scenario, policies and seed for each pair. It records source identities, complete inputs, event amounts, Card play timing, surviving Units and matchup outcomes, with explicit attribution limits. It does not assign a balance score or promote a Card or policy.
_Avoid_: balance score, automatic balance verdict
