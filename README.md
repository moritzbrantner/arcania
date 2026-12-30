# Arcania

[Play on GitHub Pages](https://moritzbrantner.github.io/arcania/). Choose **Solo** to face a bot, **Bots** to watch two bots, or **Online** to play a friend. In Online, choose a Hero, deck and Rune, then **Create Duel**. Share the link or code. Your friend chooses a loadout and presses **Join Duel**. Keep both tabs open. moenarch.com brokers setup only. Play requires a direct WebRTC connection between the two browsers. [Online Duels](docs/adr/0037-arcania-online-duels.md) are for trusted players because both browsers simulate the match and can reconstruct both hands.

Run `bun install --frozen-lockfile`, install the Rust `wasm32-unknown-unknown` target and wasm-bindgen-cli 0.2.130, then run `bun run arcania`. Arcania opens at `/`. The Pages build serves it at `/arcania/`. The previous `arcania.html` bookmark redirects to the same game.

Build a self-contained offline copy with `bun run build:arcania`. Open `target/Arcania.html` in Chromium. Run `heavy --gpu bun run test:arcania` to verify offline opening and reload. Storage for a local file depends on the browser and its path. Sandboxed viewers that block storage can play the standalone file with scripts enabled. Temporary matches last until the viewer reloads or closes.

Open **Profile** to name your local profile, check each Hero’s goal or copy a backup. Finish Solo matches to unlock [Runes](docs/adr/0036-arcania-local-progression.md) that shift one Mana or Hero AP between turns. Choose **Steady** to keep the usual opening. Duel, 2v2 and Bots let you practice with every Rune. In temporary views copy your profile before reloading.

Choose Solo for a computer opponent or pass the device between two or four players. Select a Hero and inspect or edit each deck before play. Pick up to three Cards to replace. Click a Card to see its options, or drag it to a gold Hex. Release outside a legal target to cancel. If several plays share a target, choose one from the menu. Select a piece and choose a gold Hex to move or attack. The board fits the available space automatically. Switch between 3D and 2D in the upper right. The archive icon beside each draw pile opens its discard pile. Hover over a Card, focus it with Tab, or press and hold to lift it out of the fan and read its full wording. Scroll or swipe across a wide hand. Use the book button for turn and combat help. A local command journal restores the match on reload. The handoff screen is for trusted players sharing a device. Anyone with access to local storage can inspect the save.

New matches use the [200-Card catalog](docs/adr/0035-arcania-muster.md). Try **Titan March** for delayed summons, **Cold Snap** for Rooted combos, **Undertow** to push and pull enemies off Wells, or **Pack Tactics** to surround them. Choose **Inspect deck** to search by effect, filter by Mana cost or show only included Cards.

Muster Units need open ground and time. The hourglass on the board counts your remaining turn starts. Keep the marked Hex clear at zero or the Unit is discarded. Select the hourglass for details.

Grey Cards are unavailable. Inspect them for the reason. Cards stay in color when you can choose them for replacement or discard. During a response, the priority bar marks the current level in gold. The top effect resolves next after everyone passes. Select the bar heading to inspect targets and effects in order.

New Duels have 61 Hexes and three Mana Wells. The 2v2 board has 91 Hexes and five Wells. The blue plus beside Mana shows the next turn bonus if your pieces stay on those Wells. See [the expanded arena and Hero balance tests](docs/adr/0032-arcania-arena.md).

See the [version 3 mechanics review](docs/specs/arcania-mechanics-review.md) for the opening decisions, tactical tradeoffs and a first playtest plan.

The board shows whose a piece is by its ring and cloth: teal and blue against orange and rose, with a broken ring for the second seat of a team. The coloured part of a ring is the life that is left, and a glowing ring can still act. Roots hold a Rooted piece and plates of light circle one with a shield. Its models come from asset-tooling's release `arcania-board`, which `bun run build:browser-engine` downloads as pinned. A new Card gets its figure from one entry in `frontend/src/arcania/board/cast.ts`. See [the board's models](docs/adr/0038-arcania-board-models.md).

## Bot Duels and balance

