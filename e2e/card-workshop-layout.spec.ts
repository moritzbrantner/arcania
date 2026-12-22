import { expect, test, type Locator, type Page } from "@playwright/test";

// Accessible, responsive Library / Edit / Preview layout of the Card Workshop (#218). Editing, recovery and shortcut
// behaviour are covered by their own specs; this one checks reachability, labels, focus order and scrolling.

const baseDefinition = {
  id: "custom-guardian", name: "Guardian", rarity: "basic", cost: 5,
  text: "A steady defender.", kind: { type: "unit", attack: 1, armor: 4, maxAp: 2 },
};
const DRAFT_NAMES = ["Ash Guardian", "Brook Guardian", "Cinder Guardian", "Dune Guardian"];

const VIEWPORTS = [
  { name: "phone", width: 390, height: 844, columns: 1 },
  { name: "tablet", width: 768, height: 1024, columns: 2 },
  { name: "desktop", width: 1280, height: 800, columns: 2 },
];

test("a complete Draft authoring journey works with the keyboard alone", async ({ page }) => {
  const state = await mockWorkshopApi(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/workshop/cards");
  await expect(page.getByRole("heading", { name: "Card Drafts", exact: true })).toBeVisible();

  // Library: search, then open a Draft. Opening moves focus to the Draft's editor.
  await tabTo(page, page.getByRole("searchbox", { name: "Search Drafts" }));
  await page.keyboard.type("Cinder");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Showing 1 of 4 Drafts." })).toBeVisible();
  await tabTo(page, page.getByRole("button", { name: "Select Cinder Guardian" }));
  await expect(page.getByRole("button", { name: "Select Cinder Guardian" })).toHaveAccessibleDescription("5 Mana · Unit");
  await page.keyboard.press("Enter");
  const details = page.getByRole("region", { name: "Draft details" });
  await expect(details.getByRole("heading", { name: "Cinder Guardian", level: 2 })).toBeFocused();

  // Edit view tabs: one Tab stop, arrows switch between Form and Source (JSON).
  await page.keyboard.press("Tab");
  const formTab = details.getByRole("tab", { name: "Form" });
  const sourceTab = details.getByRole("tab", { name: "Source (JSON)" });
  await expect(formTab).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(sourceTab).toBeFocused();
  await expect(sourceTab).toHaveAttribute("aria-selected", "true");
  await expect(details.getByRole("tabpanel", { name: "Source (JSON)" }).getByLabel("Card definition JSON")).toBeVisible();
  await page.keyboard.press("Home");
  await expect(formTab).toBeFocused();
  await expect(formTab).toHaveAttribute("aria-selected", "true");

  // Tab leaves the tablist straight into the Form panel, in reading order.
  await page.keyboard.press("Tab");
  const panel = details.getByRole("tabpanel", { name: "Form" });
  await expect(panel.getByLabel("Card name")).toBeFocused();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Cinder Warden");
  const order = await focusOrder(page, 6);
  expect(order).toEqual(["Card text (flavor, shown with the rules text)", "Rarity", "Mana cost", "Unit attack", "Unit armor", "Unit AP"]);
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("3");
  await expect(details.getByRole("figure", { name: "Card preview" })).toContainText("Cinder Warden");

  // The edit history and Save Draft follow the fields; nothing is published by editing.
  await page.keyboard.press("Tab");
  await expect(details.getByRole("button", { name: "Undo" })).toBeFocused();
  await tabTo(page, details.getByRole("button", { name: "Save Draft" }));
  await page.keyboard.press("Enter");
  await expect(details.getByRole("status").filter({ hasText: "Draft saved (version 2)." })).toBeVisible();
  expect(state.updates).toEqual([{ draftId: 3, version: 1, definition: { ...baseDefinition, id: "custom-3", name: "Cinder Warden", kind: { ...baseDefinition.kind, maxAp: 3 } } }]);
});

for (const viewport of VIEWPORTS) {
  test(`the Library, editor and preview are labelled and reachable on a ${viewport.name} viewport`, async ({ page }, testInfo) => {
    await mockWorkshopApi(page);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/workshop/cards");
    const library = page.getByRole("region", { name: "Account Drafts" });
    const details = page.getByRole("region", { name: "Draft details" });
    await expect(library.getByRole("button", { name: "Select Dune Guardian" })).toBeVisible();

    // Opening a Draft brings its editor into view, even where it sits below the Library.
    await library.getByRole("button", { name: "Select Dune Guardian" }).click();
    const heading = details.getByRole("heading", { name: "Dune Guardian", level: 2 });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();

    // Single column on phones, Library beside the editor from tablet width up; never horizontal scrolling.
    const [libraryBox, detailsBox] = [await library.boundingBox(), await details.boundingBox()];
    expect(libraryBox && detailsBox).toBeTruthy();
    if (viewport.columns === 1) expect(detailsBox!.y).toBeGreaterThanOrEqual(libraryBox!.y + libraryBox!.height);
    else expect(detailsBox!.x).toBeGreaterThanOrEqual(libraryBox!.x + libraryBox!.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // Every form control on the page has an accessible name, and the editing controls fit the viewport.
    expect(await unlabelledControls(page)).toEqual([]);
    await expect(details.getByRole("figure", { name: "Card preview" })).toBeVisible();
    for (const control of [
      details.getByLabel("Card name"), details.getByLabel("Mana cost"), details.getByLabel("Unit AP"),
      details.getByRole("button", { name: "Undo" }), details.getByRole("button", { name: "Save Draft" }),
    ]) {
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport({ ratio: 1 });
      const box = await control.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
      expect(box!.height).toBeGreaterThanOrEqual(40);
    }

    // The page scrolls normally back to the Library; no panel traps the scroll position.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(library.getByRole("searchbox", { name: "Search Drafts" })).toBeInViewport();
    await details.getByLabel("Mana cost").fill("6");
    await expect(details.getByRole("button", { name: "Save Draft" })).toBeEnabled();
    await expect(library.getByRole("button", { name: "Select Dune Guardian" })).toHaveAccessibleDescription("5 Mana · Unit · Unsaved changes");
    await page.screenshot({ path: testInfo.outputPath(`card-workshop-${viewport.name}.png`), fullPage: true });
  });
}

/** Presses Tab until `target` has focus, failing after `limit` presses. */
async function tabTo(page: Page, target: Locator, limit = 40) {
  for (let presses = 0; presses < limit; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

/** Accessible names (label text) of the next `count` controls reached with Tab. */
async function focusOrder(page: Page, count: number) {
  const names: string[] = [];
  for (let index = 0; index < count; index += 1) {
    await page.keyboard.press("Tab");
    names.push(await page.evaluate(() => {
      const element = document.activeElement as HTMLInputElement | null;
      return element?.labels?.[0]?.querySelector("span")?.textContent ?? element?.getAttribute("aria-label") ?? element?.textContent ?? "";
    }));
  }
  return names;
}

async function unlabelledControls(page: Page) {
  return page.evaluate(() => [...document.querySelectorAll<HTMLElement>("main input, main select, main textarea, main button")]
    .filter((element) => {
      const labelled = (element as HTMLInputElement).labels?.length || element.getAttribute("aria-label") || element.getAttribute("aria-labelledby");
      return !labelled && !(element.tagName === "BUTTON" && element.textContent?.trim());
    })
    .map((element) => element.outerHTML.slice(0, 80)));
}

async function mockWorkshopApi(page: Page) {
  const drafts = DRAFT_NAMES.map((name, index) => ({
    id: index + 1, version: 1, catalogId: `custom-${index + 1}`, sourceRevision: null,
    definition: { ...baseDefinition, id: `custom-${index + 1}`, name }, validationErrors: [], createdAt: 1, updatedAt: 1,
  }));
  const state = { drafts, updates: [] as { draftId: number; version: number; definition: unknown }[] };
  await page.addInitScript(() => localStorage.setItem("rune-lanes-auth-token", "workshop-owner"));
  await page.route("**://*/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/auth/me") {
      await route.fulfill({ json: {
        id: 1, handle: "workshop-owner", email: "workshop-owner@example.com", displayName: "Workshop Owner",
        avatar: { symbol: "spark", color: "emerald" }, preferredHeroType: "runekeeper", boardVisualMode: "2d",
        progressionSummary: { totalXp: 0, level: 1, currentLevelXp: 0, nextLevelXp: 100, xpIntoLevel: 0, xpToNextLevel: 100, runeSlots: 1 },
      } });
    } else if (path === "/api/preferences") {
      await route.fulfill({ json: { theme: "system", motion: "system", animationSpeed: "normal", boardScale: "normal", hotkeys: [], updatedAt: null } });
    } else if (path === "/api/catalog/cards") {
      await route.fulfill({ json: { cards: [{ ...baseDefinition, id: "stoneguard", name: "Stoneguard", templateId: "stoneguard", copyCount: 4, artKey: "stoneguard", artPath: "/card-art/stoneguard.svg" }] } });
    } else if (path === "/api/card-definitions/preview") {
      const { definition } = request.postDataJSON();
      await route.fulfill({ json: { validationErrors: [], mechanicalText: `${definition.kind.attack} attack / ${definition.kind.armor} armor / ${definition.kind.maxAp} AP.` } });
    } else if (path.startsWith("/api/card-revisions/")) {
      await route.fulfill({ json: { cardId: decodeURIComponent(path.slice("/api/card-revisions/".length)), revisions: [] } });
    } else if (path === "/api/card-drafts") {
      await route.fulfill({ json: { drafts: state.drafts } });
    } else if (/^\/api\/card-drafts\/\d+$/.test(path) && request.method() === "PATCH") {
      const draft = state.drafts.find((entry) => entry.id === Number(path.split("/").pop()))!;
      const { version, definition } = request.postDataJSON();
      state.updates.push({ draftId: draft.id, version, definition });
      Object.assign(draft, { version: draft.version + 1, definition, updatedAt: draft.updatedAt + 1 });
      await route.fulfill({ json: draft });
    } else {
      await route.fulfill({ status: 404, json: { message: `Unexpected API request: ${path}` } });
    }
  });
  return state;
}
