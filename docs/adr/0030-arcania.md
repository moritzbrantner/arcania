# Arcania match rules, version 1

Use the [approved rules](../specs/gameplay-decisions.md), Rules wiki and published Card text for new Arcania games. Use an independently implemented Rust transition function, shared between native tests and WebAssembly. The browser stores an ordered journal of accepted decisions with setup and version (ADR 0026). Do not reinterpret existing saves. The UI only submits choices projected by the core. Keep the existing hosted service and historical matches intact during verification.

## Open interpretations used for playtesting

* Deal clockwise from Participant zero in alternating Team order. Shuffle each recipe with Fisher-Yates and a shared seeded SplitMix64 stream. Each Participant sets aside zero to three Cards in hand order, draws replacements from the top, then shuffles the set-aside Cards into their remaining pile before the next Participant decides. Draw one on later turns. Choose excess discards in final Card Play. Recycle on demand. A draw with neither pile available yields nothing.
* Radius 3 for Duel, 4 for teams, opposing edge starts and a central Mana Well. Odd entry AP rounds down. Attacks cost one AP. Barbarian gains one Mana for a Hero combat Unit kill. Bonuses to maximum AP apply on refresh. Armor bonuses to Heroes grant consumable shield.
* For this version supersede ADR 0012's distance-only rule. Archer is ranged, all other published attacks melee. No hybrid or blocking feature is designated by the catalog. For future blockers, a ray touching two equally near Hex centers at an intermediate step passes if either is clear. Use the same rule for counters. Ordinary pieces never obstruct. No published Card supplies Rooted or an extra summon origin.
* Movement is immediate. Attack, Building activation and non-Spell Cards enter at priority zero. Item activation uses its printed speed. Allow activations during Movement and Card Play, and eligible Item responses. Each living Participant passes in rotation starting after the actor. After unanimous passes resolve the top and reopen priority over any remaining action. Costs stay spent on lost targets. Resolve Watchtower ties in clockwise order from east. Buildings activate once per turn. Items drop on defeat and an eligible arriving Carrier collects them. Knockout removes owned Units. Simultaneous final defeats favor Team zero per the Duel wiki.
* Card and recipe data come from the public catalog and system deck resources at 8d654bd. Hero figures use public loadout values. No Account bonuses apply to anonymous play. These interpretations need owner review before replacing hosted rules.

## Verification and retirement

The browser entry point is `frontend/arcania.html`. It loads only the Arcania session API. A projection includes indexed legal choices, the current viewer's hand and public pile sizes. With browser storage available, a command commits after a successful transition and durable local write. If the browser denies storage access at startup, the session explicitly runs in temporary mode using the in-memory engine. Reloading discards this session. A failed write during a persistent match still rolls back the command. A saved game contains private information, so pass-and-play is strictly local. The Arcania journal is not a hosted event stream. Freeze version 1 catalog order, recipe order and RNG when supporting it in another version.

The old engine remains reachable through prior matches and other products. Do not copy new rules into those paths. Before deleting them:

1. Route hosted match creation, Solo scheduling and Shared Seat authorization through the new command and viewer boundary. Prove that the authenticated Seat, never the client, determines the allowed actor. Add event-stream recovery, redaction, loadouts and progression tests. Retain readers for historical streams.
2. Move the CLI, lab, Workshop and replay consumers to the same authority. Then retire the previous live match logic under `rune-lanes-core/src/match_session/`, related command and query paths and the older browser adapter. Keep Card authoring and Account storage separate.
3. Exercise the new board in hosted, replay, keyboard and 3D contexts before removing `frontend/src/pages/MatchPage.tsx`, `frontend/src/pages/match/`, `frontend/src/components/board/Board.tsx`, `frontend/src/Board3D/` and their styles and art. Remove the earlier browser match entry in `frontend/src/browser/engine.ts` when saved matches can be replayed.
4. Replace version-specific Turn Flow, Combat and Deck Rules text in `frontend/src/wiki/wikiContent.ts`, tutorial fixtures and the earlier README instructions at cutover. Retain historical ADRs and mark superseded decisions. The new in-game guide describes this version only.

Current limitations include shared illustration families for Cards and English text. No published feature blocks shots, supplies a second summon origin or applies Rooted. The engine defines these effects without changing any published Card.

## Board presentation

The Arcania entry point follows ADR 0007 with a fixed orthographic React Three Fiber board and procedural miniatures. The requested 3D default also applies on mobile. Reduced motion starts in 2D, and an explicit choice is stored separately from the match. Missing WebGL or context loss returns play to 2D. The Hex buttons, badges and 3D geometry use the same camera framing and the same projected choices. Short Card descriptions derive from published effect fields. Selecting a Card shows its complete wording.
