import { useCallback, useState } from "react";
import { brief } from "./brief";
import { Archive, Layers, Heart, Diamond, BookOpen } from "lucide-react";
import { Arena, Art, illustration, same } from "./Arena";
import type { Catalog, Hex, Intent, View } from "./engine";
type Pick = { card: number } | { pos: Hex; activation?: Intent };
type Props = {
  catalog: Catalog;
  v: View;
  submit: (i: number) => void;
  setup: () => void;
};
const equal = (a: Intent, b: Intent) => JSON.stringify(a) === JSON.stringify(b);
export function Match({ catalog, v, submit, setup }: Props) {
  const [pick, set] = useState<Pick>();
  const [mask, swap] = useState(0);
  const [pile, inspect] = useState<number>();
  const [help, guide] = useState(false);
  const [previous, remember] = useState(v);
  const [spatial, show3d] = useState(() => {
    const saved = localStorage.getItem("arcania.board");
    return saved
      ? saved === "3d"
      : !matchMedia("(prefers-reduced-motion: reduce)").matches;
  });
  const [unavailable, notice] = useState(false);
  const fallback = useCallback(() => {
    show3d(false);
    notice(true);
  }, []);
  if (previous !== v) {
    remember(v);
    set(undefined);
    swap(0);
  }
  const find = (action: Intent) =>
    v.choices.findIndex((c) => equal(c.intent, action));
  const opening = v.phase === "Mulligan";
  const viewer = v.seats[v.viewer];
  const index =
    previous === v && pick && "card" in pick ? pick.card : undefined;
  const pos = pick && "pos" in pick ? pick.pos : undefined;
  const card =
    index === undefined ? undefined : catalog.cards[v.hand[index].card];
  const entry = v.pieces.find((t) => pos && same(t.piece.pos, pos));
  const p = entry?.piece;
  const b = v.buildings.find((b) => pos && same(b.pos, pos));
  const selected = pick && "pos" in pick ? pick.activation : undefined;
  const options = v.choices
    .map((c, i) => ({ ...c, i }))
    .filter(({ intent }) => {
      if (selected) {
        return equal(selected, intent);
      }
      if (typeof intent === "string") {
        return false;
      }
      if (index !== undefined) {
        return "Play" in intent && intent.Play === index;
      }
      return (
        entry &&
        (("Move" in intent && intent.Move === entry.id) ||
          ("Attack" in intent && intent.Attack === entry.id))
      );
    });
  const activations = v.choices.flatMap<{ intent: Intent; name: string }>(
    ({ intent }, i) => {
      if (!entry || typeof intent === "string" || find(intent) !== i) {
        return [];
      }
      if ("Use" in intent && intent.Use[0] === entry.id) {
        return [
          {
            intent,
            name: catalog.cards[entry.piece.items[intent.Use[1]]].name,
          },
        ];
      }
      if ("Building" in intent && intent.Building === entry.id && b) {
        return [{ intent, name: catalog.cards[b.card].name }];
      }
      return [];
    },
  );
  const discard = index === undefined ? -1 : find({ Discard: index });
  function onHex(h: Hex) {
    const choice = options.find((c) => same(c.to, h));
    if (choice) {
      submit(choice.i);
      return;
    }
    set({ pos: h });
  }
  const next = find("Advance");
  const end = find("End");
  const pass = find("Pass");
  const top = v.stack.at(-1);
  function advance() {
    if (opening) {
      return (
        <button
          className="primary"
          onClick={() => submit(find({ Keep: mask }))}
        >
          {mask ? "Replace selected" : "Keep hand"}
        </button>
      );
    }
    if (pass >= 0) {
      return (
        <button className="primary" onClick={() => submit(pass)}>
          Pass priority
        </button>
      );
    }
    if (next >= 0) {
      return (
        <button className="primary" onClick={() => submit(next)}>
          {v.phase === "Movement" ? "Start attacks" : "Finish attacks"}
        </button>
      );
    }
    if (end >= 0) {
      return (
        <button className="primary" onClick={() => submit(end)}>
          End turn
        </button>
      );
    }
    return null;
  }
  function instruction() {
    if (v.winner !== null) {
      return "Match complete";
    }
    if (v.auto !== null) {
      return top ? "Resolving priority…" : "Opponent deciding…";
    }
    if (opening) {
      return "Choose up to three Cards to replace, or keep your hand.";
    }
    if (options.length) {
      return "Choose a highlighted Hex.";
    }
    if (index !== undefined) {
      return v.hand[index].reason;
    }
    if (top) {
      return "Respond above priority " + top.speed + " or pass.";
    }
    if (
      v.choices.some(
        (c) => typeof c.intent === "object" && "Discard" in c.intent,
      )
    ) {
      return "Select excess Cards to discard down to ten.";
    }
    if (p && p.owner === v.actor && !activations.length) {
      return p.ap === 0 ? "No AP left." : "No available action for this piece.";
    }
    switch (v.phase) {
      case "Movement":
        return "Select a piece to move or a Card to play. Starting attacks ends Movement.";
      case "Attack":
        return "Select an attacker. Proactive Cards wait for Card Play.";
      case "Card Play":
        return "Play Cards with remaining Mana or end your turn.";
      case "Mulligan":
        return "";
    }
  }
  return (
    <main className="match">
      <header>
        <h1>Arcania</h1>
        <div className="turn">
          Turn {v.seats[v.active].turns || 1} <span>✦</span> {v.phase}
        </div>
        <button
          aria-label={spatial ? "Switch to 2D" : "Switch to 3D"}
          onClick={() => {
            localStorage.setItem("arcania.board", spatial ? "2d" : "3d");
            notice(false);
            show3d(!spatial);
          }}
        >
          {spatial ? "2D" : "3D"}
        </button>
        <button onClick={() => guide(true)} aria-label="How to play">
          <BookOpen size={18} />
        </button>
        <button onClick={setup}>New match</button>
      </header>
      <aside className="roster">
        {v.seats.map((s, i) => (
          <section
            key={i}
            className={
              "seat team" + (i % 2) + (v.active === i ? " active" : "")
            }
          >
            <Art index={s.hero} />
            <div>
              <h3>{catalog.heroes[s.hero].name}</h3>
              <small>
                {v.solo ? ["You", "Opponent"][i] : "Seat " + (i + 1)} ·{" "}
                {s.piece.hp > 0 ? s.count + " Cards" : "Knockout"}
              </small>
              <div className="stats">
                <Heart />
                {Math.max(0, s.piece.hp)}
                {s.piece.shield > 0 && " +" + s.piece.shield}
                <Diamond />
                {s.mana}
                <Layers />
                {s.pile}
                <button
                  aria-label={
                    "Inspect discard pile for Seat " +
                    (i + 1) +
                    ", " +
                    s.discard.length +
                    " Cards"
                  }
                  title="Inspect discard pile"
                  onClick={() => inspect(i)}
                >
                  <Archive />
                  {s.discard.length}
                </button>
              </div>
            </div>
          </section>
        ))}
      </aside>
      <Arena
        spatial={spatial}
        onFail={fallback}
        catalog={catalog}
        v={v}
        selected={pos}
        targets={options.map((c) => c.to)}
        onHex={onHex}
      />
      <aside className="actions">
        {v.winner !== null ? (
          <>
            <h2>
              {v.solo
                ? ["Victory", "Defeat"][v.winner]
                : "Team " + (v.winner + 1) + " wins"}
            </h2>
            <button className="primary" onClick={setup}>
              Play again
            </button>
          </>
        ) : (
          <>
            <small>
              {v.solo
                ? ["Your turn", "Opponent’s turn"][v.active]
                : "Seat " + (v.actor + 1) + " to act"}
            </small>
            <h2>{top ? "Priority" : v.phase}</h2>
            {v.stack.map((s, i) => (
              <div className="queued" key={i}>
                Seat {s.owner + 1} · {s.name} · {s.speed} →{" "}
                {s.target.join(", ")}
              </div>
            ))}
            {card && (
              <div>
                <strong>{card.name}</strong>
                <p>{card.text}</p>
              </div>
            )}
            {entry && p && (
              <div>
                <strong>{entry.name}</strong>
                <p>
                  {p.attack} attack · {p.ranged ? "Range 2" : "Melee"} · {p.ap}/
                  {p.budget} AP
                  <br />
                  {p.hp}/{p.max} {p.unit === null ? "HP" : "Unit armor"}{" "}
                  {p.shield > 0 && " +" + p.shield + " shield"}{" "}
                  {p.attacked && " · Attacked"}
                  {p.rooted > 0 &&
                    " · Rooted for " + p.rooted + " Movement Phases"}
                </p>
                {p.markers.map((m, i) => (
                  <small key={i}>
                    Stat marker +{m.attack} attack · +{m.armor}{" "}
                    {p.unit === null ? "shield" : "Unit armor"} · +{m.maxAp} AP
                  </small>
                ))}
                {p.items.map((c, i) => (
                  <details key={i}>
                    <summary>{catalog.cards[c].name}</summary>
                    {catalog.cards[c].text}
                  </details>
                ))}
              </div>
            )}
            {b && (
              <p>
                {catalog.cards[b.card].name} · {catalog.cards[b.card].text}{" "}
                {b.used && "Activated"}
              </p>
            )}
            {v.drops
              .filter((d) => pos && same(d.pos, pos))
              .map((d, i) => (
                <p key={i}>Dropped · {catalog.cards[d.card].name}</p>
              ))}
            {activations.map((a) => (
              <button
                key={JSON.stringify(a.intent)}
                aria-pressed={!!selected && equal(a.intent, selected)}
                onClick={() => pos && set({ pos, activation: a.intent })}
              >
                Use {a.name}
              </button>
            ))}
            {unavailable && <small>3D unavailable · using 2D</small>}
            <div role="status">{instruction()}</div>
            {discard >= 0 && (
              <button onClick={() => submit(discard)}>
                Discard {card?.name}
              </button>
            )}
            {pick && !opening && (
              <button onClick={() => set(undefined)}>Clear selection</button>
            )}
            {v.auto === null && advance()}
            {v.recap && <small className="recap">{v.recap}</small>}
          </>
        )}
      </aside>
      <section className="hand" aria-label="Your hand">
        <div className="mana">
          <Diamond />
          <b>{viewer.mana}</b> Mana
        </div>
        <div className="cards">
          {v.hand.map(({ card: c, reason }, i) => {
            const data = catalog.cards[c];
            const legal = v.choices.some((x) => equal(x.intent, { Play: i }));
            const chosen = opening ? Boolean(mask & (1 << i)) : index === i;
            const toggle = mask ^ (1 << i);
            return (
              <button
                key={i}
                className={"card " + data.rarity}
                title={data.text + (legal ? "" : " · " + reason)}
                aria-pressed={chosen}
                onClick={() => {
                  if (opening && find({ Keep: toggle }) >= 0) {
                    swap(toggle);
                  }
                  set({ card: i });
                }}
              >
                <Art index={illustration(data)} />
                <b>{data.cost}</b>
                <strong>{data.name}</strong>
                <small>{opening && chosen ? "Replace" : data.kind.type}</small>
                <span className="effect">{brief(data)}</span>
                {legal && <span className="ready" />}
              </button>
            );
          })}
        </div>
      </section>
      {(pile !== undefined || help) && (
        <dialog
          ref={(d) => {
            if (d && !d.open) {
              d.showModal();
            }
          }}
          onCancel={() => {
            inspect(undefined);
            guide(false);
          }}
        >
          <button
            onClick={() => {
              inspect(undefined);
              guide(false);
            }}
          >
            Close
          </button>
          {pile !== undefined ? (
            <>
              <h2>Discard pile · {v.seats[pile].discard.length}</h2>
              {v.seats[pile].discard.map((c, i) => (
                <p key={i}>
                  <strong>{catalog.cards[c].name}</strong> ·{" "}
                  {catalog.cards[c].text}
                </p>
              ))}
            </>
          ) : (
            <>
              <h2>Defeat the opposing Heroes</h2>
              <p>
                Move one adjacent Hex per AP. Select a Card, then a highlighted
                Hex. Summon beside your Hero. New Units start with half AP
                rounded down. Occupy the central Mana Well for +1 Mana next
                turn.
              </p>
              <p>
                Each piece can attack once for 1 AP. Defenders in range counter
                even on a lethal hit. Melee attackers advance after defeating a
                Unit. Surviving Units refresh armor on their next turn.
              </p>
              <p>
                Cards with gold underlines have legal targets. Spend Mana during
                Movement or Card Play. Respond with a faster Spell or active
                Item before everyone passes. The top action resolves first.
                Unspent Mana lasts until your next turn.
              </p>
              <p>
                On pieces the lower number shows HP plus shield or Unit armor.
                The upper number shows AP. In each roster the heart, diamond and
                stack show Hero HP, Mana and draw pile.
              </p>
            </>
          )}
        </dialog>
      )}
    </main>
  );
}
