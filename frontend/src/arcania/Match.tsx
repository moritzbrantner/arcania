import { Rewards, type Career } from "./Profile";
import { goals, runeText } from "./progression";
import { useCallback, useState } from "react";
import { killBonus } from "./brief";
import { PriorityStack } from "./PriorityStack";
import { Hand } from "./Hand";
import { Archive, Layers, Heart, Diamond, BookOpen } from "lucide-react";
import { Arena, Art, same } from "./Arena";
import type { Catalog, Hex, Intent, View } from "./engine";
type Pick = { card: number; target?: Hex } | { pos: Hex; activation?: Intent };
type Props = {
  online?: boolean;
  career: Career;
  catalog: Catalog;
  storage: Storage | undefined;
  delay: number;
  pace: (delay: number) => void;
  v: View;
  submit: (i: number) => void;
  setup: () => void;
};
const equal = (a: Intent, b: Intent) => JSON.stringify(a) === JSON.stringify(b);
export function Match({
  online,
  career,
  catalog,
  v,
  submit,
  setup,
  storage,
  delay,
  pace,
}: Props) {
  const [pick, set] = useState<Pick>();
  const [mask, swap] = useState(0);
  const [pile, inspect] = useState<number>();
  const [help, guide] = useState(false);
  const [previous, remember] = useState(v);
  const [spatial, show3d] = useState(() => {
    const saved = storage?.getItem("arcania.board");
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
  const waiting = online && v.viewer !== v.actor;
  const opening = v.phase === "Mulligan";

  const index =
    previous === v && pick && "card" in pick ? pick.card : undefined;
  const pos = pick && "pos" in pick ? pick.pos : undefined;
  const card =
    index === undefined ? undefined : catalog.cards[v.hand[index].card];
  const entry = v.pieces.find((t) => pos && same(t.piece.pos, pos));
  const p = entry?.piece;
  const site = v.sites.find((s) => pos && same(s.pos, pos));
  const b = v.buildings.find((b) => pos && same(b.pos, pos));
  const selected = pick && "pos" in pick ? pick.activation : undefined;
  const choices = v.choices.map((c, i) => ({ ...c, i }));
  function plays(slot: number) {
    return choices.filter(
      ({ intent }) =>
        typeof intent === "object" && "Play" in intent && intent.Play === slot,
    );
  }
  const options =
    index !== undefined
      ? plays(index)
      : choices.filter(({ intent }) => {
          if (selected) {
            return equal(selected, intent);
          }
          if (typeof intent === "string") {
            return false;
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
  const destinations = options.filter(
    (c, i) => options.findIndex((o) => same(o.to, c.to)) === i,
  );
  const target = pick && "card" in pick ? pick.target : undefined;
  const alternatives = target ? options.filter((c) => same(c.to, target)) : [];
  function playAt(slot: number, h?: Hex) {
    const matches = plays(slot).filter(({ to }) => h && same(to, h));
    if (matches.length === 1) submit(matches[0].i);
    else if (matches.length > 1) set({ card: slot, target: h });
    else set(undefined);
  }
  function onHex(h: Hex) {
    if (index !== undefined && destinations.some((c) => same(c.to, h))) {
      playAt(index, h);
      return;
    }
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
    if (v.watch)
      return `Seed ${v.seed} · Action ${v.commands} · ${delay ? "Playing" : "Paused"}`;
    if (waiting) return "Waiting for your opponent…";
    if (v.auto !== null) {
      return top ? "Resolving priority…" : "Opponent deciding…";
    }
    if (opening) {
      return "First game? Keep your hand. Or select up to three Cards to replace.";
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
        <div className="turn">
          Turn {v.seats[v.active].turns || 1} <span>✦</span> {v.phase}
        </div>
        <button
          aria-label={spatial ? "Switch to 2D" : "Switch to 3D"}
          onClick={() => {
            storage?.setItem("arcania.board", spatial ? "2d" : "3d");
            notice(false);
            show3d(!spatial);
          }}
        >
          {spatial ? "2D" : "3D"}
        </button>
        <button onClick={() => guide(true)} aria-label="How to play">
          <BookOpen size={18} />
        </button>
        <button onClick={setup}>{online ? "Leave Duel" : "New match"}</button>
      </header>
      {[false, true].map((friendly) => (
        <aside
          key={String(friendly)}
          className={"roster " + (friendly ? "allies" : "rivals")}
        >
          {v.seats.map(
            (s, i) =>
              (i % 2 === v.viewer % 2) === friendly && (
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
                      {online
                        ? i === v.viewer
                          ? "You"
                          : "Opponent"
                        : v.watch
                          ? "Bot " + (i + 1)
                          : v.solo
                            ? ["You", "Opponent"][i]
                            : "Seat " + (i + 1)}{" "}
                      · {s.piece.hp > 0 ? s.count + " Cards" : "Knockout"}
                    </small>
                    <div className="stats">
                      <Heart />
                      {Math.max(0, s.piece.hp)}
                      {s.piece.shield > 0 && " +" + s.piece.shield}
                      <Diamond />
                      {s.mana}
                      {s.wellBonus > 0 && (
                        <span
                          className="income"
                          title={`+${s.wellBonus} Mana next turn if held`}
                        >
                          +{s.wellBonus}
                        </span>
                      )}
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
              ),
          )}
        </aside>
      ))}
      <div className="playfield">
        <Arena
          spatial={spatial}
          onFail={fallback}
          catalog={catalog}
          v={v}
          selected={pos}
          targets={destinations.map((c) => c.to)}
          onHex={onHex}
        />
      </div>
      <aside className="actions">
        {v.winner !== null ? (
          <>
            <h2>
              {online
                ? v.viewer === v.winner
                  ? "Victory"
                  : "Defeat"
                : v.watch
                  ? "Bot " + (v.winner + 1) + " wins"
                  : v.solo
                    ? ["Victory", "Defeat"][v.winner]
                    : "Team " + (v.winner + 1) + " wins"}
            </h2>
            <Rewards career={career} catalog={catalog} v={v} />
            {v.watch && (
              <p>
                Seed {v.seed} · {v.commands} actions ·{" "}
                {v.seats.reduce((n, s) => n + s.turns, 0)} turns
              </p>
            )}
            <button className="primary" onClick={setup}>
              Play again
            </button>
          </>
        ) : (
          <>
            {top ? (
              <PriorityStack view={v} catalog={catalog} />
            ) : (
              <>
                <small>
                  {online
                    ? waiting
                      ? "Opponent to act"
                      : "You to act"
                    : v.watch
                      ? "Bot " + (v.actor + 1) + " to act"
                      : v.solo
                        ? ["Your turn", "Opponent’s turn"][v.active]
                        : "Seat " + (v.actor + 1) + " to act"}
                </small>
                <h2>{v.phase}</h2>
              </>
            )}
            {card && (
              <div>
                <strong>{card.name}</strong>
                {index !== undefined && destinations.length > 0 && (
                  <div
                    className="target-list"
                    role="group"
                    aria-label="Play options"
                  >
                    {destinations.map(({ to }) => {
                      const name = v.pieces.find((t) =>
                        same(t.piece.pos, to),
                      )?.name;
                      return (
                        <button
                          key={to.join()}
                          onClick={() => playAt(index, to)}
                        >
                          {name ?? "Hex"} {to.join(", ")}
                        </button>
                      );
                    })}
                  </div>
                )}
                <p>{card.text}</p>
                {card.kind.type === "unit" && card.kind.muster && (
                  <small>
                    The countdown advances at the start of your turns. Keep the
                    marked Hex clear.
                  </small>
                )}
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
                {p.unit === null && (
                  <small>
                    {killBonus(catalog.heroes[v.seats[p.owner].hero])}
                  </small>
                )}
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
            {site && (
              <p>
                <strong>{catalog.cards[site.card].name}</strong>
                <br />
                Seat {site.owner + 1} · {site.turns} turn
                {site.turns === 1 ? "" : "s"} until arrival.{" "}
                {entry
                  ? "Blocked if this piece stays."
                  : site.owner % 2 === v.viewer % 2
                    ? "Keep this Hex clear until arrival."
                    : "Occupy this Hex to block arrival."}
              </p>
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
            {v.watch && (
              <div className="playback">
                <button onClick={() => pace(delay ? 0 : 350)}>
                  {delay ? "Pause" : "Resume"}
                </button>
                <button
                  aria-pressed={delay === 45}
                  onClick={() => pace(delay === 45 ? 350 : 45)}
                >
                  Fast
                </button>
                <button
                  disabled={delay !== 0 || v.auto === null}
                  onClick={() => {
                    if (v.auto !== null) submit(v.auto);
                  }}
                >
                  Step
                </button>
              </div>
            )}
            {!waiting && !v.watch && v.auto === null && advance()}
            {v.recap && <small className="recap">{v.recap}</small>}
          </>
        )}
      </aside>
      {target && index !== undefined && (
        <dialog
          className="target-menu"
          aria-label="Choose an action"
          onClose={() => set({ card: index })}
          ref={(node) => {
            if (!node || node.open) return;
            node.showModal();
            const tile = document
              .querySelector(
                `[data-hex="${v.hexes.findIndex((h) => same(h, target))}"]`,
              )
              ?.getBoundingClientRect();
            if (tile) {
              node.style.left =
                Math.max(
                  8,
                  Math.min(innerWidth - node.offsetWidth - 8, tile.right + 4),
                ) + "px";
              node.style.top =
                Math.max(
                  8,
                  Math.min(innerHeight - node.offsetHeight - 8, tile.top),
                ) + "px";
            }
          }}
        >
          <strong>{card?.name}</strong>
          {alternatives.map(({ label, i }, j) => (
            <button key={i} onClick={() => submit(i)}>
              {label ?? "Play option " + (j + 1)}
            </button>
          ))}
          <button onClick={(e) => e.currentTarget.closest("dialog")?.close()}>
            Cancel
          </button>
        </dialog>
      )}
      <Hand
        drop={playAt}
        catalog={catalog}
        view={v}
        canSwap={(i) => find({ Keep: mask ^ (1 << i) }) >= 0}
        chosen={(i) => (opening ? Boolean(mask & (1 << i)) : index === i)}
        choose={(i) => {
          const toggle = mask ^ (1 << i);
          if (opening && find({ Keep: toggle }) >= 0) {
            swap(toggle);
          }
          set({ card: i });
        }}
      />
      {(pile !== undefined || help) && (
        <dialog
          ref={(d) => {
            if (d && !d.open) {
              d.showModal();
            }
          }}
          onClose={() => {
            inspect(undefined);
            guide(false);
          }}
        >
          <button onClick={(e) => e.currentTarget.closest("dialog")?.close()}>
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
              {v.solo && v.id && (
                <p>
                  Hero goal · {goals[v.seats[0].hero].text}{" "}
                  {goals[v.seats[0].hero].met(v.stats) ? "✓" : ""}
                </p>
              )}
              {v.seats.map(
                (s, i) =>
                  s.rune && (
                    <p key={i}>
                      Seat {i + 1} · {s.rune.id} · {runeText(s.rune)} (personal
                      turns)
                    </p>
                  ),
              )}
              {!storage && (
                <p>
                  Temporary match · Reloading or closing this view clears your
                  progress.
                </p>
              )}
              <p>
                Move one adjacent Hex per AP. Save 1 AP to attack. Starting
                attacks ends Movement, even if nobody is in range. Select a
                Card, then a highlighted Hex, or drag a Card directly onto a
                gold Hex. Summon beside your Hero. New Units start with half AP
                rounded down. Each Mana Well occupied by your Hero or Unit adds
                1 Mana at the start of your turn. The blue plus shows the bonus
                if you hold those Wells. Leaving a Well gives up its bonus.
              </p>
              <p>
                Each piece can attack once for 1 AP. Defenders in range counter
                even on a lethal hit. Melee attackers advance after defeating a
                Unit. Surviving Units refresh armor on their next turn.
              </p>
              <p>
                Gold-topped Cards have legal targets. Grey Cards are
                unavailable. Inspect one to see why. Hover, focus or hold a Card
                to read it. Spend Mana during Movement or Card Play. Respond
                with a faster Spell or active Item before everyone passes. The
                top effect resolves first. The gold bar marks its priority. Only
                higher numbers can respond. Save Mana for responses during the
                opposing turn. At the start of your turn, Mana resets to 3 plus
                your Well bonus. End your turn with at most ten Cards.
              </p>
              {v.version >= 5 && (
                <p>
                  Muster requires the printed number of open neighboring Hexes
                  when played. The hourglass counts down at the start of your
                  turns. If any piece occupies the site at zero, discard the
                  Unit. Otherwise it arrives with half AP. Arrival effects
                  happen once, beside the new Unit. Rooted prevents voluntary
                  movement only.
                </p>
              )}
              {v.version >= 2 && (
                <p>
                  Occupy War Foundry with your Hero or Unit to summon beside it.
                  Moving off removes this summon location. It does not extend
                  Building placement.
                </p>
              )}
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
