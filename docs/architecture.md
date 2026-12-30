# Architecture

How the parts of this repository fit together. [AGENTS.md](../AGENTS.md) has the rules to follow when changing them, and [the ADRs](adr/) have the reasons.

## Two products share one rules crate

| | Arcania | Hosted Rune Lanes |
| --- | --- | --- |
| What it is | Public game on GitHub Pages and as an offline file | Service with accounts, a server and a database |
| Rules | `rune-lanes-core/src/arcania/` | the rest of `rune-lanes-core/src/` |
| Runs the rules in | the browser, through `rune-lanes-browser` (WASM) | the backend; its Workshop uses the browser |
| Client | `frontend/src/arcania/`, started from `frontend/index.html` | the rest of `frontend/src/`, started from `frontend/hosted.html` |
| Build | `bun run build:pages`, `bun run build:arcania` | `bun run build:hosted` |
| Browser tests | `e2e-pages/` | `e2e/` |

The two clients share no frontend modules. `RUNE_LANES_HOSTED=1` selects the hosted client in `frontend/vite.config.ts`.

## Rules crate

`commands.rs` is the write path, `queries.rs` the read side and `rules.rs` the ruleset. `event_sourcing.rs` wraps the match state from `match_session.rs` in a versioned event stream: `decide` turns a command into an event and `evolve` applies it. Recorded streams, snapshots and replays depend on the exact output of all of these, so a change in behaviour needs a new ruleset version.

## Backend

A request passes through these layers:

1. `routes/<area>.rs` declares the paths of one area and holds their handlers. `create_app` in `routes/mod.rs` merges them. It also still holds the Card Workshop handlers and the seat WebSocket.
2. Handlers return `ApiResult`. `routes/failure.rs` and `http_errors.rs` turn module errors into responses, so a handler uses `?` and writes no error response for them.
3. `match_commands`, `shared_match_lifecycle`, `match_access`, `replay_reads` and `loadout_resolution` hold the application rules: who may do what, and in which order things are stored. `hero_appearances` adds to a match response which appearance each Hero shows (ADR 0021).
4. `match_store`, `identity`, `deck_library`, `preferences`, `progression` and `card_workshop` own their SQLite tables. They share `sqlite_schema.rs` for migrations and `stored_values.rs` for the names of domain values in columns.

`AppState::lock_store` hands out the one database connection. Slow work, such as password hashing and self-play, runs without the lock.

`config.rs` reads all server settings once at startup. `allowed_origins.rs` decides which websites may call the API, for HTTP and WebSockets alike.

Event streams are authoritative for matches. The snapshot and archive rows are derived from them. A match stored before event sourcing gets its stream from its last snapshot the first time it is loaded.

## Arcania client

- `Match.tsx` shows a match from the view the engine projects and submits the player's choice by its index. `Arena.tsx` holds the Hex buttons, which take every click, key and label.
- `Tabletop.tsx` draws under the buttons. `board/stage.ts` follows the views, `board/story.ts` says what happened between two of them, and `board/cast.ts` says which figure a Card is ([ADR 0038](adr/0038-arcania-board-models.md)). Without WebGL or without the models the buttons draw themselves in 2D.

## Hosted client

- `App.tsx` maps paths to `pages/`. `api/index.ts` is the only module that calls the backend.
- `pages/match/MatchTable.tsx` draws a live match for both Solo and Shared matches. `MatchPage.tsx` and `SharedMatchPage.tsx` load the match and send the actions. `SharedMatchLobby.tsx` is the Shared match before it starts.
- `components/board/` draws the 2D board and the cards. `Board3D/` draws the 3D board on the same props. The 2D board is the fallback, so every interaction must work in both.
- `styles.css` imports one file per screen from `styles/`. The order is the cascade: a file overrides the ones imported before it.
