import { expect, test, type Page } from "@playwright/test";

const officialDefinition = {
  id: "stoneguard", name: "Stoneguard", rarity: "basic", cost: 2,
  text: "A steady defender.", kind: { type: "unit", attack: 1, armor: 4, maxAp: 2 },
  taxonomy: { faction: "earth-clan", element: "earth", traits: ["armored"], families: ["guards"] },
};
const existingDraft = {
  id: 10, version: 2, catalogId: "custom-existing", sourceRevision: null,
  definition: { ...officialDefinition, id: "custom-local", name: "Existing Guardian", cost: 5 },
  validationErrors: [], createdAt: 1, updatedAt: 2,
};

test("Account Draft browsing duplicates the complete official definition and reloads persisted content", async ({ page }, testInfo) => {
  const state = await mockDraftApi(page);
  await page.goto("/workshop/cards");
  await expect(page.getByRole("heading", { name: "Card Drafts", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Select Existing Guardian" }).click();
  const details = page.getByRole("region", { name: "Draft details" });
  await expect(details.getByRole("heading", { name: "Existing Guardian" })).toBeVisible();
  await expect(details.getByText("5 Mana", { exact: true })).toBeVisible();
  await page.getByLabel("Official Card").selectOption("stoneguard");
  await page.getByRole("button", { name: "Duplicate into Draft" }).click();
  await expect(details.getByRole("heading", { name: "Stoneguard", exact: true })).toBeVisible();
  expect(state.created).toHaveLength(1);
  expect(state.created[0]).toEqual({ ...officialDefinition, id: expect.stringMatching(/^custom-[a-f0-9-]+$/) });
  await page.reload();
  await expect(page.getByRole("button", { name: "Select Stoneguard" })).toBeVisible();
  await page.getByRole("button", { name: "Select Stoneguard" }).click();
  await expect(details.getByText("2 Mana", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Select Existing Guardian" }).click();
  await expect(details.getByRole("heading", { name: "Existing Guardian" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("card-drafts-desktop.png"), fullPage: true });
});

test("Card Draft browsing fits a narrow viewport and exposes the Account navigation", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockDraftApi(page);
  await page.goto("/workshop/cards");
  await page.getByRole("button", { name: "Select Existing Guardian" }).click();
  await expect(page.getByRole("region", { name: "Draft details" }).getByText("5 Mana", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("dialog", { name: "Navigation menu" }).getByRole("button", { name: "Card Drafts", exact: true }).click();
  await expect(page).toHaveURL(/\/workshop\/cards$/);
  await expect(page.getByRole("dialog", { name: "Navigation menu" })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("card-drafts-mobile.png"), fullPage: true });
});

test("Draft browsing recovers from list, source and create failures without losing selection", async ({ page }) => {
  const state = await mockDraftApi(page);
  state.failLoad = true;
  await page.goto("/workshop/cards");
  await expect(page.getByRole("alert")).toContainText("Draft list temporarily unavailable");
  state.failLoad = false;
  await page.getByRole("button", { name: "Retry loading" }).click();
  const details = page.getByRole("region", { name: "Draft details" });
  await expect(details.getByRole("heading", { name: "Existing Guardian" })).toBeVisible();
  state.failSource = true;
  await page.getByRole("button", { name: "Duplicate into Draft" }).click();
  await expect(page.getByRole("alert")).toContainText("Official Card temporarily unavailable");
  state.failSource = false;
  expect(state.created).toHaveLength(0);
  await expect(details.getByRole("heading", { name: "Existing Guardian" })).toBeVisible();
  state.failCreate = true;
  await page.getByRole("button", { name: "Duplicate into Draft" }).click();
  await expect(page.getByRole("alert")).toContainText("Draft could not be saved");
  state.failCreate = false;
  expect(state.created).toHaveLength(0);
  await expect(details.getByRole("heading", { name: "Existing Guardian" })).toBeVisible();
  await page.getByRole("button", { name: "Duplicate into Draft" }).click();
  await expect(details.getByRole("heading", { name: "Stoneguard", exact: true })).toBeVisible();
  expect(state.created).toHaveLength(1);
});

test("opening Drafts as another Account clears the previous Account content", async ({ page }) => {
  const state = await mockDraftApi(page);
  await page.goto("/workshop/cards");
  await expect(page.getByRole("button", { name: "Select Existing Guardian" })).toBeVisible();
  state.accountId = 2;
  await page.evaluate(() => localStorage.setItem("rune-lanes-auth-token", "draft-other"));
  await page.reload();
  await expect(page.getByText("No Card Drafts yet. Start a new Card or duplicate an official Card to get started.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Select Existing Guardian" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Draft details" })).toContainText("Select a Draft");
});

test("duplicating an official Unit, editing metadata and Unit stats, then saving reloads the exact complete definition", async ({ page }) => {
  const state = await mockDraftApi(page);
  await page.goto("/workshop/cards");
  await page.getByLabel("Official Card").selectOption("stoneguard");
  await page.getByRole("button", { name: "Duplicate into Draft" }).click();
  const details = page.getByRole("region", { name: "Draft details" });
  await expect(details.getByRole("heading", { name: "Stoneguard", exact: true })).toBeVisible();
  await details.getByLabel("Card name").fill("Stoneguard Captain");
  await details.getByLabel("Rarity").selectOption("rare");
  await details.getByLabel("Mana cost").fill("7");
  await details.getByLabel("Unit attack").fill("13");
  await details.getByLabel("Unit armor").fill("1000");
  await details.getByLabel("Unit AP").fill("255");
  await expect(page.getByRole("button", { name: "Select Stoneguard", exact: true })).toContainText("Unsaved changes");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("status")).toHaveText("Draft saved (version 2).");
  const expected = {
    ...officialDefinition, id: state.created[0].id, name: "Stoneguard Captain", rarity: "rare", cost: 7,
    kind: { type: "unit", attack: 13, armor: 1000, maxAp: 255 },
  };
  expect(state.updates).toEqual([{ draftId: 11, version: 1, definition: expected }]);
  await page.reload();
  await page.getByRole("button", { name: "Select Stoneguard Captain" }).click();
  await expect(details.getByRole("heading", { name: "Stoneguard Captain" })).toBeVisible();
  await expect(details.getByText("7 Mana", { exact: true })).toBeVisible();
  await expect(details.getByLabel("Rarity")).toHaveValue("rare");
  await expect(details.getByLabel("Unit attack")).toHaveValue("13");
  await expect(details.getByLabel("Unit armor")).toHaveValue("1000");
  await expect(details.getByLabel("Unit AP")).toHaveValue("255");
  await expect(details.getByRole("button", { name: "Save Draft" })).toBeDisabled();
});

test("saving shows stored validation diagnostics and keeps edits through request failures and stale versions", async ({ page }) => {
  const state = await mockDraftApi(page);
  await page.goto("/workshop/cards");
  const details = page.getByRole("region", { name: "Draft details" });
  await expect(details.getByRole("heading", { name: "Existing Guardian" })).toBeVisible();

  await details.getByLabel("Unit armor").fill("0");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("alert")).toContainText("armor must be positive (value: 0)");
  await expect(details.getByLabel("Unit armor")).toHaveValue("0");

  await details.getByLabel("Unit armor").fill("");
  await expect(details.getByRole("button", { name: "Save Draft" })).toBeDisabled();
  await expect(details.getByRole("alert").filter({ hasText: "Unit armor must be a whole number" })).toBeVisible();
  expect(state.updates).toHaveLength(1);

  await details.getByLabel("Unit armor").fill("6");
  await details.getByLabel("Card name").fill("Renamed Guardian");
  state.failUpdate = true;
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("alert").filter({ hasText: "Draft storage temporarily unavailable" })).toBeVisible();
  await expect(details.getByLabel("Card name")).toHaveValue("Renamed Guardian");
  await expect(details.getByLabel("Unit armor")).toHaveValue("6");
  state.failUpdate = false;

  // Another tab saved the Draft in the meantime.
  Object.assign(state.drafts[0], { version: 9, definition: { ...state.drafts[0].definition, cost: 9 } });
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("alert").filter({ hasText: "current version is 9" })).toBeVisible();
  await expect(details.getByLabel("Card name")).toHaveValue("Renamed Guardian");
  await details.getByRole("button", { name: "Load latest saved version" }).click();
  await expect(details.getByRole("status")).toContainText("Loaded saved version 9");
  await expect(details.getByText("9 Mana", { exact: true })).toBeVisible();
  await expect(details.getByLabel("Card name")).toHaveValue("Renamed Guardian");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("status")).toHaveText("Draft saved (version 10).");
  // The other tab's Mana cost survives; only the fields edited here are reapplied.
  expect(state.updates.at(-1)).toEqual({ draftId: 10, version: 9, definition: { ...existingDraft.definition, name: "Renamed Guardian", cost: 9, kind: { ...existingDraft.definition.kind, armor: 6 } } });
  await expect(details.getByText("Draft validation passed.")).toBeVisible();
  await expect(details.getByText("9 Mana", { exact: true })).toBeVisible();
  await details.getByLabel("Mana cost").fill("8");
  await expect(details.getByRole("status")).toHaveCount(0);
});

test("compares the edited Draft with a picked published revision", async ({ page }) => {
  const state = await mockDraftApi(page);
  const published = (revision: number, definition: Record<string, unknown>) => ({ createdAt: 1_765_000_000 + revision, revision: { id: { cardId: "custom-existing", revision }, definition: { ...existingDraft.definition, id: "custom-existing", ...definition } } });
  state.revisions["custom-local"] = [published(2, {}), published(1, { cost: 3, taxonomy: { ...officialDefinition.taxonomy, traits: ["armored", "veteran"] } })];
  await page.goto("/workshop/cards?draft=10");
  const comparison = page.getByRole("region", { name: "Compare with a published revision" });
  await expect(comparison.getByText("The Draft matches revision 2.")).toBeVisible();
  await expect(comparison.getByRole("row", { name: /^Rules text/ })).toContainText("Unchanged");
  await comparison.getByLabel("Published revision").selectOption("1");
  await expect(comparison.getByText("2 fields differ from revision 1.")).toBeVisible();
  await expect(comparison.getByRole("row", { name: /^Mana cost/ })).toHaveText(/Mana cost\s*5\s*3\s*Changed/);
  await expect(comparison.getByRole("row", { name: /^Traits/ })).toHaveText(/armored\s*armored, veteran\s*Changed/);
  await page.getByRole("region", { name: "Draft details" }).getByLabel("Mana cost").fill("3");
  await expect(comparison.getByRole("table", { name: "Stats" }).getByRole("columnheader", { name: "Draft (unsaved edits)" })).toBeVisible();
  await expect(comparison.getByText("1 field differs from revision 1.")).toBeVisible();
});

test("saving metadata of a Spell Draft preserves its untouched mechanics and taxonomy", async ({ page }) => {
  const spellDefinition = {
    id: "custom-spell", name: "Ember Volley", rarity: "advanced", cost: 3, text: "Burns a target.",
    kind: { type: "spell", range: 3, priority: 4, effect: { type: "damage", amount: 2 } },
    taxonomy: { element: "fire", traits: ["ranged"] },
  };
  const state = await mockDraftApi(page);
  state.drafts.push({ ...structuredClone(existingDraft), id: 12, definition: spellDefinition as never });
  await page.goto("/workshop/cards");
  await page.getByRole("button", { name: "Select Ember Volley" }).click();
  const details = page.getByRole("region", { name: "Draft details" });
  await expect(details.getByLabel("Unit attack")).toHaveCount(0);
  await details.getByLabel("Card name").fill("Ember Storm");
  await details.getByLabel("Mana cost").fill("4");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("status")).toHaveText("Draft saved (version 3).");
  expect(state.updates).toEqual([{ draftId: 12, version: 2, definition: { ...spellDefinition, name: "Ember Storm", cost: 4 } }]);
});

test("editing a stat-buff Spell's range, priority, stats and targets saves and reloads exact values", async ({ page }) => {
  const spellDefinition = {
    id: "custom-ward", name: "Warding Hymn", rarity: "advanced", cost: 3, text: "Steadies allies.",
    kind: { type: "spell", range: 2, priority: 1, effect: { type: "statBuff", attack: 1, armor: 2, maxAp: 0, targets: "unitsOnly" } },
    taxonomy: { element: "light", traits: ["support"], families: ["hymns"] },
  };
  const state = await mockDraftApi(page);
  state.drafts.push({ ...structuredClone(existingDraft), id: 12, definition: spellDefinition as never });
  await page.goto("/workshop/cards");
  await page.getByRole("button", { name: "Select Warding Hymn" }).click();
  const details = page.getByRole("region", { name: "Draft details" });
  await expect(details.getByText("Spell effect: Stat buff")).toBeVisible();
  await details.getByLabel("Spell range").fill("255");
  await details.getByLabel("Spell priority").fill("7");
  await details.getByLabel("Effect attack").fill("-4");
  await details.getByLabel("Effect armor").fill("12");
  await details.getByLabel("Effect AP").fill("-3");
  await details.getByLabel("Effect targets").selectOption("unitsAndHeroes");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("status")).toHaveText("Draft saved (version 3).");
  const expected = {
    ...spellDefinition,
    kind: { type: "spell", range: 255, priority: 7, effect: { type: "statBuff", attack: -4, armor: 12, maxAp: -3, targets: "unitsAndHeroes" } },
  };
  expect(state.updates).toEqual([{ draftId: 12, version: 2, definition: expected }]);

  await page.reload();
  await page.getByRole("button", { name: "Select Warding Hymn" }).click();
  await expect(details.getByLabel("Spell range")).toHaveValue("255");
  await expect(details.getByLabel("Spell priority")).toHaveValue("7");
  await expect(details.getByLabel("Effect attack")).toHaveValue("-4");
  await expect(details.getByLabel("Effect armor")).toHaveValue("12");
  await expect(details.getByLabel("Effect AP")).toHaveValue("-3");
  await expect(details.getByLabel("Effect targets")).toHaveValue("unitsAndHeroes");
  await expect(details.getByRole("button", { name: "Save Draft" })).toBeDisabled();
});

test("editing an area-damage Spell keeps its effect shape and unsaved values through validation feedback", async ({ page }) => {
  const spellDefinition = {
    id: "custom-nova", name: "Cinder Nova", rarity: "rare", cost: 5, text: "Scorches an area.",
    kind: { type: "spell", range: 3, priority: 2, effect: { type: "areaDamage", amount: 2, radius: 1 } },
    taxonomy: { element: "fire" },
  };
  const state = await mockDraftApi(page);
  state.drafts.push({ ...structuredClone(existingDraft), id: 12, definition: spellDefinition as never });
  await page.goto("/workshop/cards");
  await page.getByRole("button", { name: "Select Cinder Nova" }).click();
  const details = page.getByRole("region", { name: "Draft details" });
  await expect(details.getByText("Spell effect: Area damage")).toBeVisible();
  await expect(details.getByLabel("Effect attack")).toHaveCount(0);

  await details.getByLabel("Effect radius").fill("256");
  await expect(details.getByRole("button", { name: "Save Draft" })).toBeDisabled();
  await expect(details.getByRole("alert").filter({ hasText: "Effect radius must be a whole number from 0 to 255." })).toBeVisible();
  expect(state.updates).toHaveLength(0);
  await expect(details.getByLabel("Effect radius")).toHaveValue("256");

  await details.getByLabel("Effect radius").fill("4");
  await details.getByLabel("Effect amount").fill("0");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("alert").filter({ hasText: "effect amount must be positive (value: 0)" })).toBeVisible();
  await expect(details.getByLabel("Effect amount")).toHaveValue("0");
  await expect(details.getByLabel("Effect radius")).toHaveValue("4");

  await details.getByLabel("Effect amount").fill("2147483647");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByText("Draft validation passed.")).toBeVisible();
  const expected = { ...spellDefinition, kind: { ...spellDefinition.kind, effect: { type: "areaDamage", amount: 2147483647, radius: 4 } } };
  expect(state.updates.at(-1)).toEqual({ draftId: 12, version: 3, definition: expected });
  await page.reload();
  await page.getByRole("button", { name: "Select Cinder Nova" }).click();
  await expect(details.getByLabel("Effect amount")).toHaveValue("2147483647");
  await expect(details.getByLabel("Effect radius")).toHaveValue("4");
  await expect(details.getByLabel("Spell range")).toHaveValue("3");
  await expect(details.getByLabel("Spell priority")).toHaveValue("2");
});

