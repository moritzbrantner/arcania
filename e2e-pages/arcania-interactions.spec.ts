import { expect } from "@playwright/test";
import { deal, journal, movement, test } from "./arcania-fixture";

test("opening replacements cap at three and toggling a Card frees a slot", async ({
  page,
}) => {
  await deal(page);
  const hand = page.getByRole("region", { name: "Your hand" });
  const cards = hand.getByRole("button");
  const selected = hand.getByRole("button", { pressed: true });
  await expect(hand.locator("[data-available=true]")).toHaveCount(7);
  for (const i of [0, 1, 2, 3]) await cards.nth(i).click();
  await expect(selected).toHaveCount(3);
  await expect(cards.nth(3)).toHaveAttribute("aria-pressed", "false");
  await expect(hand.locator("[data-available=false]")).toHaveCount(4);
  await cards.nth(1).click();
  await expect(hand.locator("[data-available=true]")).toHaveCount(7);
  await cards.nth(3).click();
  await expect(selected).toHaveCount(3);
  expect(await journal(page)).toEqual([]);
  await page.getByRole("button", { name: "Replace selected" }).click();
  await expect(
    page.getByRole("button", { name: "Start attacks" }),
  ).toBeVisible();
  expect((await journal(page))[0]).toEqual({
    intent: { Keep: 13 },
    to: [0, 0],
  });
  await expect(selected).toHaveCount(0);
});

test("reduced motion, keyboard play and the corner options agree with board targets", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await movement(page);
  await expect(page.locator("canvas")).toHaveCount(0);
  const hand = page.getByRole("region", { name: "Your hand" });
  const card = hand.getByRole("button", { name: /Rune Bruiser/ });
  const before = await journal(page);
  await card.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(card).toBeFocused();
  await expect(card.locator(".face")).toBeInViewport({ ratio: 1 });
  expect(
    await hand.evaluate((el) => el.getAnimations({ subtree: true }).length),
  ).toBe(0);
  await page.keyboard.press("Enter");
  const options = page
    .getByRole("group", { name: "Play options" })
    .getByRole("button");
  await expect(options).toHaveText([
    "Hex 0, 2",
    "Hex 1, 2",
    "Hex -1, 3",
    "Hex 1, 3",
    "Hex -1, 4",
    "Hex 0, 4",
  ]);
  const targets = page.getByRole("button", { name: /^Target / });
  expect(
    await targets.evaluateAll((nodes) =>
      nodes.map((el) => el.getAttribute("aria-label")),
    ),
  ).toEqual((await options.allTextContents()).map((name) => "Target " + name));
  await page.getByRole("button", { name: "Clear selection" }).click();
  await expect(targets).toHaveCount(0);
  await expect(options).toHaveCount(0);
  expect(await journal(page)).toEqual(before);
  await card.press("Space");
  await options.nth(1).press("Enter");
  expect((await journal(page))[before.length]).toEqual({
    intent: { Play: 0 },
    to: [1, 2],
  });
  await expect(hand.getByRole("button", { pressed: true })).toHaveCount(0);
});

test("inspection and view changes preserve selection without spending a Card", async ({
  page,
}) => {
  await movement(page);
  const before = await journal(page);
  const card = page.getByRole("button", { name: /Rune Bruiser/ });
  await card.click();
  const targets = page.getByRole("button", { name: /^Target / });
  await expect(targets).toHaveCount(6);
  for (const name of ["How to play", /Inspect discard pile for Seat 1/]) {
    const opener = page.getByRole("button", { name });
    await opener.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    if (typeof name === "string") await page.keyboard.press("Escape");
    else await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(opener).toBeFocused();
  }
  await page.getByRole("button", { name: "Switch to 2D" }).click();
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(targets).toHaveCount(6);
  await expect(card).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Switch to 3D" }),
  ).toBeVisible();
  await expect(targets).toHaveCount(0);
  await expect(card).toHaveAttribute("aria-pressed", "false");
  expect(await journal(page)).toEqual(before);
});

