import {
  completion,
  emptyProfile,
  profileStore,
  type Profile,
} from "./progression";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { connect, type Engine, type View } from "./engine";
import { Match } from "./Match";
import { Setup } from "./Setup";
import "./arena.css";
function App({ engine }: { engine: Engine }) {
  const [view, setView] = useState<View | null>(null);
  const [invite] = useState(
    () => new URLSearchParams(location.hash.slice(1)).get("duel") ?? "",
  );
  const [setup, configure] = useState(false);
  const [delay, pace] = useState(0);
  const [locked, lock] = useState(true);
  const [error, report] = useState("");

  const [store] = useState(() => profileStore(engine.storage));
  const [profile, setProfile] = useState(emptyProfile);
  const [warning, warn] = useState("");
  const career = {
    profile,
    temporary: !engine.storage,
    error: warning,
    update: (data: Profile) => {
      setProfile(store(data.results, data.name));
      warn("");
    },
  };
  function apply(action: () => View | null) {
    try {
      const result = action();
      if (result && !result.solo && (setup || result.actor !== view?.actor)) {
        lock(true);
      }
      if (!view || !result || result.winner !== null) {
        const award = result && completion(result);
        try {
          setProfile(store(award ? [award] : []));
          warn("");
        } catch {
          warn(
            "Progress unavailable. Your stored profile was left intact. Reload to retry.",
          );
        }
      }
      setView(result);
      configure(false);

      report("");
    } catch (e) {
      report(String(e));
    }
  }
  useEffect(() => {
    apply(engine.resume);
    if (invite) {
      configure(true);
      history.replaceState(null, "", location.pathname + location.search);
    }
  }, [engine]);
  function submit(index: number) {
    apply(() => engine.submit(index));
  }
  useEffect(() => {
    if (
      !view ||
      setup ||
      error ||
      view.auto === null ||
      (view.watch && !delay)
    ) {
      return;
    }
    const index = view.auto;
    const timer = setTimeout(
      () => submit(index),
      view.watch ? delay : view.stack.length ? 220 : 510,
    );
    return () => clearTimeout(timer);
  }, [view, setup, error, delay]);
  if (error) {
    return (
      <main className="setup">
        <h2>Could not update match</h2>
        <p role="alert">{error}</p>
        <button onClick={() => location.reload()}>Reload</button>
        <button
          onClick={() => {
            report("");
            configure(true);
          }}
        >
          New match
        </button>
      </main>
    );
  }
  if (!view || setup) {
    return (
      <Setup
        engine={engine}
        invite={invite}
        career={career}
        temporary={!engine.storage}
        validate={engine.validate}
        catalog={engine.catalog}
        start={(seats, solo, botSeed) => {
          pace(botSeed === undefined ? 0 : 350);
          apply(() =>
            engine.start(
              seats,
              solo,
              botSeed ?? crypto.getRandomValues(new Uint32Array(1))[0],
              botSeed !== undefined,
            ),
          );
        }}
        cancel={view ? () => configure(false) : undefined}
      />
    );
  }
  if (!view.watch && !view.solo && locked && view.winner === null) {
    return (
      <main className="setup">
        <h2>Pass to Seat {view.actor + 1}</h2>
        <button className="primary" onClick={() => lock(false)}>
          Reveal hand
        </button>
      </main>
    );
  }
  return (
    <Match
      career={career}
      delay={delay}
      pace={pace}
      storage={engine.storage}
      v={view}
      catalog={engine.matchCatalog}
      submit={submit}
      setup={() => configure(true)}
    />
  );
}
const root = createRoot(document.getElementById("root")!);
connect()
  .then((engine) => root.render(<App engine={engine} />))
  .catch((error) =>
    root.render(<p role="alert">Arena unavailable · {String(error)}</p>),
  );