test("editing a passive-only Item's range, targets and bonuses saves and reloads exact values without adding an active effect", async ({ page }) => {
  const itemDefinition = {
    id: "custom-band", name: "Iron Band", rarity: "basic", cost: 2, text: "A sturdy ring.",
    kind: { type: "item", range: 1, passive: { type: "statBonus", attack: 0, armor: 1, maxAp: 0 } },
    taxonomy: { element: "earth", traits: ["armored"], families: ["rings"] },
  };
  const state = await mockDraftApi(page);
  state.drafts.push({ ...structuredClone(existingDraft), id: 12, definition: itemDefinition as never });
  await page.goto("/workshop/cards");
  await page.getByRole("button", { name: "Select Iron Band" }).click();
  const details = page.getByRole("region", { name: "Draft details" });
  await expect(details.getByText("Item active: None")).toBeVisible();
  await expect(details.getByLabel("Active priority")).toHaveCount(0);
  await expect(details.getByLabel("Item targets")).toHaveValue("unitsOnly");
  await details.getByLabel("Item range").fill("255");
  await details.getByLabel("Passive attack").fill("-7");
  await details.getByLabel("Passive armor").fill("2147483647");
  await details.getByLabel("Passive AP").fill("-128");
  await details.getByLabel("Item targets").selectOption("heroesOnly");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("status")).toHaveText("Draft saved (version 3).");
  const expected = {
    ...itemDefinition,
    kind: { type: "item", range: 255, targets: "heroesOnly", passive: { type: "statBonus", attack: -7, armor: 2147483647, maxAp: -128 } },
  };
  expect(state.updates).toEqual([{ draftId: 12, version: 2, definition: expected }]);

  await page.reload();
  await page.getByRole("button", { name: "Select Iron Band" }).click();
  await expect(details.getByLabel("Item range")).toHaveValue("255");
  await expect(details.getByLabel("Passive attack")).toHaveValue("-7");
  await expect(details.getByLabel("Passive armor")).toHaveValue("2147483647");
  await expect(details.getByLabel("Passive AP")).toHaveValue("-128");
  await expect(details.getByLabel("Item targets")).toHaveValue("heroesOnly");
  await expect(details.getByRole("button", { name: "Save Draft" })).toBeDisabled();
});

