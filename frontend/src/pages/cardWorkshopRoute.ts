export const CARD_WORKSHOP_PATH = "/workshop/cards";

export type CardWorkshopView = "form" | "source";

/** Editor state addressable through the Card Workshop URL: `?draft=<Draft id>&view=source&q=<Draft search>`. */
export type CardWorkshopRoute = {
  /** `default` selects the first Draft; `malformed` keeps the raw value for the error message. */
  draft: { status: "default" } | { status: "id"; id: number } | { status: "malformed"; raw: string };
  view: CardWorkshopView;
  /** Raw `view` value that is not a known editor tab; the Form is shown instead. */
  unknownView: string | null;
  /** Draft Library search (syntax in `cardDraftSearch.ts`); empty when the Library is unfiltered. */
  query: string;
};

export function parseCardWorkshopRoute(search: string): CardWorkshopRoute {
  const params = new URLSearchParams(search);
  const rawDraft = params.get("draft");
  const rawView = params.get("view");
  const draft: CardWorkshopRoute["draft"] = rawDraft === null
    ? { status: "default" }
    : /^[1-9]\d{0,15}$/.test(rawDraft) ? { status: "id", id: Number(rawDraft) } : { status: "malformed", raw: rawDraft };
  const view = rawView === "source" ? "source" : "form";
  const query = params.get("q")?.trim() ?? "";
  return { draft, view, unknownView: rawView === null || rawView === "form" || rawView === "source" ? null : rawView, query };
}

/** Builds the route for a Draft, editor tab and Library search; the Form tab and an empty search stay out of the URL. */
export function cardWorkshopPath(draftId: number | null, view: CardWorkshopView, search = "") {
  const params = new URLSearchParams();
  if (draftId !== null) params.set("draft", String(draftId));
  if (view === "source") params.set("view", "source");
  if (search.trim()) params.set("q", search.trim());
  const query = params.toString();
  return query ? `${CARD_WORKSHOP_PATH}?${query}` : CARD_WORKSHOP_PATH;
}
