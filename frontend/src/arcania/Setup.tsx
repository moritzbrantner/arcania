import { useState } from "react";
import { Art } from "./Arena";
import type { Catalog, Loadout } from "./engine";
export function Setup({
  catalog,
  temporary,
  start,
  cancel,
  validate,
}: {
  catalog: Catalog;
  temporary: boolean;
  validate: (counts: number[]) => string | undefined;
  start: (seats: Loadout[], solo: boolean) => void;
  cancel?: () => void;
}) {
  const [mode, setMode] = useState("Solo");
  const [editing, edit] = useState<number>();
  const [seats, setSeats] = useState<Loadout[]>(
    [0, 1, 6, 3].map((hero) => ({ hero, deck: hero })),
  );
  const players = seats.slice(0, mode === "2v2" ? 4 : 2);
  return (
    <main className="setup">
      <h1>Arcania</h1>
      <div className="modes">
        {["Solo", "Duel", "2v2"].map((m) => (
          <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
            {m}
          </button>
        ))}
      </div>
      <p>
        {mode === "Solo"
          ? "Face a computer opponent"
          : "Pass this device between players"}
      </p>
      {temporary && (
        <small>
          Temporary match · Reloading or closing this view clears your progress.
        </small>
      )}
      <div className="loadouts">
        {players.map((s, i) => {
          const hero = catalog.heroes[s.hero];
          function change(edit: Partial<Loadout>) {
            setSeats(
              seats.map((old, j) => (j === i ? { ...old, ...edit } : old)),
            );
          }
          return (
            <section className={"team" + (i % 2)} key={i}>
              <strong>
                {mode === "Solo" ? ["You", "Opponent"][i] : "Seat " + (i + 1)}
              </strong>
              <Art index={s.hero} />
              <select
                aria-label={"Seat " + (i + 1) + " Hero"}
                value={s.hero}
                onChange={(e) => change({ hero: Number(e.target.value) })}
              >
                {catalog.heroes.map((h, k) => (
                  <option value={k} key={h.name}>
                    {h.name}
                  </option>
                ))}
              </select>
              <small>
                {hero.hp} HP · {hero.attack} attack · {hero.ap} AP
                <br />
                {hero.ranged ? "Ranged · 2 Hexes" : "Melee"}{" "}
                {hero.kill_mana > 0 && " · +1 Mana per Unit kill"}
              </small>
              <select
                aria-label={"Seat " + (i + 1) + " deck"}
                value={s.deck}
                onChange={(e) =>
                  setSeats(
                    seats.map((old, j) =>
                      j === i
                        ? { hero: old.hero, deck: Number(e.target.value) }
                        : old,
                    ),
                  )
                }
              >
                {catalog.decks.map((d, k) => (
                  <option value={k} key={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>
              <button onClick={() => edit(i)}>
                {s.counts ? "Edit custom deck" : "Inspect deck"}
              </button>
              {editing === i && (
                <Deck
                  initial={s.counts ?? catalog.decks[s.deck].counts}
                  catalog={catalog}
                  validate={validate}
                  close={() => edit(undefined)}
                  save={(counts) => {
                    change({ counts });
                    edit(undefined);
                  }}
                />
              )}
            </section>
          );
        })}
      </div>
      <button
        className="primary"
        onClick={() => start(players, mode === "Solo")}
      >
        {cancel ? "Replace saved match" : "Start match"}
      </button>
      {cancel && <button onClick={cancel}>Resume match</button>}
    </main>
  );
}
function Deck({
  catalog,
  initial,
  validate,
  save,
  close,
}: {
  catalog: Catalog;
  initial: number[];
  validate: (counts: number[]) => string | undefined;
  save: (counts: number[]) => void;
  close: () => void;
}) {
  const [counts, setCounts] = useState(initial);
  const [search, filter] = useState("");
  const issue = validate(counts);
  return (
    <dialog
      className="editor"
      ref={(d) => {
        if (d && !d.open) {
          d.showModal();
        }
      }}
      onCancel={close}
    >
      <div>
        <button onClick={close}>Cancel</button>
        <button disabled={!!issue} onClick={() => save(counts)}>
          Use deck
        </button>
        <h2>{counts.reduce((sum, n) => sum + n, 0)} Cards</h2>
        <input
          type="search"
          aria-label="Filter Cards"
          placeholder="Filter by name or type"
          value={search}
          onChange={(e) => filter(e.target.value)}
        />
        <small role="status">{issue ?? "Legal deck recipe"}</small>
      </div>
      {catalog.cards.map((c, i) => {
        if (
          !(c.name + " " + c.kind.type)
            .toLowerCase()
            .includes(search.toLowerCase())
        ) {
          return null;
        }
        return (
          <label key={c.id}>
            <span>
              <strong>{c.name}</strong> · {c.cost} Mana · {c.rarity}{" "}
              {c.kind.type}
              <small>{c.text}</small>
            </span>
            <input
              type="number"
              min={0}
              aria-label={c.name + " copies"}
              value={counts[i]}
              onChange={(e) => {
                const n = e.target.valueAsNumber;
                if (Number.isSafeInteger(n) && n >= 0 && n <= 0xffffffff) {
                  setCounts(counts.map((old, j) => (i === j ? n : old)));
                }
              }}
            />
          </label>
        );
      })}
    </dialog>
  );
}
