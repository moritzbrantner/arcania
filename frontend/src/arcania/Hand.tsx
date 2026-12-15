import { useRef, useLayoutEffect, useState, type CSSProperties } from "react";
import { useCardDrag } from "./useCardDrag";
import { Art, illustration } from "./Arena";
import type { Catalog, Hex, View } from "./engine";
import { brief } from "./brief";
import "./hand.css";

type Props = {
  catalog: Catalog;
  view: View;
  canSwap: (index: number) => boolean;
  chosen: (index: number) => boolean;
  drop: (index: number, target?: Hex) => void;
  choose: (index: number) => void;
};

export function Hand({ catalog, view, chosen, choose, drop, canSwap }: Props) {
  const [hover, setHover] = useState<number>();
  const [focus, setFocus] = useState<number>();
  const pointer = useCardDrag(
    view,
    (i) => {
      setHover(undefined);
      setFocus(undefined);
      choose(i);
    },
    drop,
  );
  const { drag } = pointer;
  const moving = drag && catalog.cards[view.hand[drag.index].card];
  const active = drag ? undefined : (hover ?? focus);
  const count = view.hand.length;
  const mid = (count - 1) / 2;
  const hand = useRef<HTMLElement>(null);
  const raisedSlot = useRef<HTMLButtonElement>(null);

  // On narrow screens the only legal response can be outside the visible fan.
  useLayoutEffect(() => {
    const strip = hand.current;
    if (!strip || !view.stack.length) return;
    const responses = [
      ...strip.querySelectorAll<HTMLElement>('.slot[data-available="true"]'),
    ];
    const bounds = strip.getBoundingClientRect();
    if (
      !responses.some((slot) => {
        const box = slot.getBoundingClientRect();
        return box.left >= bounds.left && box.right <= bounds.right;
      })
    )
      responses[0]?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [view]);

  // The slot stays stationary as neighboring Cards move. Keep the right edge
  // clear. At the left boundary, move the remaining fan to make room.
  useLayoutEffect(() => {
    const strip = hand.current;
    const slot = raisedSlot.current;
    const face = slot?.firstElementChild;
    if (!strip || !slot || !face) {
      return;
    }
    const align = () => {
      const { left, right } = strip.getBoundingClientRect();
      const box = slot.getBoundingClientRect();
      const width = face.clientWidth + 2;
      const preferred = box.right - width + 10;
      const x = Math.min(right - width - 5, Math.max(left + 5, preferred));
      strip.style.setProperty("--clearance", Math.max(0, x - preferred) + "px");
      slot.style.setProperty("--preview-left", x - box.left + "px");
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(strip);
    strip.addEventListener("scroll", align);
    return () => {
      strip.style.removeProperty("--clearance");
      observer.disconnect();
      strip.removeEventListener("scroll", align);
    };
  }, [active, count]);

  return (
    <>
      <section
        ref={hand}
        onWheel={(e) => {
          if (
            !e.ctrlKey &&
            !e.shiftKey &&
            Math.abs(e.deltaY) > Math.abs(e.deltaX)
          ) {
            e.currentTarget.scrollLeft += e.deltaY;
          }
        }}
        className={drag ? "hand dragging" : "hand"}
        aria-label={view.watch ? "Bot 1 hand" : "Your hand"}
        style={{ "--count": Math.max(count, 1) } as CSSProperties}
      >
        <div className="fan">
          {view.hand.map(({ card, reason }, i) => {
            const data = catalog.cards[card];
            const legal = view.choices.some(
              ({ intent }) =>
                typeof intent === "object" &&
                "Play" in intent &&
                intent.Play === i,
            );
            const opening = view.phase === "Mulligan";
            const replacement = opening && chosen(i);
            const discard = view.choices.some(
              ({ intent }) =>
                typeof intent === "object" &&
                "Discard" in intent &&
                intent.Discard === i,
            );
            const available = legal || discard || (opening && canSwap(i));
            const explanation =
              opening && !available && view.auto === null
                ? "Deselect a Card to replace another"
                : discard && !legal
                  ? "Available to discard"
                  : reason;
            const arc = (i - mid) / Math.max(3, mid);
            const distance = active === undefined ? 0 : i - active;
            const proximity =
              active === undefined
                ? 0
                : Math.max(0, 1 - Math.abs(distance) / 3);
            const raised = active === i;
            const style = {
              "--angle": arc * 10 + "deg",
              "--dip": arc * arc * 32 + "px",
              "--shift":
                distance > 0
                  ? `calc(var(--clearance, 0px) + ${proximity * (33 + Math.max(0, arc) * 44)}px)`
                  : -proximity * 54 + "px",
              "--lift": proximity * 22 + "px",
              "--scale": 1 + proximity * 0.09,
            } as CSSProperties;
            return (
              <button
                ref={raised ? raisedSlot : undefined}
                key={i}
                style={style}
                className={"slot" + (raised ? " raised" : "")}
                aria-pressed={chosen(i)}
                data-available={available}
                aria-description={legal ? data.text : explanation}
                onPointerMove={(e) => {
                  pointer.move(e);
                  if (e.pointerType !== "touch" && e.buttons === 0) {
                    setHover(i);
                  }
                }}
                onPointerLeave={() => setHover(undefined)}
                onPointerDown={(e) => {
                  pointer.down(e, i, legal);
                  if (e.pointerType === "touch") {
                    setHover(i);
                  }
                }}
                onLostPointerCapture={(e) => pointer.end(e, true)}
                onPointerCancel={(e) => {
                  pointer.end(e, true);
                  setHover(undefined);
                }}
                onPointerUp={(e) => {
                  pointer.end(e);
                  if (e.pointerType === "touch") {
                    setHover(undefined);
                  }
                }}
                onFocus={(e) => {
                  if (e.currentTarget.matches(":focus-visible")) {
                    setHover(undefined);
                    setFocus(i);
                  }
                }}
                onBlur={() => setFocus(undefined)}
                onClick={(e) => {
                  if (e.detail && pointer.suppressClick.current) return;
                  setHover(undefined);
                  setFocus(undefined);
                  choose(i);
                }}
              >
                <span
                  className={"face " + data.rarity + (legal ? " playable" : "")}
                >
                  <strong>{data.name}</strong>
                  <span className="picture">
                    <Art index={illustration(data)} />
                  </span>
                  <b>{data.cost}</b>
                  {replacement && <span className="replace">Replace</span>}
                  {raised && !available && (
                    <span className="restriction">{explanation}</span>
                  )}
                  <small>{data.kind.type}</small>
                  <span className="effect" data-long={data.text.length > 98}>
                    {raised ? data.text : brief(data)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>
      {drag && moving && (
        <div
          aria-hidden
          className="drag-card"
          style={{
            left: Math.max(6, Math.min(innerWidth - 126, drag.x - 60)),
            top: drag.y < 225 ? drag.y + 52 : drag.y - 218,
          }}
        >
          <Art index={illustration(moving)} />
          <strong>{moving.name}</strong>
        </div>
      )}
    </>
  );
}
