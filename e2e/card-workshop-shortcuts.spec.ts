import { expect, test, type Page } from "@playwright/test";

const draft = {
  id: 10, version: 2, catalogId: "custom-local", sourceRevision: null,
  definition: {
    id: "custom-local", name: "Existing Guardian", rarity: "basic", cost: 5, text: "A steady defender.",
    kind: { type: "unit", attack: 1, armor: 4, maxAp: 2 },
  },
  validationErrors: [], createdAt: 1, updatedAt: 2,
};

test("keyboard shortcuts step numbers, move Draft history outside free text and save from any field", async ({ page }) => {
  const updates = await mockShortcutApi(page);
  await page.goto("/workshop/cards?draft=10");
  const details = page.getByRole("region", { name: "Draft details" });
  const attack = details.getByLabel("Unit attack");
  await expect(attack).toHaveValue("1");

  // Shift+Arrow steps by 10 through the shared runtime; plain arrows keep the browser's exact step of 1.
  await attack.focus();
  await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(attack).toHaveValue("22");
  await expect(page.getByRole("button", { name: "Select Existing Guardian" })).toContainText("Unsaved changes");

  // Free text keeps the browser's own undo: Draft history does not move.
  await details.getByLabel("Card text (flavor, shown with the rules text)").focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(attack).toHaveValue("22");

  // Elsewhere the semantic commands move Draft history; one field's consecutive steps are one history step.
  await details.getByLabel("Rarity").focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(attack).toHaveValue("1");
  await expect(details.getByRole("button", { name: "Save Draft" })).toBeDisabled();
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(attack).toHaveValue("22");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("Control+y");
  await expect(attack).toHaveValue("22");

  // Saving works from inside free text, never as the browser's "save page".
  await details.getByLabel("Card name").focus();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(details.getByRole("status")).toHaveText("Draft saved (version 3).");
  expect(updates).toEqual([{ version: 2, definition: { ...draft.definition, kind: { ...draft.definition.kind, attack: 22 } } }]);
  await page.keyboard.press("ControlOrMeta+s");
  expect(updates).toHaveLength(1);

  await page.reload();
  await expect(details.getByLabel("Unit attack")).toHaveValue("22");
});

async function mockShortcutApi(page: Page) {
  const stored = structuredClone(draft);
  const updates: { version: number; definition: unknown }[] = [];
  await page.addInitScript(() => localStorage.setItem("rune-lanes-auth-token", "draft-owner"));
  await page.route("**://*/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/auth/me") {
      await route.fulfill({ json: {
        id: 1, handle: "draft-owner", email: "draft-owner@example.com", displayName: "Draft Owner",
        avatar: { symbol: "spark", color: "emerald" }, preferredHeroType: "runekeeper", boardVisualMode: "2d",
        progressionSummary: { totalXp: 0, level: 1, currentLevelXp: 0, nextLevelXp: 100, xpIntoLevel: 0, xpToNextLevel: 100, runeSlots: 1 },
      } });
    } else if (path === "/api/preferences") {
      await route.fulfill({ json: { theme: "system", motion: "system", animationSpeed: "normal", boardScale: "normal", hotkeys: [], updatedAt: null } });
    } else if (path === "/api/catalog/cards") {
      await route.fulfill({ json: { cards: [] } });
    } else if (path === "/api/card-definitions/preview") {
      const { definition } = request.postDataJSON();
      await route.fulfill({ json: { validationErrors: [], mechanicalText: `${definition.kind.attack} attack.` } });
    } else if (path.startsWith("/api/card-revisions/")) {
      await route.fulfill({ json: { cardId: decodeURIComponent(path.slice("/api/card-revisions/".length)), revisions: [] } });
    } else if (path === "/api/card-drafts/10" && request.method() === "PATCH") {
      const { version, definition } = request.postDataJSON();
      updates.push({ version, definition });
      Object.assign(stored, { version: stored.version + 1, definition, updatedAt: stored.updatedAt + 1 });
      await route.fulfill({ json: stored });
    } else if (path === "/api/card-drafts/10") {
      await route.fulfill({ json: stored });
    } else if (path === "/api/card-drafts") {
      await route.fulfill({ json: { drafts: [stored] } });
    } else {
      await route.fulfill({ status: 404, json: { message: `Unexpected API request: ${path}` } });
    }
  });
  return updates;
}
