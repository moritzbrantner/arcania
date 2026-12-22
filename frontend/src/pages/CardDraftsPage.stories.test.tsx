// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "storybook/test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { catalogCards } from "../components/board.fixtures";
import { renderStory } from "../storybook/renderStory";
import meta, { Ready } from "./CardDraftsPage.stories";
import { storyCardDrafts, storyCardRevisionHistories } from "./CardDraftsPage.fixtures";
import type { CardDefinition, CardDefinitionPreview, CardDraft } from "../types/cardWorkshop";

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input === "/api/card-drafts") return Response.json({ drafts: storyCardDrafts });
    if (input === "/api/catalog/cards") return Response.json({ cards: catalogCards });
    if (input === "/api/card-definitions/preview") return Response.json(standInPreview(JSON.parse(String(init?.body)).definition));
    if (typeof input === "string" && input.startsWith("/api/card-revisions/")) {
      const cardId = decodeURIComponent(input.slice("/api/card-revisions/".length));
      return Response.json(storyCardRevisionHistories[cardId] ?? { cardId, revisions: [] });
    }
    return Response.json({ message: "Unexpected request" }, { status: 404 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("shows saved Draft details and the core's validation diagnostics in the Ready story", async () => {
  const user = userEvent.setup();
  renderStory(meta, Ready);
  await user.click(await screen.findByRole("button", { name: "Select Granite Draft" }));
  const details = within(screen.getByRole("region", { name: "Draft details" }));
  expect(details.getByRole("heading", { name: "Granite Draft" })).toBeVisible();
  expect(details.getByText("7 Mana", { exact: true })).toBeVisible();
  expect(details.getByRole("alert")).toHaveTextContent("armor cannot be negative (value: -1)");
});

it("leaving the Draft browser before source loading completes prevents a later create request", async () => {
  const user = userEvent.setup();
  let resolveSource: (response: Response) => void = () => { throw new Error("Source request was not started"); };
  const source = new Promise<Response>((resolve) => { resolveSource = resolve; });
  const fetch = vi.mocked(window.fetch);
  fetch.mockImplementationOnce(async () => Response.json({ drafts: storyCardDrafts }));
  fetch.mockImplementationOnce(async () => Response.json({ cards: catalogCards }));
  const view = renderStory(meta, Ready);
  const duplicate = await screen.findByRole("button", { name: "Duplicate into Draft" });
  expect(duplicate).toBeEnabled();
  fetch.mockImplementationOnce(() => source);
  fetch.mockImplementationOnce(async () => Response.json(storyCardDrafts[0]));
  await user.click(duplicate);
  expect(fetch.mock.calls.some(([input]) => typeof input === "string" && input.startsWith("/api/card-transfers/"))).toBe(true);
  view.unmount();
  await act(async () => {
    resolveSource(Response.json({ schemaVersion: 1, revision: { id: { cardId: "ember-squire", revision: 1 }, definition: storyCardDrafts[0].definition } }));
  });
  expect(fetch.mock.calls.filter(([input, init]) => input === "/api/card-drafts" && init?.method === "POST")).toHaveLength(0);
});

it("keeps unsaved edits per Draft and blocks saving values the Draft API cannot represent", async () => {
  const user = userEvent.setup();
  renderStory(meta, Ready);
  const details = within(await screen.findByRole("region", { name: "Draft details" }));
  const cost = await details.findByLabelText("Mana cost");
  await user.clear(cost);
  await user.type(cost, "256");
  expect(screen.getByRole("button", { name: "Select Ember Draft" })).toHaveTextContent("Unsaved changes");
  expect(details.getByRole("button", { name: "Save Draft" })).toBeDisabled();
  expect(details.getByRole("alert")).toHaveTextContent("Mana cost must be a whole number from 0 to 255.");
  expect(details.getByRole("figure", { name: "Card preview" })).toHaveTextContent("Not playable");
  await user.click(screen.getByRole("button", { name: "Select Granite Draft" }));
  await user.click(screen.getByRole("button", { name: "Select Ember Draft" }));
  expect(within(screen.getByRole("region", { name: "Draft details" })).getByLabelText("Mana cost")).toHaveValue(256);
  expect(vi.mocked(window.fetch).mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
});

it("previews unsaved edits with the core's rules text and authored text before saving", async () => {
  const user = userEvent.setup();
  renderStory(meta, Ready);
  const details = within(await screen.findByRole("region", { name: "Draft details" }));
  const preview = details.getByRole("figure", { name: "Card preview" });
  expect(await within(preview).findByText("1 attack / 2 armor / 2 AP.")).toBeVisible();
  expect(preview).toHaveTextContent("A saved Unit Draft.");

  await user.clear(details.getByLabelText("Unit attack"));
  await user.type(details.getByLabelText("Unit attack"), "4");
  await user.clear(details.getByLabelText(/Card text/));
  await user.type(details.getByLabelText(/Card text/), "Hums with heat.");
  expect(await within(preview).findByText("4 attack / 2 armor / 2 AP.")).toBeVisible();
  expect(preview).toHaveTextContent("Hums with heat.");
  expect(details.getByText("Draft validation passed.")).toBeVisible();

  await user.clear(details.getByLabelText("Unit armor"));
  await user.type(details.getByLabelText("Unit armor"), "0");
  expect(await details.findByRole("alert")).toHaveTextContent("armor must be positive (value: 0)");
  expect(preview).toHaveTextContent("Not playable");
  expect(preview).not.toHaveTextContent("attack /");
  expect(vi.mocked(window.fetch).mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
});

it("previews Spell, Item and Building Drafts from their own mechanics", async () => {
  const drafts: CardDraft[] = [
    { ...storyCardDrafts[0], id: 7, definition: { id: "custom-bolt", name: "Ember Bolt", rarity: "advanced", cost: 2, text: "", kind: { type: "spell", range: 3, priority: 2, effect: { type: "damage", amount: 2 } } } },
    { ...storyCardDrafts[0], id: 8, definition: { id: "custom-band", name: "Iron Band", rarity: "basic", cost: 1, text: "", kind: { type: "item", range: 1, targets: "unitsOnly", passive: { type: "statBonus", attack: 0, armor: 1, maxAp: 0 } } } },
    { ...storyCardDrafts[0], id: 9, definition: { id: "custom-well", name: "Deep Well", rarity: "rare", cost: 3, text: "", kind: { type: "building", effect: { type: "turnStartMana", amount: 2 } } } },
  ];
  vi.mocked(window.fetch).mockImplementationOnce(async () => Response.json({ drafts }));
  const user = userEvent.setup();
  renderStory(meta, Ready);
  const expected = { "Ember Bolt": "spell rules: range 3", "Iron Band": "item rules: range 1", "Deep Well": "building rules: turnStartMana" };
  for (const [name, text] of Object.entries(expected)) {
    await user.click(await screen.findByRole("button", { name: `Select ${name}` }));
    const preview = within(screen.getByRole("region", { name: "Draft details" })).getByRole("figure", { name: "Card preview" });
    expect(await within(preview).findByText(text)).toBeVisible();
    expect(preview).toHaveTextContent(name);
  }
});

it("compares the Draft with a picked published revision and marks changed and unchanged fields", async () => {
  const user = userEvent.setup();
  renderStory(meta, Ready);
  const comparison = within(await screen.findByRole("region", { name: "Compare with a published revision" }));
  expect(await comparison.findByText("The Draft matches revision 2.")).toBeVisible();
  await waitFor(() => expect(comparison.getByRole("row", { name: /^Rules text/ })).toHaveTextContent("Unchanged"));

  await user.selectOptions(comparison.getByLabelText("Published revision"), "1");
  await waitFor(() => expect(comparison.getByRole("row", { name: /^Rules text/ })).toHaveTextContent("1 attack / 2 armor / 2 AP.1 attack / 1 armor / 2 AP.Changed"));
  expect(comparison.getByRole("row", { name: /^Mana cost/ })).toHaveTextContent("Mana cost12Changed");
  expect(comparison.getByRole("row", { name: /^Unit armor/ })).toHaveTextContent("Unit armor21Changed");
  expect(comparison.getByRole("row", { name: /^Unit attack/ })).toHaveTextContent("Unit attack11Unchanged");
  expect(comparison.getByRole("row", { name: /^Traits/ })).toHaveTextContent("TraitsNonewarriorChanged");
  expect(comparison.getByText("5 fields differ from revision 1.")).toBeVisible();

  const details = within(screen.getByRole("region", { name: "Draft details" }));
  await user.clear(details.getByLabelText("Mana cost"));
  await user.type(details.getByLabelText("Mana cost"), "2");
  expect(comparison.getAllByRole("columnheader", { name: "Draft (unsaved edits)" })[0]).toBeVisible();
  expect(comparison.getByRole("row", { name: /^Mana cost/ })).toHaveTextContent("Mana cost22Unchanged");

  await user.click(screen.getByRole("button", { name: "Select Granite Draft" }));
  expect(await within(screen.getByRole("region", { name: "Compare with a published revision" })).findByText("This Card has no published revisions yet.")).toBeVisible();
});

it("addresses the selected Draft and editor tab through the route query", async () => {
  const user = userEvent.setup();
  const onNavigate = vi.fn();
  renderStory(meta, { ...Ready, args: { search: "?draft=2&view=source", onNavigate } });
  const details = within(await screen.findByRole("region", { name: "Draft details" }));
  expect(details.getByRole("heading", { name: "Granite Draft" })).toBeVisible();
  expect(details.getByRole("tab", { name: "Source (JSON)" })).toHaveAttribute("aria-selected", "true");
  await user.click(screen.getByRole("button", { name: "Select Ember Draft" }));
  expect(onNavigate).toHaveBeenLastCalledWith("/workshop/cards?draft=1&view=source");
  await user.click(within(screen.getByRole("region", { name: "Draft details" })).getByRole("tab", { name: "Form" }));
  expect(onNavigate).toHaveBeenLastCalledWith("/workshop/cards?draft=1");
});

it.each([
  ["?draft=404", "Draft 404 is not one of your Drafts. It may have been deleted or belong to another Account."],
  ["?draft=ember", "This Card Workshop link names an invalid Draft (“ember”)."],
])("explains a %s Draft link and keeps the Draft list usable", async (search, message) => {
  const user = userEvent.setup();
  renderStory(meta, { ...Ready, args: { search } });
  const details = within(await screen.findByRole("region", { name: "Draft details" }));
  expect(details.getByRole("alert")).toHaveTextContent(message);
  expect(details.getByRole("alert")).toHaveTextContent("Select one of your Drafts instead.");
  await user.click(screen.getByRole("button", { name: "Select Granite Draft" }));
  expect(within(screen.getByRole("region", { name: "Draft details" })).getByRole("heading", { name: "Granite Draft" })).toBeVisible();
});

it("falls back to the Form for an unknown editor view", async () => {
  renderStory(meta, { ...Ready, args: { search: "?draft=1&view=diff" } });
  const details = within(await screen.findByRole("region", { name: "Draft details" }));
  expect(details.getByRole("note")).toHaveTextContent("unknown editor view (“diff”)");
  expect(details.getByRole("tab", { name: "Form" })).toHaveAttribute("aria-selected", "true");
});

/** Stands in for rune-lanes-core; the real validation and mechanical text are covered by Rust tests. */
function standInPreview(definition: CardDefinition): CardDefinitionPreview {
  const kind = definition.kind;
  if (kind.type === "unit") {
    const validationErrors: CardDefinitionPreview["validationErrors"] = kind.armor <= 0 ? [{ code: "nonPositiveValue", field: "kind.armor", value: kind.armor }] : [];
    return { validationErrors, mechanicalText: validationErrors.length ? null : `${kind.attack} attack / ${kind.armor} armor / ${kind.maxAp} AP.` };
  }
  if (kind.type === "building") return { validationErrors: [], mechanicalText: `building rules: ${kind.effect.type}` };
  return { validationErrors: [], mechanicalText: `${kind.type} rules: range ${"range" in kind ? kind.range : 0}` };
}

it("undoes and redoes multi-step Draft edits exactly, drops redo after a divergent edit and never saves on its own", async () => {
  const user = userEvent.setup();
  renderStory(meta, Ready);
  const details = within(await screen.findByRole("region", { name: "Draft details" }));
  const undoButton = details.getByRole("button", { name: "Undo" });
  const redoButton = details.getByRole("button", { name: "Redo" });
  expect(undoButton).toBeDisabled();
  expect(redoButton).toBeDisabled();

  await user.clear(details.getByLabelText("Card name"));
  await user.type(details.getByLabelText("Card name"), "Ember Squire");
  await user.clear(details.getByLabelText("Unit attack"));
  await user.type(details.getByLabelText("Unit attack"), "4");
  await user.click(undoButton);
  expect(details.getByLabelText("Unit attack")).toHaveValue(1);
  expect(details.getByLabelText("Card name")).toHaveValue("Ember Squire");
  await user.click(undoButton);
  expect(details.getByLabelText("Card name")).toHaveValue("Ember Draft");
  expect(undoButton).toBeDisabled();
  // Back at the exact saved definition: nothing is unsaved.
  expect(screen.getByRole("button", { name: "Select Ember Draft" })).not.toHaveTextContent("Unsaved changes");
  expect(details.getByRole("button", { name: "Save Draft" })).toBeDisabled();

  await user.click(redoButton);
  expect(details.getByLabelText("Card name")).toHaveValue("Ember Squire");
  expect(screen.getByRole("button", { name: "Select Ember Draft" })).toHaveTextContent("Unsaved changes");
  await user.clear(details.getByLabelText("Mana cost"));
  await user.type(details.getByLabelText("Mana cost"), "3");
  expect(redoButton).toBeDisabled();
  await user.click(undoButton);
  expect(details.getByLabelText("Mana cost")).toHaveValue(1);
  expect(details.getByLabelText("Card name")).toHaveValue("Ember Squire");
  expect(details.getByLabelText("Unit attack")).toHaveValue(1);

  await user.click(details.getByRole("button", { name: "Discard unsaved changes" }));
  expect(details.getByLabelText("Card name")).toHaveValue("Ember Draft");
  await user.click(undoButton);
  expect(details.getByLabelText("Card name")).toHaveValue("Ember Squire");
  expect(vi.mocked(window.fetch).mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
});

it("keeps history across an explicit save, so undo after saving leaves unsaved changes to save again", async () => {
  const user = userEvent.setup();
  const fetch = vi.mocked(window.fetch);
  const original = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (input, init) => {
    if (input === "/api/card-drafts/1" && init?.method === "PATCH") {
      const { definition } = JSON.parse(String(init.body));
      return Response.json({ ...storyCardDrafts[0], version: 2, definition });
    }
    return original(input, init);
  });
  renderStory(meta, Ready);
  const details = within(await screen.findByRole("region", { name: "Draft details" }));
  await user.clear(details.getByLabelText("Card name"));
  await user.type(details.getByLabelText("Card name"), "Ember Squire");
  await user.click(details.getByRole("button", { name: "Save Draft" }));
  expect(await details.findByText("Draft saved (version 2).")).toBeVisible();
  expect(fetch.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1);

  await user.click(details.getByRole("button", { name: "Undo" }));
  expect(details.getByLabelText("Card name")).toHaveValue("Ember Draft");
  expect(screen.getByRole("button", { name: "Select Ember Squire" })).toHaveTextContent("Unsaved changes");
  expect(details.getByRole("button", { name: "Save Draft" })).toBeEnabled();
  expect(fetch.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1);
});

/** Stands in for the Draft API's version check: PATCH succeeds only against the current version. */
function versionedDraftApi(initial: CardDraft) {
  const fetch = vi.mocked(window.fetch);
  const original = fetch.getMockImplementation()!;
  const server = { draft: structuredClone(initial) };
  fetch.mockImplementation(async (input, init) => {
    if (input === "/api/card-drafts") return Response.json({ drafts: [server.draft, storyCardDrafts[1]] });
    if (input === `/api/card-drafts/${initial.id}` && init?.method === "PATCH") {
      const { version, definition } = JSON.parse(String(init.body));
      if (version !== server.draft.version) return Response.json({ message: `Card draft changed since version ${version}; current version is ${server.draft.version}.` }, { status: 409 });
      server.draft = { ...server.draft, version: server.draft.version + 1, definition };
      return Response.json(server.draft);
    }
    if (input === `/api/card-drafts/${initial.id}`) return Response.json(server.draft);
    return original(input, init);
  });
  return server;
}

function patches() {
  return vi.mocked(window.fetch).mock.calls.filter(([, init]) => init?.method === "PATCH").map(([, init]) => JSON.parse(String(init?.body)));
}

it("recovers autosaved edits after a reload without saving them, then saves them explicitly", async () => {
  const user = userEvent.setup();
  versionedDraftApi(storyCardDrafts[0]);
  const first = renderStory(meta, Ready);
  let details = within(await screen.findByRole("region", { name: "Draft details" }));
  expect(details.queryByText(/autosaved on this device/)).toBeNull();
  await user.clear(details.getByLabelText("Card name"));
  await user.type(details.getByLabelText("Card name"), "Ember Squire");
  expect(details.getByText("Unsaved changes · autosaved on this device.")).toBeVisible();
  // A crash or reload: the page goes away without saving.
  first.unmount();

  renderStory(meta, Ready);
  details = within(await screen.findByRole("region", { name: "Draft details" }));
  expect(await details.findByLabelText("Card name")).toHaveValue("Ember Squire");
  expect(screen.getByRole("button", { name: "Select Ember Draft" })).toHaveTextContent("Unsaved changes");
  expect(details.getByRole("note")).toHaveTextContent("Recovered unsaved edits autosaved");
  expect(patches()).toHaveLength(0);

  await user.click(details.getByRole("button", { name: "Save Draft" }));
  expect(await details.findByText("Draft saved (version 2).")).toBeVisible();
  expect(patches()).toEqual([{ version: 1, definition: { ...storyCardDrafts[0].definition, name: "Ember Squire" } }]);
  expect(details.queryByRole("note")).toBeNull();
  cleanup();

  // Saved edits leave nothing to recover.
  renderStory(meta, Ready);
  details = within(await screen.findByRole("region", { name: "Draft details" }));
  expect(await details.findByRole("heading", { name: "Ember Squire" })).toBeVisible();
  expect(details.queryByText(/autosaved on this device/)).toBeNull();
});

it("discarding recovered edits clears the autosave", async () => {
  const user = userEvent.setup();
  const first = renderStory(meta, Ready);
  let details = within(await screen.findByRole("region", { name: "Draft details" }));
  await user.clear(details.getByLabelText("Unit attack"));
  await user.type(details.getByLabelText("Unit attack"), "5");
  first.unmount();

  const second = renderStory(meta, Ready);
  details = within(await screen.findByRole("region", { name: "Draft details" }));
  expect(await details.findByLabelText("Unit attack")).toHaveValue(5);
  await user.click(details.getByRole("button", { name: "Discard unsaved changes" }));
  expect(details.getByLabelText("Unit attack")).toHaveValue(1);
  second.unmount();

  renderStory(meta, Ready);
  details = within(await screen.findByRole("region", { name: "Draft details" }));
  expect(await details.findByLabelText("Unit attack")).toHaveValue(1);
  expect(screen.getByRole("button", { name: "Select Ember Draft" })).not.toHaveTextContent("Unsaved changes");
});

it("never lets recovered edits overwrite a newer saved Draft and rebases them only on request", async () => {
  const user = userEvent.setup();
  const server = versionedDraftApi(storyCardDrafts[0]);
  const first = renderStory(meta, Ready);
  let details = within(await screen.findByRole("region", { name: "Draft details" }));
  await user.clear(details.getByLabelText("Card name"));
  await user.type(details.getByLabelText("Card name"), "Ember Squire");
  first.unmount();

  // Another tab saved a different field while this one was gone.
  server.draft = { ...server.draft, version: 2, definition: { ...server.draft.definition, cost: 4 } };
  renderStory(meta, Ready);
  details = within(await screen.findByRole("region", { name: "Draft details" }));
  expect(await details.findByLabelText("Card name")).toHaveValue("Ember Squire");
  expect(details.getByRole("alert")).toHaveTextContent("Your recovered edits were made against version 1, but the Draft is now saved as version 2.");

  // Saving anyway goes through the Draft API's version check and is rejected, not applied.
  await user.click(details.getByRole("button", { name: "Save Draft" }));
  expect(await details.findByText(/current version is 2/)).toBeVisible();
  expect(server.draft.definition.name).toBe("Ember Draft");

  await user.click(details.getByRole("button", { name: "Load latest saved version" }));
  expect(await details.findByText(/Loaded saved version 2/)).toBeVisible();
  expect(details.getByLabelText("Card name")).toHaveValue("Ember Squire");
  expect(details.getByLabelText("Mana cost")).toHaveValue(4);
  await user.click(details.getByRole("button", { name: "Save Draft" }));
  expect(await details.findByText("Draft saved (version 3).")).toBeVisible();
  expect(patches().at(-1)).toEqual({ version: 2, definition: { ...storyCardDrafts[0].definition, name: "Ember Squire", cost: 4 } });
});
