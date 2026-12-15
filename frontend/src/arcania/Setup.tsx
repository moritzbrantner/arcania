import { Online } from "./Online";
import { ProfileButton, type Career } from "./Profile";
import { progress, goals, requirement, runeText } from "./progression";
import { useState } from "react";
import { killBonus } from "./brief";
import { Art } from "./Arena";
import type { Catalog, Loadout, Engine } from "./engine";
export function Setup({
  engine,
  invite,
  career,
  catalog,
  temporary,
  start,
  cancel,
  validate,
}: {
  engine: Engine;
  invite: string;
  career: Career;
  catalog: Catalog;
  temporary: boolean;
  validate: (counts: number[]) => string | undefined;
  start: (seats: Loadout[], solo: boolean, botSeed?: number) => void;
  cancel?: () => void;
}) {
  const [mode, setMode] = useState(invite ? "Online" : "Solo");
  const online = mode === "Online";
  const [code, setCode] = useState(invite);
  const [request, connect] = useState<{ loadout: Loadout; code?: string }>();
  const watch = mode === "Bots";
  const [seed, setSeed] = useState("42");
  const valid = /^\d+$/.test(seed) && Number(seed) <= 0xffffffff;
  const [editing, edit] = useState<number>();
  const [seats, setSeats] = useState<Loadout[]>(
    [0, 1, 6, 3].map((hero) => ({ hero, deck: hero })),
  );
  const players = seats.slice(0, online ? 1 : mode === "2v2" ? 4 : 2);
  const { profile } = career;
  const locked = (seat: Loadout, id: string) =>
    mode === "Solo" ? requirement(profile, seat.hero, id) : "";
  if (request)
    return (
      <Online
        request={request}
        engine={engine}
        career={career}
        leave={() => connect(undefined)}
      />
    );
  return (
    <main className="setup">
      <h1>Arcania</h1>
      <ProfileButton
        career={career}
        catalog={catalog}
        initial={seats[0].hero}
      />
      <div className="modes">
        {[
          "Solo",
          ...(location.protocol === "https:" ||
          location.hostname === "127.0.0.1" ||
          location.hostname === "localhost"
            ? ["Online"]
            : []),
          "Duel",
          "2v2",
          "Bots",
        ].map((m) => (
          <button
            key={m}
            aria-pressed={mode === m}
            onClick={() => {
              if (m === "Solo")
                setSeats(
                  seats.map((s) =>
                    s.rune && requirement(profile, s.hero, s.rune)
                      ? { ...s, rune: undefined }
                      : s,
                  ),
                );
              setMode(m);
            }}
          >
            {m}
          </button>
        ))}
      </div>
      {online ? (
        <p>
          Choose your loadout, then invite a friend or join with their code.
          <br />
          moenarch.com introduces you. Your browsers play directly, without a
          relay.
          <br />
          Play with someone you trust. Leaving ends the match.
        </p>
      ) : watch ? (
        <label className="seed">
          Bot Duel · Seed{" "}
          <input
            aria-label="Seed"
            inputMode="numeric"
            value={seed}
            onChange={(e) => setSeed(e.target.value)}
          />
          <small>
            {valid
              ? "Use the same seed and loadouts to repeat a Duel."
              : "Choose a whole number from 0 to 4294967295."}
          </small>
        </label>
      ) : (
        <p>
          {mode === "Solo"
            ? "Face the computer."
            : "Pass this device between players."}{" "}
          {mode === "2v2"
            ? "Defeat both opposing Heroes."
            : "Defeat the opposing Hero."}
          <br />
          Spend action points (AP) to move and attack. Spend Mana to play Cards.
        </p>
      )}
      {temporary && (
        <small>
          Temporary match · Reloading or closing this view clears your progress.
        </small>
      )}
      <div className="loadouts">
        {players.map((s, i) => {
          const hero = catalog.heroes[s.hero];
          const rune = catalog.runes.find((r) => r.id === s.rune);
          function change(edit: Partial<Loadout>) {
            setSeats(
              seats.map((old, j) => (j === i ? { ...old, ...edit } : old)),
            );
          }
          return (
            <section className={"team" + (i % 2)} key={i}>
              <strong>
                {online
                  ? "You"
                  : mode === "Solo"
                    ? ["You", "Opponent"][i]
                    : (watch ? "Bot " : "Seat ") + (i + 1)}
              </strong>
              <Art index={s.hero} />
              <select
                aria-label={"Seat " + (i + 1) + " Hero"}
                value={s.hero}
                onChange={(e) =>
                  change({ hero: Number(e.target.value), rune: undefined })
                }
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
                {hero.kill_mana > 0 && (
                  <span className="passive">{killBonus(hero)}</span>
                )}
              </small>
              <select
                aria-label={"Seat " + (i + 1) + " deck"}
                value={s.deck}
                onChange={(e) =>
                  setSeats(
                    seats.map((old, j) =>
                      j === i
                        ? {
                            hero: old.hero,
                            rune: old.rune,
                            deck: Number(e.target.value),
                          }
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
              <select
                aria-label={"Seat " + (i + 1) + " Rune"}
                value={s.rune ?? ""}
                onChange={(e) => change({ rune: e.target.value || undefined })}
              >
                <option value="">Steady · No Rune</option>
                {catalog.runes.map((r) => {
                  const reason = locked(s, r.id);
                  return (
                    <option value={r.id} key={r.id} disabled={!!reason}>
                      {r.id} · {reason || runeText(r)}
                    </option>
                  );
                })}
              </select>
              <small className="rune-note">
                {rune ? runeText(rune) : "Standard Mana and AP"}
              </small>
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
      <small className="goal">
        {mode === "Solo"
          ? catalog.heroes[seats[0].hero].name +
            " · Mastery " +
            progress(profile, seats[0].hero).level +
            " · " +
            goals[seats[0].hero].text
          : "Practice · All Runes available · No XP"}
      </small>
      {online ? (
        <div className="connect-duel">
          <button
            className="primary"
            onClick={() => connect({ loadout: seats[0] })}
          >
            Create Duel
          </button>
          <input
            aria-label="Invite code"
            autoComplete="off"
            maxLength={14}
            placeholder="XXXX-XXXX-XXXX"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().trim())}
          />
          <button
            disabled={!/^[A-Z0-9]{4}-?[A-Z0-9]{4}-?[A-Z0-9]{4}$/i.test(code)}
            onClick={() => connect({ loadout: seats[0], code })}
          >
            Join Duel
          </button>
        </div>
      ) : (
        <button
          className="primary"
          disabled={
            (watch && !valid) ||
            players.some((s) => s.rune && locked(s, s.rune))
          }
          onClick={() =>
            start(players, mode === "Solo", watch ? Number(seed) : undefined)
          }
        >
          {cancel
            ? "Replace saved match"
            : watch
              ? "Watch Duel"
              : "Start match"}
        </button>
      )}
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
  const [included, showIncluded] = useState(false);
  const [cost, setCost] = useState("");
  const issue = validate(counts);
  const visible = catalog.cards.flatMap((c, i) => {
    if (
      (included && !counts[i]) ||
      (cost && c.cost !== Number(cost)) ||
      ![c.name, c.kind.type, c.rarity, c.text]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    )
      return [];
    return [{ c, i }];
  });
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
          placeholder="Name, type or effect"
          value={search}
          onChange={(e) => filter(e.target.value)}
        />
        <div className="deck-filters">
          <select
            aria-label="Mana cost"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
          >
            <option value="">All costs</option>
            {[...new Set(catalog.cards.map((c) => c.cost))]
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  {n} Mana
                </option>
              ))}
          </select>
          <button
            aria-pressed={included}
            onClick={() => showIncluded(!included)}
          >
            In deck
          </button>
        </div>
        <small role="status">{issue ?? "Legal deck recipe"}</small>
      </div>
      {visible.length === 0 && <p>No Cards match these filters.</p>}
      {visible.map(({ c, i }) => {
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