test("corner panels stay separate and every Hex center accepts input across breakpoints", async ({
  page,
}, info) => {
  await movement(page);
  await page.mouse.move(1, 1);
  const sizes =
    info.project.name === "mobile"
      ? [
          [360, 740],
          [390, 844],
          [768, 1024],
        ]
      : [
          [1024, 768],
          [1210, 720],
          [1211, 720],
          [1440, 900],
        ];
  for (const mode of ["3D", "2D"]) {
    if (mode === "2D")
      await page.getByRole("button", { name: "Switch to 2D" }).click();
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const issues: string[] = [];
              const panels = Array.from(
                document.querySelectorAll("header,.roster,.actions"),
              );
              const rects = panels.map((el) => el.getBoundingClientRect());
              if (rects.length !== 4) issues.push("missing corner");
              for (const [i, r] of rects.entries()) {
                if (
                  r.left < 0 ||
                  r.right > innerWidth + 1 ||
                  r.top < 0 ||
                  r.bottom > innerHeight + 1
                )
                  issues.push("clipped panel " + i);
                if (
                  rects
                    .slice(i + 1)
                    .some(
                      (b) =>
                        b.left < r.right &&
                        b.right > r.left &&
                        b.top < r.bottom &&
                        b.bottom > r.top,
                    )
                )
                  issues.push("overlap " + i);
              }
              const hexes = document.querySelectorAll("[data-hex]");
              if (hexes.length !== 61) issues.push("missing Hexes");
              for (const tile of hexes) {
                const box = tile.getBoundingClientRect();
                const hit = document.elementFromPoint(
                  box.x + box.width / 2,
                  box.y + box.height / 2,
                );
                if (hit?.closest("[data-hex]") !== tile)
                  issues.push(
                    tile.getAttribute("aria-label") + " hit " + hit?.className,
                  );
              }
              return issues;
            }),
          { message: mode + " " + width + "×" + height, timeout: 3000 },
        )
        .toEqual([]);
    }
  }
});

