import type { KeyboardEvent, ReactNode } from "react";
import type { CardWorkshopView } from "./cardWorkshopRoute";

const VIEWS: { view: CardWorkshopView; label: string }[] = [
  { view: "form", label: "Form" },
  { view: "source", label: "Source (JSON)" },
];

export const CARD_DRAFT_VIEW_PANEL_ID = "card-draft-view-panel";
const tabId = (view: CardWorkshopView) => `card-draft-view-tab-${view}`;

/**
 * Form / Source (JSON) switch following the ARIA tabs pattern: only the selected tab is in the Tab order, arrow keys,
 * Home and End move between tabs and select them, and the editor below is the labelled tab panel.
 */
export function CardDraftViewTabs({ view, locked, onSelect, children }: {
  view: CardWorkshopView;
  /** Views that cannot be entered right now (unparsed JSON source must be fixed or restored first). */
  locked: (view: CardWorkshopView) => boolean;
  onSelect: (view: CardWorkshopView) => void;
  children: ReactNode;
}) {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = VIEWS.findIndex((entry) => entry.view === view);
    const next = event.key === "ArrowRight" ? index + 1 : event.key === "ArrowLeft" ? index - 1 : event.key === "Home" ? 0 : event.key === "End" ? VIEWS.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const target = VIEWS[(next + VIEWS.length) % VIEWS.length].view;
    if (target === view || locked(target)) return;
    onSelect(target);
    document.getElementById(tabId(target))?.focus();
  }
  return <>
    <div className="card-draft-views" role="tablist" aria-label="Draft editor view" onKeyDown={onKeyDown}>
      {VIEWS.map((entry) => <button key={entry.view} type="button" role="tab" id={tabId(entry.view)} className="secondary-link"
        aria-selected={view === entry.view} aria-controls={CARD_DRAFT_VIEW_PANEL_ID} tabIndex={view === entry.view ? 0 : -1}
        disabled={view !== entry.view && locked(entry.view)} onClick={() => onSelect(entry.view)}>{entry.label}</button>)}
    </div>
    <div role="tabpanel" id={CARD_DRAFT_VIEW_PANEL_ID} aria-labelledby={tabId(view)}>{children}</div>
  </>;
}