test("editing an active Item's effect keeps its shape, omitted priority and unsaved values through validation feedback", async ({ page }) => {
  const itemDefinition = {
    id: "custom-lance", name: "Ember Lance", rarity: "rare", cost: 4, text: "Strikes from afar.",
    kind: {
      type: "item", range: 2, targets: "unitsAndHeroes",
      passive: { type: "statBonus", attack: 1, armor: 0, maxAp: 0 },
      active: { type: "damageTarget", amount: 2, range: 3 },
    },
    taxonomy: { element: "fire" },
  };
  const state = await mockDraftApi(page);
  state.drafts.push({ ...structuredClone(existingDraft), id: 12, definition: itemDefinition as never });
  await page.goto("/workshop/cards");
  await page.getByRole("button", { name: "Select Ember Lance" }).click();
  const details = page.getByRole("region", { name: "Draft details" });
  await expect(details.getByText("Item active: Damage target")).toBeVisible();
  await expect(details.getByLabel("Active attack")).toHaveCount(0);
  await expect(details.getByLabel("Active priority")).toHaveValue("0");

  // Untouched optional priority stays absent from the saved definition.
  await details.getByLabel("Active range").fill("5");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("status")).toHaveText("Draft saved (version 3).");
  const ranged = { ...itemDefinition, kind: { ...itemDefinition.kind, active: { type: "damageTarget", amount: 2, range: 5 } } };
  expect(state.updates).toEqual([{ draftId: 12, version: 2, definition: ranged }]);

  await details.getByLabel("Active priority").fill("256");
  await expect(details.getByRole("button", { name: "Save Draft" })).toBeDisabled();
  await expect(details.getByRole("alert").filter({ hasText: "Active priority must be a whole number from 0 to 255." })).toBeVisible();
  expect(state.updates).toHaveLength(1);
  await expect(details.getByLabel("Active priority")).toHaveValue("256");

  await details.getByLabel("Active priority").fill("9");
  await details.getByLabel("Active amount").fill("0");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("alert").filter({ hasText: "active amount must be positive (value: 0)" })).toBeVisible();
  await expect(details.getByLabel("Active amount")).toHaveValue("0");
  await expect(details.getByLabel("Active priority")).toHaveValue("9");

  await details.getByLabel("Active amount").fill("6");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByText("Draft validation passed.")).toBeVisible();
  const expected = { ...itemDefinition, kind: { ...itemDefinition.kind, active: { type: "damageTarget", amount: 6, range: 5, priority: 9 } } };
  expect(state.updates.at(-1)).toEqual({ draftId: 12, version: 4, definition: expected });
  await page.reload();
  await page.getByRole("button", { name: "Select Ember Lance" }).click();
  await expect(details.getByLabel("Active amount")).toHaveValue("6");
  await expect(details.getByLabel("Active range")).toHaveValue("5");
  await expect(details.getByLabel("Active priority")).toHaveValue("9");
  await expect(details.getByLabel("Item range")).toHaveValue("2");
  await expect(details.getByLabel("Item targets")).toHaveValue("unitsAndHeroes");
});

