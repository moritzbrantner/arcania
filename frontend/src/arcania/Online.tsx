import { useEffect, useState } from "react";
import type { Engine, Loadout, View } from "./engine";
import { Match } from "./Match";
import type { Career } from "./Profile";
import { connectDuel } from "./duel";

export function Online({
  engine,
  career,
  request,
  leave,
}: {
  engine: Engine;
  career: Career;
  request: { loadout: Loadout; code?: string };
  leave: () => void;
}) {
  const [room, setRoom] = useState("");
  const [view, render] = useState<View>();
  const [error, report] = useState("");
  const [copied, mark] = useState("");
  const [duel, attach] = useState<ReturnType<typeof connectDuel>>();
  useEffect(() => {
    const connection = connectDuel(engine, request.loadout, request.code, {
      room: setRoom,
      render,
      error: report,
    });
    attach(connection);
    return connection.close;
  }, [engine, request]);
  useEffect(() => {
    if (!view || view.auto === null || error) return;
    const index = view.auto;
    const timer = setTimeout(() => duel?.submit(view.commands, index), 220);
    return () => clearTimeout(timer);
  }, [view, duel, error]);
  if (error)
    return (
      <main className="setup">
        <h2>Duel ended</h2>
        <p role="alert">{error}</p>
        <button onClick={leave}>Back to setup</button>
      </main>
    );
  if (view && duel)
    return (
      <Match
        online
        career={career}
        v={view}
        catalog={engine.catalog}
        storage={engine.storage}
        delay={0}
        pace={() => {}}
        setup={leave}
        submit={(index) => duel.submit(view.commands, index)}
      />
    );
  const link = new URL(location.href);
  link.hash = "duel=" + room;
  return (
    <main className="setup">
      <h1>Online Duel</h1>
      {room && !request.code ? (
        <>
          <p>Share this code with one friend. Keep this tab open.</p>
          <h2 aria-label="Duel code">{room}</h2>
          <input
            className="invite"
            aria-label="Invitation link"
            readOnly
            value={link.href}
            onFocus={(e) => e.target.select()}
          />
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link.href);
                mark("Link copied");
              } catch {
                mark("Select the link and copy it manually.");
              }
            }}
          >
            Copy invite link
          </button>
          <small role="status">{copied || "Waiting for your opponent…"}</small>
        </>
      ) : (
        <p role="status">
          {room ? "Connecting to opponent…" : "Contacting moenarch.com…"}
        </p>
      )}
      <button onClick={leave}>Cancel</button>
    </main>
  );
}
