// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, screen, within } from "@testing-library/react";
import { userEvent } from "storybook/test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { catalogCards } from "../components/board.fixtures";
import { renderStory } from "../storybook/renderStory";
import meta, { Ready } from "./CardDraftsPage.stories";
import { storyCardDrafts } from "./CardDraftsPage.fixtures";
import type { CardDraft } from "../types/cardWorkshop";

const spellDraft: CardDraft = {
  id: 3, version: 1, catalogId: "custom-spark", sourceRevision: null, createdAt: 1, updatedAt: 1,
  definition: { id: "spark-draft", name: "Spark Draft", rarity: "advanced", cost: 2, text: "A quick jolt.", kind: { type: "spell", range: 3, priority: 1, effect: { type: "damage", amount: 2 } }, taxonomy: { element: "storm" } },
  validationErrors: [],
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    if (input === "/api/card-drafts") return Response.json({ drafts: [...storyCardDrafts, spellDraft] });
    if (input === "/api/catalog/cards") return Response.json({ cards: catalogCards });
    if (input === "/api/card-definitions/preview") return Response.json({ validationErrors: [], mechanicalText: null });
    if (typeof input === "string" && input.startsWith("/api/card-revisions/")) return Response.json({ cardId: "x", revisions: [] });
    return Response.json({ message: "Unexpected request" }, { status: 404 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function listedDrafts() {
  return within(screen.getByRole("region", { name: "Account Drafts" })).queryAllByRole("button", { name: /^Select / }).map((button) => button.getAttribute("aria-label"));
}

it("filters the Library with a compound mechanic search kept in the URL", async () => {
  const user = userEvent.setup();
  const onNavigate = vi.fn();
  renderStory(meta, { ...Ready, args: { onNavigate } });
  const field = await screen.findByRole("searchbox", { name: "Search Drafts" });
  await user.type(field, "type:unit cost>=5{Enter}");
  expect(onNavigate).toHaveBeenLastCalledWith("/workshop/cards?draft=1&q=type%3Aunit+cost%3E%3D5");
  expect(listedDrafts()).toEqual(["Select Granite Draft"]);
  expect(screen.getByRole("status")).toHaveTextContent("Showing 1 of 3 Drafts.");
  // Selecting a Draft keeps the search.
  await user.click(screen.getByRole("button", { name: "Select Granite Draft" }));
  expect(onNavigate).toHaveBeenLastCalledWith("/workshop/cards?draft=2&q=type%3Aunit+cost%3E%3D5");
  expect(screen.getByRole("searchbox", { name: "Search Drafts" })).toHaveValue("type:unit cost>=5");

  await user.click(screen.getByRole("button", { name: "Clear search" }));
  expect(onNavigate).toHaveBeenLastCalledWith("/workshop/cards?draft=2");
  expect(listedDrafts()).toEqual(["Select Ember Draft", "Select Granite Draft", "Select Spark Draft"]);
});

it("opens a shared search link and reports when nothing matches", async () => {
  renderStory(meta, { ...Ready, args: { search: "?q=effect%3Adamage+-tag%3Astorm" } });
  expect(await screen.findByRole("searchbox", { name: "Search Drafts" })).toHaveValue("effect:damage -tag:storm");
  expect(listedDrafts()).toEqual([]);
  expect(screen.getByRole("status")).toHaveTextContent("No Drafts match this search.");
});

it("reports invalid syntax and unsupported predicates without filtering the Library", async () => {
  renderStory(meta, { ...Ready, args: { search: "?q=trigger%3AonPlay+cost%3C%3Dcheap" } });
  const alert = within(await screen.findByRole("alert"));
  expect(alert.getByText("This search was not applied:")).toBeVisible();
  expect(alert.getByText("Card definitions do not have trigger hooks yet, so trigger: cannot be searched.")).toBeVisible();
  expect(alert.getByText("cost<= needs a whole number, for example cost<=3.")).toBeVisible();
  expect(listedDrafts()).toEqual(["Select Ember Draft", "Select Granite Draft", "Select Spark Draft"]);
});