test("editing an aura Building's numbers and target policy saves and reloads exact values with its effect shape", async ({ page }) => {
  const buildingDefinition = {
    id: "custom-banner", name: "War Banner", rarity: "advanced", cost: 3, text: "Nearby allies fight harder.",
    kind: { type: "building", effect: { type: "auraStatBonus", range: 1, targets: "unitsOnly", attack: 1, armor: 0, maxAp: 0 } },
    taxonomy: { element: "fire", traits: ["banner"], families: ["structures"] },
  };
  const state = await mockDraftApi(page);
  state.drafts.push({ ...structuredClone(existingDraft), id: 12, definition: buildingDefinition as never });
  await page.goto("/workshop/cards");
  await page.getByRole("button", { name: "Select War Banner" }).click();
  const details = page.getByRole("region", { name: "Draft details" });
  await expect(details.getByText("Building effect: Aura stat bonus")).toBeVisible();
  await expect(details.getByLabel("Effect amount")).toHaveCount(0);
  await details.getByLabel("Effect range").fill("255");
  await details.getByLabel("Effect attack").fill("-2147483648");
  await details.getByLabel("Effect armor").fill("3");
  await details.getByLabel("Effect AP").fill("127");
  await details.getByLabel("Effect targets").selectOption("unitsAndHeroes");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("status")).toHaveText("Draft saved (version 3).");
  const expected = {
    ...buildingDefinition,
    kind: { type: "building", effect: { type: "auraStatBonus", range: 255, targets: "unitsAndHeroes", attack: -2147483648, armor: 3, maxAp: 127 } },
  };
  expect(state.updates).toEqual([{ draftId: 12, version: 2, definition: expected }]);

  await page.reload();
  await page.getByRole("button", { name: "Select War Banner" }).click();
  await expect(details.getByLabel("Effect range")).toHaveValue("255");
  await expect(details.getByLabel("Effect attack")).toHaveValue("-2147483648");
  await expect(details.getByLabel("Effect armor")).toHaveValue("3");
  await expect(details.getByLabel("Effect AP")).toHaveValue("127");
  await expect(details.getByLabel("Effect targets")).toHaveValue("unitsAndHeroes");
  await expect(details.getByRole("button", { name: "Save Draft" })).toBeDisabled();
});