Choose **Bots**, set the two Heroes and decks, enter a seed and select **Watch Duel**. **Pause** enables **Step** for one command at a time. **Fast** speeds up playback. Reloading a saved bot Duel starts paused. Starting another match replaces the current save.

See [version 2 rules and the first balance results](docs/adr/0031-arcania-playtest.md) for the Card changes and reproducible headless simulations.

## Arcania interaction checks

Run `bun run build:pages` first, then `ARCANIA_SOFTWARE_RENDERING=1 heavy --gpu bun run test:arcania:ui` on a workstation with the GPU lock. Without the lock utility, use `ARCANIA_SOFTWARE_RENDERING=1 bun run test:arcania:ui`. This uses Chromium with SwiftShader for WebGL. Omit the environment variable to use the browser default. The same switch works for `bun run test:arcania` after building the offline file.

The Pages suite runs the interaction checks on desktop and emulated mobile. It checks Hex hit areas and panel overlap across viewport sizes, keyboard and touch play, cancellation, and saved commands. The multi-option test supplies a second projected option because the current rules generate one play per Card and Hex. On failure, inspect the screenshot and open the trace with `bunx --no-install playwright show-trace <path-to-trace.zip>` under `test-results-pages/`. The Pages build retains failure artifacts for seven days.

[Gameplay decisions](docs/specs/gameplay-decisions.md), [version 1 interpretations](docs/adr/0030-arcania.md), [version 2 changes](docs/adr/0031-arcania-playtest.md), [version 3 changes](docs/adr/0032-arcania-arena.md), [version 4 changes](docs/adr/0034-arcania-distinct-cards.md), [version 5 changes](docs/adr/0035-arcania-muster.md) and [version 6 progression](docs/adr/0036-arcania-local-progression.md) define this ruleset. Run `cargo test -p rune-lanes-core --lib arcania` for headless coverage.

## GitHub Pages

Run `bun run build:pages`, then `ARCANIA_SOFTWARE_RENDERING=1 heavy --gpu bun run test:pages`. To test the deployed site, set `ARCANIA_PAGES_URL=https://moritzbrantner.github.io/arcania/` and optionally `ARCANIA_PAGES_REVISION` to the deployed commit SHA. The workflow publishes from main.

Arcania is the only public game. Versions 1–5 resume under their original rules. Earlier Workshop saves remain in browser storage, separate from Arcania. See [browser retirement](docs/adr/0033-arcania-browser.md).

## Hosted Rune Lanes maintenance

The following sections describe the separate hosted service, its tools and its older rules.

Players control Heroes on a radius-3 hex arena. Cards spend Mana only, including when the Hero has no action points left. Heroes and Units spend their own action points to move across adjacent Hexes, attack, or activate effects.

A turn proceeds through Movement Phase → Attack Phase → Card Play. During Movement, the active side may move pieces and play otherwise-legal Cards; a newly summoned Unit can move with its partial entry action points. Advancing commits to Attack, where proactive Cards are unavailable. Final Card Play lets the side spend remaining Mana on Cards before ending the turn.

Pending stack actions freeze ordinary movement, attacks, proactive Cards, and phase changes. The priority holder may make an eligible higher-priority response or pass; when the stack empties, play resumes in the same phase, subject to normal phase completion. Older matches retain the Card windows pinned to their ruleset.

## Stack

- Rust backend with Axum
- React frontend with Vite and TypeScript
- Bun for frontend package scripts

[docs/architecture.md](docs/architecture.md) explains how the parts fit together.

## Commands, queries, and rules

Rune Lanes uses CQRS as an in-process domain boundary around the event-sourced
match aggregate. It does not use a generic command bus, mediator, repository
layer, or separate read service.

- Player/application writes are typed `GameCommand` values in
  `rune-lanes-core/src/commands.rs`. Persisted matches enter through
  `EventSourcedMatch::decide`, append a domain event, and change authoritative
  state only through `evolve`.
- Reads live in `rune-lanes-core/src/queries.rs`. Call `state.queries()` or
  `aggregate.queries()` for the read-only facade, or dispatch a serializable
  `GameQuery`. The same query side owns viewer-scoped match projection and
  command-availability checks.
