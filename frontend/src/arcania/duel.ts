import { Lobby, refreshTurnIceServers } from "./broker.js";
import type { Engine, Loadout, View } from "./engine";

const protocol = "arcania-duel/1";
type Duel = ReturnType<Engine["duel"]>;
type Updates = {
  room: (code: string) => void;
  render: (view: View) => void;
  error: (message: string) => void;
};

export function acceptLoadout(
  value: unknown,
  engine: Pick<Engine, "catalog" | "validate">,
): Loadout {
  const { hero, deck, rune, counts } = (value ?? {}) as Loadout;
  const { catalog } = engine;
  if (
    !Number.isInteger(hero) ||
    !catalog.heroes[hero] ||
    !Number.isInteger(deck) ||
    !catalog.decks[deck] ||
    (rune !== undefined && !catalog.runes.some((r) => r.id === rune)) ||
    (counts !== undefined &&
      (!Array.isArray(counts) ||
        counts.length !== catalog.cards.length ||
        counts.some((n) => !Number.isInteger(n) || n < 0 || n > 60) ||
        engine.validate(counts)))
  )
    throw Error("The other player sent an invalid loadout.");
  return { hero, deck, rune, counts };
}

export function checkMove(
  view: Pick<View, "actor" | "commands" | "winner">,
  actor: number,
  number: unknown,
  index: unknown,
): number {
  if (
    view.actor !== actor ||
    view.commands !== number ||
    view.winner !== null ||
    typeof index !== "number" ||
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index > 0xffffffff
  )
    throw Error("Duel out of sync. Create a new invitation.");
  return index;
}

export function connectDuel(
  engine: Engine,
  loadout: Loadout,
  code: string | undefined,
  updates: Updates,
) {
  const seat = code === undefined ? 0 : 1;
  const lobby = new Lobby({
    apiBase: "https://moenarch.com",
    topology: "host",
    iceServers: [{ urls: "stun:turn.moenarch.com:3478" }],
  });
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  let peer: string | undefined, game: Duel | undefined, view: View | undefined;
  let closed = false;
  const timeout = setTimeout(
    () => fail("Invitation timed out. Create a new Duel."),
    300000,
  );
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    lobby.close();
    game?.close();
  }
  function fail(message: string) {
    if (closed) return;
    close();
    if (view?.winner == null) updates.error(message);
  }
  function send(body: object) {
    if (!peer) throw Error("Opponent unavailable");
    lobby.sendReliable(peer, {
      protocol,
      version: engine.catalog.version,
      ...body,
    });
  }
  function render() {
    if (!game) return;
    view = game.view();
    updates.render(view);
  }
  function receive(raw: unknown) {
    const data = raw as Record<string, unknown>;
    if (data?.protocol !== protocol || data.version !== engine.catalog.version)
      throw Error("Incompatible game. Both players should reload Arcania.");
    if (!game && data.type === "ready") {
      const other = acceptLoadout(data.loadout, engine);
      const shared = seat === 0 ? seed : data.seed;
      if (
        typeof shared !== "number" ||
        !Number.isInteger(shared) ||
        shared < 0 ||
        shared > 0xffffffff
      )
        throw Error("Invalid Duel seed.");
      game = engine.duel(
        seat === 0 ? [loadout, other] : [other, loadout],
        shared,
        seat,
      );
      clearTimeout(timeout);
    } else if (game && view && data.type === "move") {
      game.submit(checkMove(view, 1 - seat, data.number, data.index));
    } else throw Error("Unexpected Duel message.");
    render();
  }
  function listen(
    name: string,
    handler: (d: {
      peerId: string;
      kind: string;
      data: unknown;
      state: string;
    }) => void,
  ) {
    lobby.addEventListener(name, (e) => {
      if (closed) return;
      try {
        handler((e as CustomEvent).detail);
      } catch {
        fail("Invalid or incompatible Duel. Reload both games and try again.");
      }
    });
  }
  // The reliable channel can deliver the remote greeting before both local channels are ready.
  let early: { peerId: string; data: unknown } | undefined;
  listen("peer-ready", ({ peerId }) => {
    if (
      peer ||
      lobby.maxParticipants !== 2 ||
      (seat === 1 && peerId !== lobby.hostParticipantId)
    )
      throw Error();
    peer = peerId;
    send({ type: "ready", loadout, seed: seat === 0 ? seed : undefined });
    if (early) {
      if (early.peerId !== peer) throw Error();
      receive(early.data);
      early = undefined;
    }
  });
  listen("reliable", ({ peerId, data }) => {
    if (!peer && !early) {
      early = { peerId, data };
      return;
    }
    if (peerId !== peer) throw Error();
    receive(data);
  });
  listen("channel-close", ({ kind }) => {
    if (kind === "reliable")
      fail("Opponent disconnected. Start a new Duel to play again.");
  });
  listen("peer-recovery-exhausted", () =>
    fail("Could not reach your opponent. Check your connection."),
  );
  listen("statechange", ({ state }) => {
    if (!peer && state === "reconnect-exhausted")
      fail("Lost contact with moenarch.com.");
  });
  const setup = code === undefined ? lobby.host(2) : lobby.join(code);
  setup
    .then(() => {
      if (closed) return;
      if (lobby.maxParticipants !== 2)
        return fail("Use a two-player Arcania invitation.");
      updates.room(lobby.displayCode);
      // Direct connectivity remains available if relay credentials are unavailable.
      void refreshTurnIceServers(lobby).catch(() => {});
    })
    .catch(() =>
      fail(
        code
          ? "Could not join. Check the code, lobby availability and connection."
          : "Could not create a Duel. Check your connection to moenarch.com.",
      ),
    );
  return {
    close,
    submit(number: number, index: number) {
      if (
        closed ||
        !game ||
        !view ||
        view.commands !== number ||
        view.actor !== seat
      )
        return;
      try {
        game.submit(checkMove(view, seat, number, index));
        send({ type: "move", number, index });
        render();
      } catch {
        fail("Could not send this move. Start a new Duel.");
      }
    },
  };
}