test("editing an activated Building keeps its shape, target policy and unsaved values through validation feedback", async ({ page }) => {
  const buildingDefinition = {
    id: "custom-shrine", name: "Mending Shrine", rarity: "rare", cost: 4, text: "Heals a nearby ally.",
    kind: { type: "building", effect: { type: "activatedHeal", range: 2, amount: 3, targets: "heroesOnly" } },
    taxonomy: { element: "water" },
  };
  const state = await mockDraftApi(page);
  state.drafts.push({ ...structuredClone(existingDraft), id: 12, definition: buildingDefinition as never });
  await page.goto("/workshop/cards");
  await page.getByRole("button", { name: "Select Mending Shrine" }).click();
  const details = page.getByRole("region", { name: "Draft details" });
  await expect(details.getByText("Building effect: Activated heal")).toBeVisible();
  await expect(details.getByLabel("Effect attack")).toHaveCount(0);
  await expect(details.getByLabel("Effect targets")).toHaveValue("heroesOnly");

  await details.getByLabel("Effect range").fill("256");
  await expect(details.getByRole("button", { name: "Save Draft" })).toBeDisabled();
  await expect(details.getByRole("alert").filter({ hasText: "Effect range must be a whole number from 0 to 255." })).toBeVisible();
  expect(state.updates).toHaveLength(0);

  await details.getByLabel("Effect range").fill("4");
  await details.getByLabel("Effect amount").fill("0");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("alert").filter({ hasText: "effect amount must be positive (value: 0)" })).toBeVisible();
  await expect(details.getByLabel("Effect amount")).toHaveValue("0");
  await expect(details.getByLabel("Effect range")).toHaveValue("4");

  await details.getByLabel("Effect amount").fill("5");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByText("Draft validation passed.")).toBeVisible();
  const expected = { ...buildingDefinition, kind: { type: "building", effect: { type: "activatedHeal", range: 4, amount: 5, targets: "heroesOnly" } } };
  expect(state.updates.at(-1)).toEqual({ draftId: 12, version: 3, definition: expected });
  await page.reload();
  await page.getByRole("button", { name: "Select Mending Shrine" }).click();
  await expect(details.getByLabel("Effect range")).toHaveValue("4");
  await expect(details.getByLabel("Effect amount")).toHaveValue("5");
  await expect(details.getByLabel("Effect targets")).toHaveValue("heroesOnly");
});

test("new-card templates create, save and reload a Unit, Spell, Item and Building Draft", async ({ page }) => {
  const state = await mockDraftApi(page);
  await page.goto("/workshop/cards");
  const details = page.getByRole("region", { name: "Draft details" });
  for (const [kind, name] of [["Unit", "New Unit"], ["Spell", "New Spell"], ["Item", "New Item"], ["Building", "New Building"]]) {
    await page.getByLabel("Card kind").selectOption({ label: kind });
    await page.getByRole("button", { name: "Create new Card" }).click();
    await expect(details.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(details.locator("dl").getByText(kind, { exact: true })).toBeVisible();
  }
  expect(state.created.map((definition) => definition.kind.type)).toEqual(["unit", "spell", "item", "building"]);
  for (const definition of state.created) expect(definition.id).toMatch(/^custom-[a-f0-9-]+$/);
  expect(state.created[2].kind).toEqual({ type: "item", range: 2, targets: "unitsOnly", passive: { type: "statBonus", attack: 1, armor: 0, maxAp: 0 } });

  // Precise edits on a template-created Unit survive save and reload.
  await page.getByRole("button", { name: "Select New Unit" }).click();
  await details.getByLabel("Card name").fill("Template Warden");
  await details.getByLabel("Unit armor").fill("17");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("status")).toHaveText("Draft saved (version 2).");
  expect(state.updates).toEqual([{ draftId: 11, version: 1, definition: { ...state.created[0], name: "Template Warden", kind: { ...state.created[0].kind, armor: 17 } } }]);

  await page.reload();
  await page.getByRole("button", { name: "Select Template Warden" }).click();
  await expect(details.getByLabel("Unit armor")).toHaveValue("17");
  for (const [kind, name] of [["Spell", "New Spell"], ["Item", "New Item"], ["Building", "New Building"]]) {
    await page.getByRole("button", { name: `Select ${name}` }).click();
    await expect(details.locator("dl").getByText(kind, { exact: true })).toBeVisible();
  }
});

