import { expect, test, type Page } from "@playwright/test";

// Card artwork authoring (#230): upload or pick artwork for a published revision, crop it and check it in the Card frame.
// The API is mocked here; backend storage and validation are covered by `backend/src/main_tests/card_artwork.rs`.

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAFElEQVR4nGP4H8AARwwB/xGIehIALpwp4b6f3H4AAAAASUVORK5CYII=", "base64");
const definition = {
  id: "custom-guardian", name: "Ash Guardian", rarity: "basic", cost: 5,
  text: "A steady defender.", kind: { type: "unit", attack: 1, armor: 4, maxAp: 2 },
};
const revisionId = { cardId: "custom-ash", revision: 1 };

test("an author uploads, crops and previews artwork without changing the published revision", async ({ page }, testInfo) => {
  const state = await mockArtworkApi(page);
  await page.goto("/workshop/cards");
  await page.getByRole("button", { name: "Select Ash Guardian" }).click();
  const details = page.getByRole("region", { name: "Draft details" });
  await details.getByRole("button", { name: "Open artwork editor" }).click();
  const artwork = details.getByRole("region", { name: "Card artwork" });
  await expect(artwork.getByText("Revision 1", { exact: true })).toBeVisible();
  await expect(artwork.getByLabel("Artwork identity")).toHaveValue("new");
  const frame = artwork.getByRole("figure", { name: "Card frame preview" });
  await expect(frame).toContainText("Ash Guardian");
  await expect(frame.getByRole("img")).toHaveCount(0);

  await artwork.getByLabel("Upload artwork (PNG, JPEG or WebP, up to 2 MiB)").setInputFiles({ name: "ash.png", mimeType: "image/png", buffer: PNG });
  await expect(artwork.getByLabel("Artwork image")).toHaveValue("art-1");
  const full = artwork.getByRole("img", { name: "Ash Guardian artwork full artwork" });
  await expect(full).toHaveJSProperty("complete", true);
  const box = await full.boundingBox();
  await full.click({ position: { x: box!.width * 0.75, y: box!.height * 0.25 } });
  await artwork.getByLabel("Zoom (%)").focus();
  for (let step = 0; step < 20; step += 1) await page.keyboard.press("ArrowRight");
  const framed = frame.getByRole("img", { name: "Ash Guardian art" });
  await expect(framed).toHaveAttribute("src", "/api/card-artwork/art-1");
  expect(await framed.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(8);
  await expect(framed).toHaveCSS("transform", "matrix(2, 0, 0, 2, 0, 0)");
  // The focal point follows the click, to the nearest percent.
  expect(await framed.evaluate((image) => getComputedStyle(image).objectPosition)).toMatch(/^7[456]% 2[456]%$/);

  await artwork.getByRole("button", { name: "Save new artwork" }).click();
  await expect(artwork.getByRole("status").filter({ hasText: "Revision 1's rules are unchanged." })).toBeVisible();
  expect(state.identities).toEqual([{
    id: "visual-1", name: "Ash Guardian artwork", cardRevision: revisionId, artworkAssetId: "art-1",
    crop: { focusX: expect.closeTo(0.75, 1), focusY: expect.closeTo(0.25, 1), zoom: 2 },
  }]);
  expect(state.uploads).toEqual([{ contentType: "image/png", bytes: PNG.length }]);
  await page.screenshot({ path: testInfo.outputPath("card-artwork-desktop.png"), fullPage: true });

  // An alternate identity whose image fails to load keeps the text-only frame until other art is chosen.
  await artwork.getByLabel("Artwork identity").selectOption("new");
  await artwork.getByLabel("Upload artwork (PNG, JPEG or WebP, up to 2 MiB)").setInputFiles({ name: "lost.png", mimeType: "image/png", buffer: PNG });
  await expect(artwork.getByLabel("Artwork image")).toHaveValue("art-2");
  await expect(artwork.getByRole("alert")).toContainText("This artwork image could not be loaded.");
  await expect(frame.getByRole("img")).toHaveCount(0);
  await expect(frame).toContainText("A steady defender.");
  await artwork.getByLabel("Artwork image").selectOption("system:stoneguard");
  await expect(artwork.getByRole("alert")).toHaveCount(0);
  await expect(frame.getByRole("img", { name: "Ash Guardian art" })).toHaveAttribute("src", "/card-art/stoneguard.svg");
  await artwork.getByLabel("Artwork name").fill("Stone homage");
  await artwork.getByRole("button", { name: "Save new artwork" }).click();
  await expect(artwork.getByLabel("Artwork identity").locator("option")).toHaveText(["Ash Guardian artwork", "Stone homage", "New alternate artwork"]);
  expect(state.identities.map((identity) => identity.cardRevision)).toEqual([revisionId, revisionId]);
});

async function mockArtworkApi(page: Page) {
  const state = {
    uploads: [] as { contentType: string | undefined; bytes: number }[],
    identities: [] as Record<string, unknown>[],
  };
  await page.addInitScript(() => {
    if (!localStorage.getItem("rune-lanes-auth-token")) localStorage.setItem("rune-lanes-auth-token", "artwork-owner");
  });
  await page.route("**://*/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    if (path === "/api/auth/me") {
      await route.fulfill({ json: {
        id: 1, handle: "artwork-owner", email: "artwork-owner@example.com", displayName: "Artwork Owner",
        avatar: { symbol: "spark", color: "emerald" }, preferredHeroType: "runekeeper", boardVisualMode: "2d",
        progressionSummary: { totalXp: 0, level: 1, currentLevelXp: 0, nextLevelXp: 100, xpIntoLevel: 0, xpToNextLevel: 100, runeSlots: 1 },
      } });
    } else if (path === "/api/preferences") {
      await route.fulfill({ json: { theme: "system", motion: "system", animationSpeed: "normal", boardScale: "normal", hotkeys: [], updatedAt: null } });
    } else if (path === "/api/catalog/cards") {
      await route.fulfill({ json: { cards: [{
        id: "stoneguard", templateId: "stoneguard", name: "Stoneguard", rarity: "basic", cost: 2, text: "A steady defender.",
        kind: { type: "unit", attack: 1, armor: 4, maxAp: 2 }, copyCount: 4, artKey: "stoneguard", artPath: "/card-art/stoneguard.svg",
      }] } });
    } else if (path === "/api/card-drafts") {
      await route.fulfill({ json: { drafts: [{
        id: 1, version: 1, catalogId: "custom-ash", sourceRevision: 1, definition, validationErrors: [], createdAt: 1, updatedAt: 1,
      }] } });
    } else if (path === "/api/card-definitions/preview") {
      await route.fulfill({ json: { validationErrors: [], mechanicalText: "1 attack / 4 armor / 2 AP." } });
    } else if (path === "/api/card-revisions/custom-guardian") {
      await route.fulfill({ json: { cardId: "custom-guardian", revisions: [{ createdAt: 1_765_000_000, revision: { id: revisionId, definition: { ...definition, id: "custom-ash" } } }] } });
    } else if (path === "/api/card-artwork" && method === "GET") {
      expect(request.headers().authorization).toBe("Bearer artwork-owner");
      await route.fulfill({ json: { assets: [], identities: state.identities } });
    } else if (path === "/api/card-artwork" && method === "POST") {
      expect(request.headers().authorization).toBe("Bearer artwork-owner");
      state.uploads.push({ contentType: request.headers()["content-type"], bytes: request.postDataBuffer()?.length ?? 0 });
      const id = `art-${state.uploads.length}`;
      await route.fulfill({ json: { id, path: `/api/card-artwork/${id}` } });
    } else if (path === "/api/card-artwork/art-1") {
      await route.fulfill({ contentType: "image/png", body: PNG });
    } else if (path.startsWith("/api/card-artwork/")) {
      // Any later upload has gone missing on the server.
      await route.fulfill({ status: 404, json: { message: "Card workshop content was not found." } });
    } else if (path === "/api/card-artwork-identities" && method === "POST") {
      const identity = { id: `visual-${state.identities.length + 1}`, ...request.postDataJSON() };
      state.identities.push(identity);
      await route.fulfill({ json: identity });
    } else {
      await route.fulfill({ status: 404, json: { message: `Unexpected API request: ${path}` } });
    }
  });
  return state;
}
