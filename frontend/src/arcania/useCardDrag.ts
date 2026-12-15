import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import type { Hex, View } from "./engine";

type Press = { view: View; id: number; x: number; y: number; index: number };
type Drag = {
  view: View;
  x: number;
  y: number;
  index: number;
  tile?: HTMLElement;
};

function tileAt(x: number, y: number) {
  return (
    document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-hex]") ??
    undefined
  );
}

export function useCardDrag(
  view: View,
  start: (index: number) => void,
  finish: (index: number, target?: Hex) => void,
) {
  const press = useRef<Press | undefined>(undefined);
  const suppressClick = useRef(false);
  const [drag, show] = useState<Drag>();
  const current = drag?.view === view ? drag : undefined;

  const aim = current?.tile;
  useLayoutEffect(() => {
    if (!aim) return;
    aim.classList.add("aim");
    return () => aim.classList.remove("aim");
  }, [aim]);

  function down(e: PointerEvent<HTMLButtonElement>, index: number) {
    if (!e.isPrimary || e.button !== 0) return;
    suppressClick.current = false;
    if (view.phase === "Mulligan" || view.auto !== null || view.winner !== null)
      return;
    press.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      index,
      view,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    const origin = press.current;
    if (!origin || origin.id !== e.pointerId || origin.view !== view) return;
    const x = e.clientX;
    const y = e.clientY;
    if (!suppressClick.current) {
      // Preserve horizontal touch scrolling and tolerate small tap movements.
      if (Math.hypot(x - origin.x, y - origin.y) < 8) return;
      if (
        e.pointerType === "touch" &&
        Math.abs(x - origin.x) > Math.abs(y - origin.y)
      )
        return;
      suppressClick.current = true;
      start(origin.index);
    }
    const tile = tileAt(x, y);
    show({ index: origin.index, x, y, tile, view });
  }
  function end(e: PointerEvent<HTMLButtonElement>, cancel = false) {
    const origin = press.current;
    if (origin?.id !== e.pointerId) return;
    press.current = undefined;
    show(undefined);
    if (!suppressClick.current || origin.view !== view) return;
    const tile = cancel ? undefined : tileAt(e.clientX, e.clientY);
    finish(origin.index, view.hexes[Number(tile?.dataset.hex)]);
  }
  return { drag: current, down, move, end, suppressClick };
}