test("JSON source and form edit the same Draft definition, survive save and reload, and recover from malformed source", async ({ page }) => {
  const spellDefinition = {
    id: "custom-ward", name: "Warding Hymn", rarity: "advanced", cost: 3, text: "Steadies allies.",
    kind: { type: "spell", range: 2, priority: 1, effect: { type: "statBuff", attack: 1, armor: 2, maxAp: 0, targets: "unitsOnly" } },
    taxonomy: { element: "light", traits: ["support"], families: ["hymns"] },
  };
  const state = await mockDraftApi(page);
  state.drafts.push({ ...structuredClone(existingDraft), id: 12, definition: spellDefinition as never });
  await page.goto("/workshop/cards");
  await page.getByRole("button", { name: "Select Warding Hymn" }).click();
  const details = page.getByRole("region", { name: "Draft details" });
  const source = details.getByLabel("Card definition JSON");
  const sourceDefinition = async () => JSON.parse(await source.inputValue());

  // Form → source: the full definition, including taxonomy and target policy, appears with the form's exact edits.
  await details.getByLabel("Effect armor").fill("2147483647");
  await details.getByRole("tab", { name: "Source (JSON)" }).click();
  const formEdited = { ...spellDefinition, kind: { ...spellDefinition.kind, effect: { ...spellDefinition.kind.effect, armor: 2147483647 } } };
  expect(await sourceDefinition()).toEqual(formEdited);

  // Malformed source is reported with its position and never replaces the last valid definition.
  await source.fill(definitionText({ ...formEdited, cost: 9 }).replace('"cost": 9,', '"cost": 9'));
  await expect(details.getByRole("alert").filter({ hasText: "JSON syntax error" })).toContainText("line");
  await expect(details.getByRole("button", { name: "Save Draft" })).toBeDisabled();
  await expect(details.getByRole("tab", { name: "Form" })).toBeDisabled();
  await details.getByRole("button", { name: "Restore last valid source" }).click();
  expect(await sourceDefinition()).toEqual(formEdited);
  // A well-formed object the form cannot show is reported without replacing the definition either.
  await source.fill(definitionText({ ...formEdited, kind: { ...formEdited.kind, effect: { type: "meteor", amount: 3 } } }));
  await expect(details.getByRole("alert").filter({ hasText: "must be a supported Spell effect" })).toBeVisible();
  await details.getByRole("button", { name: "Restore last valid source" }).click();

  // Source → form → save → reload keeps every exact value.
  const sourceEdited = {
    ...formEdited, name: "Warding Chorus", cost: 0, rarity: "rare",
    kind: { type: "spell", range: 255, priority: 0, effect: { type: "statBuff", attack: -2147483648, armor: 2147483647, maxAp: -128, targets: "heroesOnly" } },
  };
  await source.fill(definitionText(sourceEdited));
  await expect(details.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Select Warding Hymn" })).toContainText("Unsaved changes");
  await details.getByRole("tab", { name: "Form" }).click();
  await expect(details.getByLabel("Card name")).toHaveValue("Warding Chorus");
  await expect(details.getByLabel("Spell range")).toHaveValue("255");
  await expect(details.getByLabel("Effect attack")).toHaveValue("-2147483648");
  await expect(details.getByLabel("Effect AP")).toHaveValue("-128");
  await expect(details.getByLabel("Effect targets")).toHaveValue("heroesOnly");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("status")).toHaveText("Draft saved (version 3).");
  expect(state.updates).toEqual([{ draftId: 12, version: 2, definition: sourceEdited }]);

  await page.reload();
  await page.getByRole("button", { name: "Select Warding Chorus" }).click();
  await expect(details.getByLabel("Effect armor")).toHaveValue("2147483647");
  await details.getByRole("tab", { name: "Source (JSON)" }).click();
  expect(await sourceDefinition()).toEqual(sourceEdited);
  await expect(details.getByRole("button", { name: "Save Draft" })).toBeDisabled();
});

test("the live Card preview follows unsaved edits and never shows rules text for an invalid Spell", async ({ page }) => {
  const spellDefinition = {
    id: "custom-bolt", name: "Ember Bolt", rarity: "advanced", cost: 2, text: "Smells of ash.",
    kind: { type: "spell", range: 3, priority: 2, effect: { type: "damage", amount: 2 } },
  };
  const state = await mockDraftApi(page);
  state.drafts.push({ ...structuredClone(existingDraft), id: 12, definition: spellDefinition as never });
  await page.goto("/workshop/cards");
  await page.getByRole("button", { name: "Select Ember Bolt" }).click();
  const details = page.getByRole("region", { name: "Draft details" });
  const preview = details.getByRole("figure", { name: "Card preview" });
  await expect(preview).toContainText("Priority 2. Range 3. Deal 2 damage.");
  await expect(preview).toContainText("Smells of ash.");

  await details.getByLabel("Effect amount").fill("5");
  await details.getByLabel("Card name").fill("Ember Lance");
  await details.getByLabel("Card text").fill("Burns twice as hot.");
  await expect(preview).toContainText("Priority 2. Range 3. Deal 5 damage.");
  await expect(preview).toContainText("Ember Lance");
  await expect(preview).toContainText("Burns twice as hot.");
  expect(state.updates).toHaveLength(0);

  await details.getByLabel("Effect amount").fill("0");
  await expect(details.getByRole("alert")).toContainText("effect amount must be positive (value: 0)");
  await expect(preview).toContainText("Not playable");
  await expect(preview).not.toContainText("Deal");
  expect(state.updates).toHaveLength(0);
});

