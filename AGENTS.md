# Agent Instructions

A card/board game hybrid. Heroes summon Units and cast Spells on a shared hex arena. One Rust rules crate serves two products: **Arcania**, the public browser game, and **hosted Rune Lanes**, a service with an Axum backend. Know which one you are changing.

## Read first

- `CONTEXT.md` — domain glossary. Use its terms exactly (Hero, Unit, Unit armor, Carrier, …) and avoid the listed alternatives.
- `docs/architecture.md` — how the crates, the backend layers and the two clients fit together.
- `docs/adr/` — read the ADRs touching the area you change before changing it.

## Layout

| Path | Role |
| --- | --- |
| `rune-lanes-core/` | Deterministic game rules: state, commands, queries, legality, events, rulesets. Arcania's rules are in `src/arcania/` |
| `rune-lanes-browser/` | WASM build of the rules for Arcania and the hosted Workshop |
| `rune-lanes-cli/` | `rune-lanes` dev CLI: deterministic match script runner over the core command/query path |
| `backend/` | Hosted service: Axum HTTP/WebSocket adapter, auth, SQLite persistence, AI balance lab |
| `frontend/src/arcania/` | Arcania client. Shares no modules with the hosted client |
| `frontend/src/` (rest) | Hosted client: 3D board with complete 2D fallback, Storybook |
| `e2e/`, `e2e-pages/` | Playwright tests of the hosted client and of Arcania |

## Commands

```sh
bun run ci:local      # everything the required CI job runs, in order; leave it to CI
bun run test          # Rust tests, frontend typecheck and unit tests
bun run test:stories  # Storybook story tests of the hosted client
bun run test:e2e      # Playwright for the hosted client, single worker, slow
bun run dev:backend   # with bun run dev:hosted in another shell
bun run arcania       # Arcania; needs the WASM toolchain (README)
bun run build:pages && bun run test:pages  # Arcania browser tests; not part of ci:local
cargo run -q -p rune-lanes-cli --bin rune-lanes -- play move-unit script.jsonl  # check rules by script (README "Match scripts")
```

## Boundaries

Before implementing a new subsystem locally, check whether an existing foundation is authoritative for it.

**Rules**

- `rune-lanes-core` owns the rules and stays independent of Axum, SQLite, WebSockets, auth, accounts, React and hosted sessions. The backend maps, authenticates, persists and projects. It must not become a second rules implementation.
- Commands (`commands.rs`) are the only write path. Queries (`queries.rs`) are read-only. Do not add a generic bus, mediator, repository wrapper or second read service.
- Typed global, turn, arena and Hero rules belong in `rules.rs`, Card balance in the card catalog. No anonymous key/value rule maps, and no gameplay constants in the backend or frontend.
- Anything that shows or checks whether a command is available calls the query facade, which runs the real `GameCommand` path against a clone. Never write a second legality check.
- AI policy may choose a legal command. Scheduling and advancing the AI is application orchestration, not a domain command.

**Persistence**

- Domain event streams are authoritative. Snapshots are disposable checkpoints and must never silently override or repair an incompatible or corrupt stream.
- Results, events and replays of an existing ruleset version must not change. Changed behaviour gets a new ruleset version.

**Backend**

- A handler belongs in `routes/<area>.rs` with its route, and returns `ApiResult`. Map a new module error once in `routes/failure.rs`.
- Server settings are read only in `config.rs` and documented in README "Server settings".

**Shared foundations**

- Hosted multiplayer lifecycle, seats, recovery and transport should converge on `game-server`; generic 3D, GPU and camera machinery on `3d-lab`. This repository owns the Rune Lanes board presentation and the 2D fallback, not a competing renderer.
- `input-bindings` owns device input, binding resolution, repeat policy, text-entry exclusion and runtime lifecycle. Rune Lanes owns its hotkey commands, default bindings, surface handlers and Account preference storage. Do not add a second key-to-action runtime (ADR 0025).
- Add ECS, physics or Maps dependencies only when Rune Lanes has a real need for them.
- Foundations are checked out beside this repo. Fix defects there and bump the pin here (DEP-003).
- `input-bindings` packages are pinned in `frontend/package.json` to exact commits of its `dist/*` branches, never a branch name or the Pages bundle URL. To bump, take the commits from the `Package distribution` run summary on `input-bindings` `main` and `bun add` all three packages at matching commits.

## Shared conventions

General engineering rules (git and merging, commits, testing, ADRs, docs, dependencies, Rust style, …) come from the current `coding-agent-conventions` source; `conventions.json` selects the modules and no copy is kept here. List them with `coding-tooling conventions resolve` and read the ones that cover your change before implementing. Rules below are repository-specific additions or exceptions.

## Done means

- CI is green. Push after the focused tests of what you changed; CI is the full gate. `CI` runs `scripts/ci-local.sh` and, when the frontend, the rules or the build change, the Pages checks. `Validate` is a manually started fast subset, not a second gate.
- Rule changes have a `rune-lanes-core` test; user-visible flows touched have their e2e/story coverage updated.
- `CONTEXT.md` / ADRs are updated when vocabulary or a decision changed.
