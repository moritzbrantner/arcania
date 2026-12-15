import { createPortal } from "react-dom";
import { useState } from "react";
import type { Catalog, View } from "./engine";
import {
  accountXP,
  completion,
  goals,
  masteryXP,
  parseProfile,
  progress,
  requirement,
  runeText,
  type Profile,
} from "./progression";
import "./profile.css";

export type Career = {
  profile: Profile;
  temporary: boolean;
  error: string;
  update: (data: Profile) => void;
};
function Track({ profile, hero }: { profile: Profile; hero?: number }) {
  const p = progress(profile, hero);
  return (
    <div className="track">
      <strong>
        {hero === undefined ? "Profile level" : "Mastery"} {p.level}
      </strong>{" "}
      · {p.into} / {p.required} XP
      <progress value={p.into} max={p.required} />
      <small>
        {p.games} completed · {p.wins} wins
        {hero !== undefined && " · " + p.goals + " goals achieved"}
      </small>
    </div>
  );
}
export function ProfileButton({
  career,
  catalog,
  initial,
}: {
  career: Career;
  catalog: Catalog;
  initial: number;
}) {
  const { profile, update } = career;
  const [hero, choose] = useState(initial);
  const [open, show] = useState(false);
  const [name, rename] = useState(profile.name);
  const [data, paste] = useState("");
  const [message, notify] = useState("");
  function restore() {
    try {
      const backup = parseProfile(data);
      update(backup);
      rename(backup.name);
      paste("");
      notify("Profile merged.");
    } catch {
      notify("Could not import. Check the backup and available storage.");
    }
  }
  return (
    <>
      <button
        onClick={() => {
          notify("");
          paste("");
          choose(initial);
          rename(profile.name);
          show(true);
        }}
      >
        Profile · {profile.name} · Lv {progress(profile).level}
      </button>
      {career.error && <small role="alert">{career.error}</small>}
      {open &&
        createPortal(
          <dialog
            aria-label="Local profile"
            className="career"
            ref={(d) => {
              if (d && !d.open) d.showModal();
            }}
            onClose={() => show(false)}
          >
            <button
              className="dismiss"
              onClick={(e) => e.currentTarget.closest("dialog")?.close()}
            >
              Close
            </button>
            <h2>Local profile</h2>
            <small>
              {career.temporary
                ? "Temporary · Copy a backup before leaving."
                : "Saved in this browser on this device."}
            </small>
            <div className="rename">
              <input
                aria-label="Display name"
                value={name}
                onChange={(e) => rename(e.target.value)}
                maxLength={24}
              />
              <button
                disabled={!name.trim()}
                onClick={() => {
                  try {
                    update({ ...profile, name: name.trim() });
                    rename(name.trim());
                    notify("Name saved.");
                  } catch {
                    notify("Could not save your name.");
                  }
                }}
              >
                Rename
              </button>
            </div>
            <Track profile={profile} />
            <p>
              Finish a Solo match for 100 profile XP and 100 Hero mastery XP. A
              win adds 50 profile XP. Complete the Hero goal for 50 extra
              mastery XP, even in defeat.
            </p>
            <select
              aria-label="Hero mastery"
              value={hero}
              onChange={(e) => choose(Number(e.target.value))}
            >
              {catalog.heroes.map((h, i) => (
                <option key={i} value={i}>
                  {h.name} · {progress(profile, i).level}
                </option>
              ))}
            </select>
            <Track profile={profile} hero={hero} />
            <p>
              <strong>Hero goal</strong> · {goals[hero].text} in one match.
            </p>
            <h3>Runes for {catalog.heroes[hero].name}</h3>
            <p>
              Choose one Rune or keep Steady. Each shifts one Mana or Hero AP
              between your own turns. T1 is your first turn.
            </p>
            {catalog.runes.map((r) => (
              <div className="rune-row" key={r.id}>
                <div>
                  <strong>{r.id}</strong>
                  <small>{runeText(r)}</small>
                </div>
                <span>{requirement(profile, hero, r.id) || "Ready"}</span>
              </div>
            ))}
            <details>
              <summary>Back up or restore</summary>
              <p>
                Copy this text somewhere safe. Restoring adopts the backup name
                and adds missing matches. Your current match stays separate.
              </p>
              <textarea
                aria-label="Profile backup"
                readOnly
                value={JSON.stringify(profile)}
                onFocus={(e) => e.currentTarget.select()}
              />
              <textarea
                aria-label="Restore profile"
                placeholder="Paste backup here"
                value={data}
                onChange={(e) => paste(e.target.value)}
              />
              <button disabled={!data} onClick={restore}>
                Merge backup
              </button>
            </details>
            <small role="status">{message}</small>
          </dialog>,
          document.body,
        )}
    </>
  );
}
export function Rewards({
  career,
  catalog,
  v,
}: {
  career: Career;
  catalog: Catalog;
  v: View;
}) {
  const award = completion(v);
  if (!award) return null;
  const { profile } = career;
  const before = {
    ...profile,
    results: profile.results.filter((r) => r.id !== award.id),
  };
  const unlocked = catalog.runes.filter(
    (r) =>
      requirement(before, award.hero, r.id) &&
      !requirement(profile, award.hero, r.id),
  );
  return (
    <div className="rewards">
      {!career.error && (
        <>
          <strong>
            +{accountXP(award)} profile XP · +{masteryXP(award)} mastery XP
          </strong>
          <small>
            {award.goal ? "Goal achieved" : "Goal missed"} ·{" "}
            {goals[award.hero].text}
          </small>
          {unlocked.length > 0 && (
            <small>Unlocked · {unlocked.map((r) => r.id).join(", ")}</small>
          )}
        </>
      )}
      <ProfileButton career={career} catalog={catalog} initial={award.hero} />
    </div>
  );
}