test("the Card Workshop URL restores the selected Draft and editor tab, follows back/forward and guards unsaved edits", async ({ page }) => {
  const state = await mockDraftApi(page);
  state.drafts.push({ ...structuredClone(existingDraft), id: 12, definition: { ...existingDraft.definition, id: "custom-second", name: "Second Guardian", cost: 3 } });
  const details = page.getByRole("region", { name: "Draft details" });

  // Direct navigation restores selection and tab, and reload keeps them.
  await page.goto("/workshop/cards?draft=12&view=source");
  await expect(details.getByRole("heading", { name: "Second Guardian" })).toBeVisible();
  await expect(details.getByRole("tab", { name: "Source (JSON)" })).toHaveAttribute("aria-selected", "true");
  await page.reload();
  await expect(details.getByRole("heading", { name: "Second Guardian" })).toBeVisible();
  await expect(details.getByLabel("Card definition JSON")).toBeVisible();

  // Selection and tab changes are history entries; back/forward follow them and keep unsaved edits.
  await details.getByRole("tab", { name: "Form" }).click();
  await expect(page).toHaveURL(/\/workshop\/cards\?draft=12$/);
  await details.getByLabel("Card name").fill("Edited Guardian");
  await page.getByRole("button", { name: "Select Existing Guardian" }).click();
  await expect(page).toHaveURL(/\/workshop\/cards\?draft=10$/);
  await expect(details.getByRole("heading", { name: "Existing Guardian" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/workshop\/cards\?draft=12$/);
  await expect(details.getByLabel("Card name")).toHaveValue("Edited Guardian");
  await page.goBack();
  await expect(details.getByRole("tab", { name: "Source (JSON)" })).toHaveAttribute("aria-selected", "true");
  expect(JSON.parse(await details.getByLabel("Card definition JSON").inputValue()).name).toBe("Edited Guardian");
  await page.goForward();
  await expect(details.getByLabel("Card name")).toHaveValue("Edited Guardian");

  // Leaving the Card Workshop with unsaved edits asks first; declining keeps the editor and its URL.
  page.once("dialog", (dialog) => void dialog.dismiss());
  await page.getByRole("button", { name: "Decks", exact: true }).first().click();
  await expect(page).toHaveURL(/\/workshop\/cards\?draft=12$/);
  await expect(details.getByLabel("Card name")).toHaveValue("Edited Guardian");
  expect(state.updates).toHaveLength(0);
  await details.getByRole("button", { name: "Discard unsaved changes" }).click();

  // Back while the JSON source does not parse asks first; declining keeps the unparsed text in place.
  await details.getByRole("tab", { name: "Source (JSON)" }).click();
  await expect(page).toHaveURL(/\/workshop\/cards\?draft=12&view=source$/);
  await details.getByLabel("Card definition JSON").fill("{ not json");
  // The page (not just the source editor) has registered the problem once it disables the Form tab.
  await expect(details.getByRole("tab", { name: "Form" })).toBeDisabled();
  page.once("dialog", (dialog) => void dialog.dismiss());
  await page.goBack();
  await expect(page).toHaveURL(/\/workshop\/cards\?draft=12&view=source$/);
  await expect(details.getByLabel("Card definition JSON")).toHaveValue("{ not json");

  // Missing and malformed links explain themselves without selecting another Draft.
  await page.goto("/workshop/cards?draft=99");
  await expect(details.getByRole("alert")).toContainText("Draft 99 is not one of your Drafts.");
  await page.goto("/workshop/cards?draft=guardian");
  await expect(details.getByRole("alert")).toContainText("invalid Draft (“guardian”)");
  await page.getByRole("button", { name: "Select Existing Guardian" }).click();
  await expect(details.getByRole("heading", { name: "Existing Guardian" })).toBeVisible();
});

test("mechanic-aware Library search filters Drafts, survives reload and explains invalid syntax", async ({ page }) => {
  const state = await mockDraftApi(page);
  state.drafts.push({ ...structuredClone(existingDraft), id: 12, definition: {
    id: "custom-spell", name: "Ember Volley", rarity: "advanced", cost: 3, text: "Burns a target.",
    kind: { type: "spell", range: 3, priority: 4, effect: { type: "damage", amount: 2 } }, taxonomy: { element: "fire" },
  } as never });
  await page.goto("/workshop/cards");
  const library = page.getByRole("region", { name: "Account Drafts" });
  const search = library.getByRole("searchbox", { name: "Search Drafts" });
  await search.fill("effect:damage range>=2 tag:fire");
  await search.press("Enter");
  await expect(page).toHaveURL(/q=effect%3Adamage\+range%3E%3D2\+tag%3Afire/);
  await expect(library.getByRole("button", { name: "Select Ember Volley" })).toBeVisible();
  await expect(library.getByRole("button", { name: "Select Existing Guardian" })).toHaveCount(0);
  await page.reload();
  await expect(search).toHaveValue("effect:damage range>=2 tag:fire");
  await expect(library.getByRole("status")).toHaveText("Showing 1 of 2 Drafts.");
  await search.fill("trigger:onPlay");
  await search.press("Enter");
  await expect(library.getByRole("alert")).toContainText("trigger: cannot be searched");
  await expect(library.getByRole("button", { name: /^Select / })).toHaveCount(2);
});

test("autosaved edits survive a reload, are never saved on their own and never overwrite a newer saved Draft", async ({ page }) => {
  const state = await mockDraftApi(page);
  await page.goto("/workshop/cards?draft=10");
  const details = page.getByRole("region", { name: "Draft details" });
  await details.getByLabel("Card name").fill("Recovered Guardian");
  await expect(details.getByText("Unsaved changes · autosaved on this device.")).toBeVisible();

  // Reload recovers the edits without writing them.
  await page.reload();
  await expect(details.getByLabel("Card name")).toHaveValue("Recovered Guardian");
  await expect(details.getByRole("note")).toContainText("Recovered unsaved edits autosaved");
  expect(state.updates).toHaveLength(0);

  // Another tab saves a newer version; the next reload recovers the edits as a conflict.
  Object.assign(state.drafts[0], { version: 3, definition: { ...state.drafts[0].definition, cost: 7 } });
  await page.reload();
  await expect(details.getByRole("alert")).toContainText("made against version 2, but the Draft is now saved as version 3");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("alert")).toContainText("current version is 3");
  expect(state.drafts[0].definition.name).toBe("Existing Guardian");

  await details.getByRole("button", { name: "Load latest saved version" }).click();
  await expect(details.getByLabel("Mana cost")).toHaveValue("7");
  await details.getByRole("button", { name: "Save Draft" }).click();
  await expect(details.getByRole("status")).toHaveText("Draft saved (version 4).");
  expect(state.updates.at(-1)).toEqual({ draftId: 10, version: 3, definition: { ...existingDraft.definition, name: "Recovered Guardian", cost: 7 } });

  // Nothing is left to recover once saved.
  await page.reload();
  await expect(details.getByRole("heading", { name: "Recovered Guardian" })).toBeVisible();
  await expect(details.getByText("Unsaved changes · autosaved on this device.")).toHaveCount(0);
});

function definitionText(definition: unknown) {
  return JSON.stringify(definition, null, 2);
}

// Stands in for the core's diagnostics and mechanical text; the real ones are covered by rune-lanes-core and backend tests.
type StandInDefinition = { kind: any };

function standInValidationErrors({ kind }: StandInDefinition) {
  if (kind.type === "unit" && kind.armor <= 0) return [{ code: "nonPositiveValue", field: "kind.armor", value: kind.armor }];
  if (kind.type === "spell" && "amount" in kind.effect && kind.effect.amount <= 0) return [{ code: "nonPositiveValue", field: "kind.effect.amount", value: kind.effect.amount }];
  if (kind.type === "item" && kind.active && "amount" in kind.active && kind.active.amount <= 0) return [{ code: "nonPositiveValue", field: "kind.active.amount", value: kind.active.amount }];
  if (kind.type === "building" && "amount" in kind.effect && kind.effect.amount <= 0) return [{ code: "nonPositiveValue", field: "kind.effect.amount", value: kind.effect.amount }];
  return [];
}

function standInMechanicalText({ kind }: StandInDefinition) {
  if (kind.type === "unit") return `${kind.attack} attack / ${kind.armor} armor / ${kind.maxAp} AP.`;
  if (kind.type === "spell") return `Priority ${kind.priority}. Range ${kind.range}. ${"amount" in kind.effect ? `Deal ${kind.effect.amount} damage.` : "Stand-in effect."}`;
  return `Stand-in ${kind.type} rules text.`;
}

async function mockDraftApi(page: Page) {
  const created: typeof officialDefinition[] = [];
  const updates: { draftId: number; version: number; definition: Record<string, unknown> }[] = [];
  const state = {
    drafts: [structuredClone(existingDraft)] as (typeof existingDraft)[], created, updates,
    accountId: 1, failLoad: false, failSource: false, failCreate: false, failUpdate: false,
    previews: [] as Record<string, unknown>[],
    /** Published revisions by local Card ID, newest first. */
    revisions: {} as Record<string, { revision: { id: { cardId: string; revision: number }; definition: Record<string, unknown> }; createdAt: number }[]>,
  };
  await page.addInitScript(() => {
    if (!localStorage.getItem("rune-lanes-auth-token")) localStorage.setItem("rune-lanes-auth-token", "draft-owner");
  });
  await page.route("**://*/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/auth/me") {
      await route.fulfill({ json: {
        id: state.accountId, handle: "draft-owner", email: "draft-owner@example.com", displayName: "Draft Owner",
        avatar: { symbol: "spark", color: "emerald" }, preferredHeroType: "runekeeper", boardVisualMode: "2d",
        progressionSummary: { totalXp: 0, level: 1, currentLevelXp: 0, nextLevelXp: 100, xpIntoLevel: 0, xpToNextLevel: 100, runeSlots: 1 },
      } });
    } else if (path === "/api/preferences") {
      await route.fulfill({ json: { theme: "system", motion: "system", animationSpeed: "normal", boardScale: "normal", hotkeys: [], updatedAt: null } });
    } else if (path === "/api/catalog/cards") {
      const { taxonomy: _taxonomy, ...catalogDefinition } = officialDefinition;
      await route.fulfill({ json: { cards: [{ ...catalogDefinition, templateId: "stoneguard", copyCount: 4, artKey: "stoneguard", artPath: "/card-art/stoneguard.svg" }] } });
    } else if (path === "/api/card-transfers/stoneguard/1") {
      expect(request.headers().authorization).toBe("Bearer draft-owner");
      if (state.failSource) {
        await route.fulfill({ status: 503, json: { message: "Official Card temporarily unavailable" } });
        return;
      }
      await route.fulfill({ json: { schemaVersion: 1, revision: { id: { cardId: "stoneguard", revision: 1 }, definition: officialDefinition } } });
    } else if (path === "/api/card-definitions/preview") {
      const { definition } = request.postDataJSON();
      state.previews.push(definition);
      const validationErrors = standInValidationErrors(definition);
      await route.fulfill({ json: { validationErrors, mechanicalText: validationErrors.length === 0 ? standInMechanicalText(definition) : null } });
    } else if (path.startsWith("/api/card-revisions/")) {
      const cardId = decodeURIComponent(path.slice("/api/card-revisions/".length));
      await route.fulfill({ json: { cardId, revisions: state.revisions[cardId] ?? [] } });
    } else if (/^\/api\/card-drafts\/\d+$/.test(path)) {
      expect(request.headers().authorization).toBe("Bearer draft-owner");
      const draft = state.drafts.find((entry) => entry.id === Number(path.split("/").pop()));
      if (!draft) {
        await route.fulfill({ status: 404, json: { message: "Card workshop content was not found." } });
      } else if (request.method() === "PATCH") {
        const { version, definition } = request.postDataJSON();
        state.updates.push({ draftId: draft.id, version, definition });
        if (state.failUpdate) {
          await route.fulfill({ status: 503, json: { message: "Draft storage temporarily unavailable" } });
        } else if (version !== draft.version) {
          await route.fulfill({ status: 409, json: { message: `Card draft changed since version ${version}; current version is ${draft.version}.` } });
        } else {
          const validationErrors = standInValidationErrors(definition);
          Object.assign(draft, { version: draft.version + 1, definition, validationErrors, updatedAt: draft.updatedAt + 1 });
          await route.fulfill({ json: draft });
        }
      } else {
        await route.fulfill({ json: draft });
      }
    } else if (path === "/api/card-drafts") {
      expect(request.headers().authorization).toBe(state.accountId === 1 ? "Bearer draft-owner" : "Bearer draft-other");
      if (request.method() === "POST") {
        if (state.failCreate) {
          await route.fulfill({ status: 503, json: { message: "Draft could not be saved" } });
          return;
        }
        const { definition } = request.postDataJSON();
        state.created.push(definition);
        const draft = { ...structuredClone(existingDraft), id: 10 + created.length, version: 1, catalogId: definition.id, definition };
        state.drafts.push(draft);
        await route.fulfill({ json: draft });
      } else {
        if (state.failLoad) {
          await route.fulfill({ status: 503, json: { message: "Draft list temporarily unavailable" } });
          return;
        }
        await route.fulfill({ json: { drafts: state.accountId === 1 ? state.drafts : [] } });
      }
    } else {
      await route.fulfill({ status: 404, json: { message: `Unexpected API request: ${path}` } });
    }
  });
  return state;
}
