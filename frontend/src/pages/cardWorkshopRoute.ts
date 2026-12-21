export const CARD_WORKSHOP_PATH = "/workshop/cards";

export type CardWorkshopView = "form" | "source";

/** Editor state addressable through the Card Workshop URL: `?draft=<Draft id>&view=source`. */
export type CardWorkshopRoute = {
  /** `default` selects the first Draft; `malformed` keeps the raw value for the error message. */
  draft: { status: "default" } | { status: "id"; id: number } | { status: "malformed"; raw: string };
  view: CardWorkshopView;
  /** Raw `view` value that is not a known editor tab; the Form is shown instead. */
  unknownView: string | null;
};

export function parseCardWorkshopRoute(search: string): CardWorkshopRoute {
  const params = new URLSearchParams(search);
  const rawDraft = params.get("draft");
  const rawView = params.get("view");
  const draft: CardWorkshopRoute["draft"] = rawDraft === null
    ? { status: "default" }
    : /^[1-9]\d{0,15}$/.test(rawDraft) ? { status: "id", id: Number(rawDraft) } : { status: "malformed", raw: rawDraft };
  const view = rawView === "source" ? "source" : "form";
  return { draft, view, unknownView: rawView === null || rawView === "form" || rawView === "source" ? null : rawView };
}

/** Builds the route for a Draft and editor tab; the Form tab is the default and stays out of the URL. */
export function cardWorkshopPath(draftId: number | null, view: CardWorkshopView) {
  const params = new URLSearchParams();
  if (draftId !== null) params.set("draft", String(draftId));
  if (view === "source") params.set("view", "source");
  const query = params.toString();
  return query ? `${CARD_WORKSHOP_PATH}?${query}` : CARD_WORKSHOP_PATH;
}