- Global arena/turn rules and Hero base stats live together in
  `rune-lanes-core/src/rules.rs`. Card/template balance remains in the card
  catalog. These typed files are the normal places to edit when experimenting
  with gameplay rather than scattering numeric rules through handlers.
- `GameQuery::CommandAvailability` evaluates the real command rules against a
  cloned state. Frontend/backend adapters should use that instead of recreating
  legality rules for buttons, hints, or AI tooling.
- `GameQuery::LegalCommands` lists every concrete command a side could submit
  now. It enumerates candidates structurally (Cards against every Hex and
  piece, pieces against every Hex and piece, Items, Buildings, turn-flow
  commands) and keeps only those that `CommandAvailability` accepts.
- AI-lab rule presets remain an experiment/scenario layer. They consume the core
  ruleset defaults and may override a test setup without becoming a second
  production rules authority.

For a quick rules experiment, edit `CURRENT_RULESET` in
`rune-lanes-core/src/rules.rs`, run the core tests, and use the ruleset and
command-availability queries to inspect the resulting behavior.

## Match scripts

`rune-lanes play` runs a few lines of JSON against the real rules engine, which
is quicker than clicking through the UI to check a rule:

```sh
cargo run -q -p rune-lanes-cli --bin rune-lanes -- play move-unit script.jsonl
cargo run -q -p rune-lanes-cli --bin rune-lanes -- play script.jsonl --json
cargo run -q -p rune-lanes-cli --bin rune-lanes -- setups
```

The setup is a dev match scenario id (`move-unit`, `adjacent-attack`,
`play-unit-card`, ...; ADR 0010) or `seed:<n>` for a fresh seeded Solo match. A
script can name its own setup on its first line (`{"setup": "move-unit"}`). A
setup given on the command line takes precedence.

Each remaining line is one of:

- a `GameCommand` in its normal serde form, for example
  `{"type": "movePiece", "pieceId": "player-unit", "to": {"q": -1, "r": 0}}`.
  It is submitted for the acting side (the priority holder while a stack is
  pending, otherwise the Active side). Add `"side": "opponent"` to submit it as
  another side.
- `{"advanceAi": "opponent"}`, which takes one baseline Solo AI policy step the
  way the backend's `advanceAi` does. Add `"untilDone": true` to repeat until
  the AI finishes its turn or has to wait for another side.
- `{"expect": {...}}`, an assertion. Supported checks: `phase`, `activeSide`,
  `prioritySide`, `round`, `winner`, `mana` (`{"player": 7}`), `pieces` (by
  Hero or Unit id, a subset of its fields, or `null` when it should be gone),
  `state` (a subset of the authoritative snapshot JSON), `legal` / `illegal`
  (commands, optionally `{"command": ..., "rejection": "wrongPhase"}`),
  `lastResult` (`"accepted"` or an error code), and `side` (the side used for
  `legal`/`illegal`).
- blank lines and `#` or `//` comments.

Commands go through `EventSourcedMatch::decide`/`evolve`, the same path the
backend persists. Legality comes from the query facade
(`command_availability` / `legal_commands`). The runner owns no rules. For
each step the output shows the command, whether it was accepted (with the
domain event) or rejected (with the `MatchError`), the replay events it
produced, and a short state digest. The legal commands for the acting side are
listed at the end. Output has no timestamps, and it is deterministic for a
given setup and script. Exit codes: `0` means every expectation passed, `1`
means an expectation failed, and `2` means a usage, script, or setup error.

Example scripts and their expected output are in
`rune-lanes-cli/tests/scripts/`. `cargo test --workspace` replays them. After
an intentional rules or format change, regenerate the expected output with
`UPDATE_EXPECT=1 cargo test -p rune-lanes-cli --test scripts` and review the
diff.

## Run

Install frontend dependencies:

```sh
bun install
```

Start the backend:

```sh
bun run dev:backend
```

Start the frontend in another shell:

```sh
bun run dev:hosted
```

The frontend proxies `/api` to `http://localhost:4000`. Set `PORT` for both commands to use another backend port.