test("a stale tab cannot overwrite another tab's move and reload recovers it", async ({
  page,
  context,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await movement(page);
  const stale = await context.newPage();
  await stale.goto("./");
  await expect(
    stale.getByRole("button", { name: "Start attacks" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Runekeeper Seat 1/ }).click();
  await page
    .getByRole("button", { name: "Target Hex 0, 2", exact: true })
    .click();
  const afterMove = await journal(page);
  expect(afterMove.at(-1)).toEqual({ intent: { Move: 0 }, to: [0, 2] });
  await stale.getByRole("button", { name: "Start attacks" }).click();
  await expect(stale.getByRole("alert")).toContainText(
    "Match changed in another tab",
  );
  expect(await journal(stale)).toEqual(afterMove);
  await stale.getByRole("button", { name: "Reload" }).click();
  await expect(
    stale.getByRole("button", { name: /Runekeeper Seat 1 Hex 0, 2/ }),
  ).toBeVisible();
  await stale.close();
});

test("bot Duel pauses, steps once, resumes and restores without a handoff", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await page.getByRole("button", { name: "Bots", exact: true }).click();
  const seed = page.getByLabel("Seed", { exact: true });
  await seed.fill("-1");
  const start = page.getByRole("button", { name: "Watch Duel" });
  await expect(start).toBeDisabled();
  await seed.fill("19");
  await start.click();
  const pause = page.getByRole("button", { name: "Pause" });
  await pause.click();
  const before = await journal(page);
  await page.getByRole("button", { name: "Step" }).click();
  await expect
    .poll(async () => (await journal(page)).length)
    .toBe(before.length + 1);
  await page.getByRole("button", { name: "Fast" }).click();
  await expect
    .poll(async () => (await journal(page)).length)
    .toBeGreaterThan(before.length + 5);
  await pause.click();
  const paused = await journal(page);
  await page.reload();
  await expect(page.getByRole("status")).toContainText(
    "Seed 19 · Action " + paused.length + " · Paused",
  );
  expect(await journal(page)).toEqual(paused);
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect
    .poll(async () => (await journal(page)).length)
    .toBeGreaterThan(paused.length);
});

test("the outer ring and flank Wells remain playable in both views", async ({
  page,
}, info) => {
  await movement(page);
  const arena = page.getByRole("region", { name: "Hex arena" });
  const wells = arena.getByRole("button", { name: /Mana Well Hex/ });
  await expect(wells).toHaveCount(3);
  await page.screenshot({ path: info.outputPath("wells.png") });
  const hero = arena.getByRole("button", { name: /Runekeeper Seat 1/ });
  await hero.click();
  await expect(
    arena.getByRole("button", { name: "Target Hex 0, 4" }),
  ).toBeVisible();
  for (const pos of ["1, 2", "2, 1"]) {
    await arena.getByRole("button", { name: "Target Hex " + pos }).click();
    await hero.click();
  }
  const target = arena.getByRole("button", {
    name: "Target Mana Well Hex 2, 0",
  });
  await expect(target).toBeVisible();
  await page.getByRole("button", { name: "Switch to 2D" }).click();
  await target.click();
  await expect(page.getByTitle("+1 Mana next turn if held")).toBeVisible();
  await expect(hero).toHaveAccessibleName(/Mana Well Hex 2, 0/);
  await page.reload();
  await expect(page.getByTitle("+1 Mana next turn if held")).toBeVisible();
});

test("priority shows the next effect first and only the faster legal response stays in color", async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "arcania.match",
      JSON.stringify({
        setup: {
          version: 4,
          seed: 2,
          seats: [
            { hero: 0, deck: 0, counts: null },
            { hero: 1, deck: 1, counts: null },
          ],
          solo: false,
        },
        commands: [
          { intent: { Keep: 0 }, to: [0, 0] },
          { intent: { Keep: 0 }, to: [0, 0] },
          { intent: { Play: 5 }, to: [0, 2] },
          { intent: { Play: 2 }, to: [0, -3] },
        ],
      }),
    );
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Reveal hand" }).click();
  const stack = page.getByRole("region", { name: "Pending effects" });
  await expect(stack.getByRole("meter")).toHaveAttribute("aria-valuenow", "1");
  const effects = stack.getByRole("listitem");
  await expect(effects).toHaveCount(2);
  await expect(effects.first()).toContainText("Runic Insight");
  await expect(effects.first()).toContainText("Draw 1 Card");
  await expect(effects.last()).toContainText("Swift Familiar");
  const hand = page.getByRole("region", { name: "Your hand" });
  const salve = hand.getByRole("button", { name: /Quick Salve/ });
  await expect(hand.locator("[data-available=true]")).toHaveCount(1);
  await expect(salve.locator(".face")).toHaveCSS("filter", "none");
  const blocked = hand.getByRole("button", { name: /Stoneguard/ });
  await expect(blocked.locator(".face")).toHaveCSS("filter", /grayscale/);
  await expect(salve).toBeInViewport();
  await page.getByRole("button", { name: "Switch to 2D" }).click();
  await expect(page.getByRole("status")).toBeInViewport({ ratio: 0.99 });
  await page.screenshot({ path: info.outputPath("priority.png") });
  await stack.getByRole("button", { name: "Inspect effect stack" }).click();
  const dialog = page.getByRole("dialog", { name: "Effect stack" });
  await expect(dialog.getByText("Draw 1 Card.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await blocked.click();
  await expect(page.getByRole("status")).toContainText(
    "Only Spells can respond",
  );
  expect(await journal(page)).toHaveLength(4);
  await salve.click();
  await page
    .getByRole("group", { name: "Play options" })
    .getByRole("button")
    .click();
  expect((await journal(page)).at(-1)).toEqual({
    intent: { Play: 4 },
    to: [0, 3],
  });
});

test("build a Titan March deck and find the Muster costs", async ({ page }) => {
  await page.goto("./");
  await page.getByLabel("Seat 1 deck").selectOption({ label: "Titan March" });
  await page.getByRole("button", { name: "Inspect deck" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox").fill("Muster");
  await expect(dialog.getByRole("spinbutton")).toHaveCount(12);
  await dialog.getByLabel("Mana cost").selectOption("6");
  await expect(dialog.getByRole("spinbutton")).toHaveCount(4);
  await dialog.getByRole("button", { name: "In deck" }).click();
  await expect(dialog.getByRole("spinbutton")).toHaveCount(1);
  await expect(
    dialog.getByText("The Walking Caldera", { exact: true }),
  ).toBeVisible();
  await expect(dialog.getByText(/Muster 2 · 4 open neighbors/)).toBeVisible();
  await dialog.getByRole("button", { name: "Use deck" }).click();
  await page.getByRole("button", { name: "Start match" }).click();
  await expect(page.getByRole("button", { name: "Keep hand" })).toBeVisible();
});

test("holding a Well funds a visible, persistent Siege Beetle site", async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("arcania.match")) return;
    localStorage.setItem(
      "arcania.match",
      JSON.stringify({
        setup: {
          version: 5,
          seed: 57,
          seats: [
            { hero: 0, deck: 8, counts: null },
            { hero: 1, deck: 1, counts: null },
          ],
          solo: true,
        },
        commands: [
          { intent: { Keep: 0 }, to: [0, 0] },
          { intent: { Keep: 0 }, to: [0, 0] },
          ...[2, 1, 0].map((y) => ({ intent: { Move: 0 }, to: [0, y] })),
          { intent: "Advance", to: [0, 0] },
        ],
      }),
    );
  });
  await page.goto("./");
  const beetle = page.getByRole("button", { name: /^Siege Beetle / });
  await expect(beetle).toHaveAttribute("data-available", "false");
  await page.getByRole("button", { name: "End turn" }).click();
  await expect(beetle).toHaveAttribute("data-available", "true", {
    timeout: 20000,
  });
  await beetle.click();
  await page
    .getByRole("button", { name: "Target Hex 0, 1", exact: true })
    .click();
  const site = page.getByRole("button", {
    name: /Siege Beetle muster · Seat 1 · 1 left Hex 0, 1/,
  });
  await expect(site.locator(".site")).toBeVisible();
  await site.click();
  await expect(page.getByText(/1 turn until arrival/)).toBeVisible();
  await page.screenshot({ path: info.outputPath("muster.png") });
  await page.getByRole("button", { name: "Switch to 2D" }).click();
  await page.reload();
  await expect(site.locator(".site")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Switch to 3D" }),
  ).toBeVisible();
});
