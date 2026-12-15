# Invite-only Online Duels

Arcania on GitHub Pages supports live two-player Duels between trusted friends. Each chooses a loadout before connecting. Creating or joining signals readiness. The host takes the first seat. Each player gets all Runes, and the match awards no XP. Solo, spectator bots and shared-device play keep their existing behavior.

The browser uses the pinned multiplayer-setup-service two-player room client at https://moenarch.com. The room code in the invitation fragment lets a friend join. Short-lived capabilities stay in memory. WebSocket signaling exchanges connection details and STUN helps discover direct routes. Once the reliable WebRTC channel opens, each browser closes its signaling socket before sending its loadout. Play starts only after both greetings arrive. There is no TURN relay, signaling reconnect or server-side game session. Networks that prevent a direct connection cannot play together.

An invite opens setup even when a local match is in progress. Guest participation requires an explicit Join Duel action. There is no public queue or login.

Both peers run the same deterministic ruleset. An ordered WebRTC channel carries the protocol identifier, rules version, loadouts and host seed, then the command number and selected choice index. Each side validates actor and sequence before the core checks the choice. Only the acting seat schedules its forced passes. A fixed seat projection keeps the player's hand visible during the opponent's turn and suppresses unavailable commands. Both devices have enough information to reconstruct both hands. This trust model is unsuitable for ranked competition.

Each connection has its own in-memory engine. Leaving or reloading ends the Duel and preserves local saves. An interrupted or incompatible match requires a fresh invitation. Persistent hosted matches, account recovery and competitive authority would require a separate server-backed design.

After building Pages, run `ARCANIA_LIVE_DUEL=1 ARCANIA_SOFTWARE_RENDERING=1 heavy --gpu bun run test:pages online.spec` for a two-context smoke test against the live broker. Without a deployment URL the test serves the local artifacts under the Pages origin. The test checks that both signaling sockets close and that only STUN is configured, then blocks broker HTTP requests while the players exchange moves. The deployment workflow repeats it against the published assets. The test disables traces to avoid retaining short-lived credentials.