### Server settings

The backend reads these environment variables once at startup and stops with a message if a value is not usable.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | TCP port. The frontend development proxy reads it too. |
| `RUNE_LANES_BIND_ADDRESS` | `127.0.0.1` | IP address to listen on. Use `0.0.0.0` or `::` only behind a trusted proxy or container port mapping: the server speaks plain HTTP. |
| `RUNE_LANES_DB_PATH` | `data/rune-lanes.sqlite3` | SQLite database, relative to the working directory. |
| `RUNE_LANES_FRONTEND_DIR` | `frontend/dist` | Built frontend, relative to the working directory. |
| `RUNE_LANES_ALLOWED_ORIGINS` | none | Other websites that may call the API and open its WebSockets, separated by commas, such as `https://play.example.com,https://test.example.com`. |

The frontend that the server itself serves needs no entry in `RUNE_LANES_ALLOWED_ORIGINS`, and neither does the development server, which proxies `/api`. Two setups need one:

- The frontend is served from another origin than the API. List the origin of the frontend.
- A proxy in front of the server replaces the `Host` header, as nginx does unless it has `proxy_set_header Host $http_host`. List the public origin, or let the proxy keep the header. Otherwise Shared matches cannot connect.

Write each origin the way a browser sends it: scheme and host in lower case, a port only if it is not the default one, no path and no wildcard. Programs that are not browsers are not restricted by this setting.

[`.env.example`](.env.example) lists every environment variable, including those of the frontend build and the browser tests.

## Routes

- `/` opens the public dashboard.
- `/play` opens the public match picker. Signed-out players can create anonymous
  solo matches, open a match by ID, create private shared-match seat links, or
  link to `/catalog/` when the backend is available.
- `/login` opens the public sign-in route. `/login/` is treated equivalently,
  and successful sign-in returns to a safe same-origin `next` path or `/profile`.
- `/register` opens the public account creation route. `/register/` is treated
  equivalently, and successful registration signs the player in before returning
  to a safe same-origin `next` path or `/profile`.
- `/profile` is account-only. Signed-out players are redirected to
  `/login?next=/profile`.
- `/decks` is the account-only deck library and deck builder. Signed-out
  players are redirected to `/login?next=/decks`.
- `/workshop/cards` is the Account Card Draft browser and editor with official-Card duplication.
  Signed-out players are redirected to `/login?next=/workshop/cards`.
- `/matches` is the account-only match archive. Signed-out players are
  redirected to `/login?next=/matches`.
- `/match/<match-id>` opens the public playable Rune Lanes board for a persisted
  solo match.
- `/match/<match-id>/<seat-token>` opens a private shared-match seat link. Seat
  links are capability URLs and do not require an account.
- `/matches/<match-id>/replay` opens a public replay route when the backend
  exposes that replay.
- `/catalog/` opens the public backend-driven starter card catalog.

## Card Drafts

Signed-in players can open **Card Drafts** from navigation or `/workshop/cards` to browse saved Account Drafts, inspect their stored details and validation feedback, or duplicate an official Card. Duplication preserves the complete official definition and saves a new Draft immediately; reopening the route reloads Account content. Request failures offer retry without discarding the current selection.

The selected Draft's name, rarity, Mana cost and, for Units, Unit attack, Unit armor and Unit AP and, for Spells, range, priority and the existing effect's numeric values (plus its target policy for stat buffs) and, for Items, range, target policy, passive stat bonuses and the existing active effect's numeric values and priority and, for Buildings, the existing effect's numeric values (plus its target policy for aura stat bonuses, activated heals and activated stat bonuses) are editable; Spell effect, Item active and Building effect kinds are shown but not changed, and an Item without an active effect stays without one. **Save Draft** stores the complete definition with the Draft's version, preserving untouched mechanics and taxonomy, and shows the core's validation diagnostics for the saved content. Unsaved edits survive selection changes, failed saves and stale-version conflicts; **Load latest saved version** adopts the newer version and reapplies only the fields edited locally, and **Discard unsaved changes** drops them.

## Deck building

