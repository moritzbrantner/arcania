import { PeerSession } from "./broker.js";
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
  const session = new PeerSession({
    apiBase: "https://moenarch.com",
    iceServers: [{ urls: "stun:turn.moenarch.com:3478" }],
  });
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  let game: Duel | undefined, view: View | undefined;
  let closed = false;
  const timeout = setTimeout(
    () => fail("Invitation timed out. Create a new Duel."),
    300000,
  );
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    session.close();
    game?.close();
  }
  function fail(message: string) {
    if (closed) return;
    close();
    if (view?.winner == null) updates.error(message);
  }
  function send(body: object) {
    session.sendReliable({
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
  // Each peer sends its greeting only after its broker socket has closed.
  // The other browser may finish closing first, so buffer one greeting.
  let channelOpen = false;
  let detached = false;
  let early: { data: unknown } | undefined;
  function guarded(action: () => void) {
    if (closed) return;
    try {
      action();
    } catch {
      fail("Invalid or incompatible Duel. Reload both games and try again.");
    }
  }
  function startDirect() {
    guarded(() => {
      detached = true;
      send({ type: "ready", loadout, seed: seat === 0 ? seed : undefined });
      if (early) {
        receive(early.data);
        early = undefined;
      }
    });
  }
  session.addEventListener("channel-open", (event) => {
    if (closed || (event as CustomEvent).detail.kind !== "reliable") return;
    channelOpen = true;
    const socket = session.signaling;
    if (!socket || socket.readyState === WebSocket.CLOSED) return startDirect();
    socket.addEventListener("close", startDirect, { once: true });
    socket.close(1000, "peer-to-peer-ready");
  });
  session.addEventListener("reliable", (event) =>
    guarded(() => {
      const data = (event as CustomEvent).detail;
      if (detached) receive(data);
      else if (!early) early = { data };
      else throw Error("Unexpected message before setup completed");
    }),
  );
  session.addEventListener("channel-close", (event) => {
    if ((event as CustomEvent).detail.kind === "reliable")
      fail("Opponent disconnected. Start a new Duel to play again.");
  });
  session.addEventListener("statechange", (event) => {
    if ((event as CustomEvent).detail.state === "failed")
      fail(
        "Direct connection failed. Try another network or a new invitation.",
      );
  });
  session.addEventListener("signaling-closed", () => {
    if (!channelOpen) fail("Lost contact with moenarch.com before connecting.");
  });
  const setup = code === undefined ? session.host() : session.join(code);
  setup
    .then(() => {
      if (closed) return session.close();
      updates.room(session.displayCode);
    })
    .catch(() => {
      session.close();
      fail(
        code
          ? "Could not join. Check the code, room availability and connection."
          : "Could not create a Duel. Check your connection to moenarch.com.",
      );
    });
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
