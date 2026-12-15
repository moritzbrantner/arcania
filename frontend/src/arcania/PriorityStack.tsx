import { useRef } from "react";
import { Layers, Maximize2 } from "lucide-react";
import { ability, brief } from "./brief";
import type { Catalog, View } from "./engine";
import "./priority.css";

export function PriorityStack({
  view,
  catalog,
}: {
  view: View;
  catalog: Catalog;
}) {
  const pending = [...view.stack].reverse();
  const current = pending[0].speed;
  const seat = (i: number) =>
    view.watch
      ? "Bot " + (i + 1)
      : view.solo
        ? ["You", "Opponent"][i]
        : "Seat " + (i + 1);
  const dialog = useRef<HTMLDialogElement>(null);
  const order = (
    <ol aria-label="Resolution order">
      {pending.map((effect, i) => (
        <li key={pending.length - i}>
          <span className="speed">{effect.speed}</span>
          <div>
            <small>
              {i === 0 ? "Next" : "Then"} · {seat(effect.owner)}
            </small>
            <b>{effect.name}</b>
            <span>
              → {effect.targetName ?? "Hex"} ({effect.target.join(", ")})
            </span>
            {effect.activation && (
              <div className="pending-text">{ability(effect.activation)}</div>
            )}
            {effect.card !== null && (
              <div className="pending-text">
                {brief(catalog.cards[effect.card])}
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
  return (
    <section
      className="priority"
      aria-label="Pending effects"
      aria-live="polite"
    >
      <button
        className="priority-title"
        aria-label="Inspect effect stack"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        <Layers size={15} aria-hidden /> Priority {current}
        <span>{seat(view.actor)}</span>
        <Maximize2 size={12} aria-hidden />
      </button>
      <div
        className="priority-bar"
        role="meter"
        aria-label="Current priority"
        aria-valuemin={0}
        aria-valuemax={catalog.maxPriority}
        aria-valuenow={current}
      >
        {Array.from({ length: catalog.maxPriority + 1 }, (_, speed) => (
          <span
            key={speed}
            aria-hidden
            data-level={
              speed === current
                ? "current"
                : speed > current
                  ? "higher"
                  : "lower"
            }
          >
            {speed}
          </span>
        ))}
      </div>
      {order}
      <dialog ref={dialog} aria-label="Effect stack">
        <button onClick={() => dialog.current?.close()}>Close</button>
        <h2>Effect stack</h2>
        <p>
          {seat(view.actor)} · Priority {current}
        </p>
        <p>
          Only higher priority responses can join the stack. When everyone
          passes, the top effect resolves first.
        </p>
        {order}
      </dialog>
    </section>
  );
}