Signed-in accounts can save named deck recipes. Draft recipes can be saved while
they are incomplete, but only legal recipes can be selected for a match. New and
anonymous play can always fall back to the system starter recipe, and solo
matches can choose from predefined AI deck recipes.

## Match persistence

The backend creates matches through `POST /api/matches`, loads them through
`GET /api/matches/:matchId`, and applies playable actions through
`POST /api/matches/:matchId/actions`. New matches receive short readable IDs
such as `rl-lx5n2w`. Each accepted action appends an event to the match's stream in
SQLite and updates the derived match snapshot in the same transaction.

SQLite data defaults to `data/rune-lanes.sqlite3`, which is ignored by git. Set
`RUNE_LANES_DB_PATH` to use a different database for local experiments. The database
uses WAL mode: back it up with `sqlite3 <db> ".backup <file>"`, not by copying the
main file alone.

## Card evidence reports

Run a self-contained paired Card experiment through the existing core AI-lab path:

```sh
cargo run -q -p backend --bin ai-lab -- compare-cards \
  --input backend/config/card-comparison.example.json --out target/ai-lab/cards
```

The example compares exact revisions with costs of one and four Mana at two seeds and writes `card-comparison.json`. Each input includes complete candidate/baseline definitions and source identities, seeded Card test scenarios, the policy configuration and selected policy IDs, the tested Duel side and a positive action limit. Cases must supply an empty authored Card list. The runner adds one input Card to the tested side's hand and uses that exact definition for its matching draw-pile copies.

The report preserves the input, core default ruleset version and compiled built-in definitions. It shows paired play timing/counts, surviving new matching Units, outcomes and event-total deltas. Damage/healing totals are recorded amounts across both sides, and draws include turn draws; none is attributed to a source Card. Timeouts and illegal actions are explicit. There is no balance score or automatic promotion. Rerun `input` from the report with a compatible core/catalog to reproduce it. The dev CLI trusts supplied source provenance.

Authenticated Accounts can `POST /api/card-evidence/run` with the same scenario/policy fields, replacing each candidate/baseline snapshot with an exact source reference:

```json
{
  "candidate": { "type": "draft", "draftId": 12, "version": 3 },
  "baseline": { "type": "published", "revisionId": { "cardId": "custom-example", "revision": 1 } }
}
```

This source-reference example omits the required `cases`, `policyConfig`, `playerPolicyId`, `opponentPolicyId`, `testedSide` and `maxActions` fields shown in the CLI input. Either source may reference an owned Draft or an accessible exact published revision (including compiled Cards and imported copies). Definitions come from storage. Drafts use their stable catalog ID in the experiment; all other definition fields are preserved. Stale Draft versions return 409, missing or inaccessible sources return 404, invalid experiments return 400, and incompatible stored revisions fail with 500. The application accepts at most eight cases and 300 actions per game, releases storage before self-play, and returns the same report format without changing source content or hosted matches.

## Shared multiplayer

The match picker can create a solo AI match or a multiplayer match. Multiplayer
matches create private seat links for Player and Opponent. The creator shares the
invite link, the invitee chooses a hero, and both browsers play over a
server-authoritative WebSocket connection. Active multiplayer matches are only
viewable from their seat links; completed matches can be replayed from the
archive.

## Production serving

For a single-origin production run, build the frontend and start the backend:

```sh
bun run build:hosted
cargo run -p backend
```

The backend serves `/api`, WebSocket routes, and built frontend files from
`RUNE_LANES_FRONTEND_DIR`, falling back to `index.html` for app routes.

## Checks

E2E tests start their own frontend server and reject an occupied port. Set `ARCANIA_E2E_PORT` to an unused TCP port when another app or a local dev server uses the default 5173:

```sh
ARCANIA_E2E_PORT=18573 scripts/ci-local.sh
```

```sh
bun run ci:local
```

This is the script the shared CI workflow runs; there is no need to run it
before a push. `bun install` configures Git to run `.githooks/pre-push`, which
only checks the Rust formatting. If GitHub Actions cannot run
because of a billing or spending limit, a passing `bun run ci:local` is the
project's local signal that the shared CI workflow would have passed.
