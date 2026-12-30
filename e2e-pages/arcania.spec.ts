import { expect } from "@playwright/test";
import { deal, journal, movement, test } from "./arcania-fixture";

test("deal, move, summon, spend entry AP and restore the board", async ({
  page,
}, info) => {
  await deal(page, 1);
  const hand = page.getByRole("region", { name: "Your hand" });
  const arena = page.getByRole("region", { name: "Hex arena" });
  await expect(hand.getByRole("button")).toHaveCount(7);
  await expect(arena.getByRole("button")).toHaveCount(37);
  await page.getByRole("button", { name: "Keep hand" }).click();
  await expect(
    page.getByRole("button", { name: "Start attacks" }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await expect(arena.locator("canvas")).toBeVisible();
  await expect(arena).toHaveAttribute("data-board", "ready");
  await expect(hand.getByText("Heal an ally for 3.")).toBeVisible();
  const discard = page.getByRole("button", {
    name: /Inspect discard pile for Seat 1/,
  });
  expect((await discard.boundingBox())?.width).toBeLessThan(62);
  await discard.click();
  await expect(
    page.getByRole("heading", { name: "Discard pile · 0" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await page.screenshot({
    path: info.outputPath("movement.png"),
    fullPage: true,
  });
  const study = hand.getByRole("button", { name: /Runic Insight/ });
  const neighbor = hand.getByText("Rune Bruiser", { exact: true });
  const before = await neighbor.boundingBox();
  if (!before) {
    throw new Error("Missing first title");
  }
  await study.hover();
  const wording = study.getByText(/Priority 1.*Draw 1 card/i);
  await expect(wording).toBeInViewport({ ratio: 1 });
  await expect
    .poll(async () => (await neighbor.boundingBox())?.x)
    .toBeLessThan(before.x - 8);
  await page.screenshot({
    animations: "disabled",
    path: info.outputPath("preview.png"),
  });
  for (const index of [1, 0, 3]) {
    const slots = hand.getByRole("button");
    await slots.nth(index).hover();
    await expect(slots.nth(index)).toHaveClass(/raised/);
    // Measure the settled fan. A passing frame halfway through the lift
    // can otherwise hide an overlap or excessive spacing at rest.
    const gap = await slots.nth(index).evaluate(async (slot) => {
      const fan = slot.parentElement!;
      await Promise.allSettled(
        fan.getAnimations({ subtree: true }).map((a) => a.finished),
      );
      const preview = slot.querySelector(".face")!.getBoundingClientRect();
      const next = slot.nextElementSibling!.querySelector(".face")!;
      return next.getBoundingClientRect().left - preview.right;
    });
    expect(gap).toBeGreaterThan(0);
    // A horizontally scrolled hand may clamp its preview against the right edge.
    if (info.project.name === "desktop") expect(gap).toBeLessThan(28);
  }
  await page.mouse.move(1, 1);
  await expect(wording).toHaveCount(0);
  await expect(hand.getByRole("button", { pressed: true })).toHaveCount(0);
  const hero = arena.getByRole("button", { name: /Runekeeper/ });
  const base = await hero.boundingBox();
  if (!base) {
    throw new Error("Missing Hero base");
  }
  // The head of the 3D miniature projects above the base Hex.
  await page.mouse.click(base.x + base.width / 2, base.y - base.height * 0.22);
  await expect(
    arena.getByRole("button", { name: "Target Hex 0, 2" }),
  ).toBeVisible();
  await arena.getByRole("button", { name: "Target Hex 0, 2" }).click();
  await page.reload();
  await expect(
    arena.getByRole("button", { name: /Runekeeper Seat 1 Hex 0, 2/ }),
  ).toBeVisible();
  await hand.getByRole("button", { name: /Rune Bruiser/ }).click();
  await expect(
    page
      .getByRole("group", { name: "Play options" })
      .getByRole("button", { name: "Hex 0, 1" }),
  ).toBeVisible();
  await arena.getByRole("button", { name: "Target Hex 0, 1" }).click();
  const pass = page.getByRole("button", { name: "Pass priority" });
  for (let response = 0; response < 2; response++) {
    await expect(page.getByRole("status")).toHaveText(
      "Respond above priority 1 or pass.",
    );
    await pass.click();
    await expect(pass).toHaveCount(0);
  }
  await expect(page.getByRole("status")).toHaveText(
    "Respond above priority 0 or pass.",
  );
  await pass.click();
  await arena.getByRole("button", { name: /Rune Bruiser/ }).click();
  await arena.getByRole("button", { name: /Target Mana Well/ }).click();
  await expect(
    arena.getByRole("button", { name: /Rune Bruiser Seat 1 Mana Well/ }),
  ).toBeVisible();
  await hand.getByRole("button", { name: /Shield Adept/ }).click();
  await expect(page.getByRole("status")).toHaveText("Not enough Mana");
  await page.getByRole("button", { name: "Start attacks" }).click();
  await page.getByRole("button", { name: "End turn" }).click();
  await expect(page.getByText("Opponent’s turn")).toBeAttached();
});

test("local Duel validates a recipe and hides hands between Participants", async ({
  page,
}, info) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Duel", exact: true }).click();
  await page.screenshot({ path: info.outputPath("setup.png"), fullPage: true });
  await page.getByRole("button", { name: "Inspect deck" }).first().click();
  await expect(page.getByRole("spinbutton")).toHaveCount(200);
  const copies = page.getByRole("spinbutton", { name: "Ember Squire copies" });
  await copies.fill("6");
  await expect(page.getByRole("button", { name: "Use deck" })).toBeDisabled();
  await copies.fill("5");
  await page.getByRole("button", { name: "Use deck" }).click();
  await page.getByRole("button", { name: "Start match" }).click();
  await page.getByRole("button", { name: "Reveal hand" }).click();
  const hand = page.getByRole("region", { name: "Your hand" });
  await hand.getByRole("button").first().click();
  await page.getByRole("button", { name: "Replace selected" }).click();
  await expect(page.getByText("Pass to Seat 2")).toBeVisible();
  await expect(hand).toHaveCount(0);
});

test("resolve lethal counterdamage, reload the result and begin again", async ({
  page,
}) => {
  // A journal of accepted decisions. Neither Hero's HP is injected.
  const commands: { intent: unknown; to: number[] }[] = [];
  function append(intent: unknown, r = 0) {
    commands.push({ intent, to: [0, r] });
  }
  append({ Keep: 0 });
  append({ Keep: 0 });
  for (const r of [2, 1, 0]) {
    append({ Move: 0 }, r);
  }
  append("Advance");
  append("End");
  append({ Move: 1 }, -2);
  for (let turn = 0; turn < 8; turn++) {
    const actor = (turn + 1) % 2;
    append("Advance");
    append({ Attack: actor }, actor === 0 ? -2 : 0);
    append("Pass");
    if (turn < 7) {
      append("Pass");
      append("End");
    }
  }
  const journal = JSON.stringify({
    setup: {
      version: 1,
      seed: 42,
      seats: [0, 1].map((deck) => ({ hero: 6, deck, counts: null })),
      solo: false,
    },
    commands,
  });
  await page.addInitScript((saved) => {
    if (!localStorage.getItem("arcania.match")) {
      localStorage.setItem("arcania.match", saved);
    }
  }, journal);
  await page.goto("./");
  await page.getByRole("button", { name: "Reveal hand" }).click();
  await page.getByRole("button", { name: "Pass priority" }).click();
  const win = page.getByRole("heading", { name: "Team 1 wins" });
  await expect(win).toBeVisible();
  await page.reload();
  await expect(win).toBeVisible();
  await page.getByRole("button", { name: "Play again" }).click();
  await page.getByRole("button", { name: "2v2" }).click();
  await page.getByRole("button", { name: "Replace saved match" }).click();
  await page.getByRole("button", { name: "Reveal hand" }).click();
  await expect(
    page.getByRole("region", { name: "Hex arena" }).getByRole("button"),
  ).toHaveCount(91);
  await expect(page.getByRole("button", { name: /Mana Well Hex/ })).toHaveCount(
    5,
  );
});

test("2D fallback keeps the same actions when WebGL is unavailable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value: function (type: string, ...rest: unknown[]) {
        if (type === "webgl2") {
          return null;
        }
        return Reflect.apply(original, this, [type, ...rest]);
      },
    });
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Start match" }).click();
  await expect(page.getByText("3D unavailable · using 2D")).toBeVisible();
  await page.getByRole("button", { name: "Keep hand" }).click();
  await expect(
    page.getByRole("button", { name: "Start attacks" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Runekeeper Seat 1/ }).click();
  await page.getByRole("button", { name: "Target Hex 0, 2" }).click();
});

test("the match goes on in 2D when the board's models do not arrive", async ({
  page,
}) => {
  await page.route(/\.glb$/, (route) => route.abort());
  await page.goto("./");
  await page.getByRole("button", { name: "Start match" }).click();
  await expect(page.getByText("3D unavailable · using 2D")).toBeVisible();
  await page.getByRole("button", { name: "Keep hand" }).click();
  await expect(
    page.getByRole("button", { name: "Start attacks" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Runekeeper Seat 1/ }).click();
  await page.getByRole("button", { name: "Target Hex 0, 2" }).click();
});

test("fit the board and keep all opening titles accessible on resize", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Start match" }).click();
  const arena = page.getByRole("region", { name: "Hex arena" });
  const hand = page.getByRole("region", { name: "Your hand" });
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(arena).toBeInViewport({ ratio: 1 });
  const initial = await arena.boundingBox();
  if (!initial) {
    throw new Error("Missing arena");
  }
  for (const button of await hand.getByRole("button").all()) {
    await expect(button.locator("strong")).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize({ width: 1600, height: 1000 });
  await expect
    .poll(async () => (await arena.boundingBox())?.width)
    .toBeGreaterThan(initial.width + 100);
  await expect(arena).toBeInViewport({ ratio: 1 });
  const buttons = hand.getByRole("button");
  await buttons.first().focus();
  await page.keyboard.press("Tab");
  await expect(buttons.nth(1)).toBeFocused();
  await expect(buttons.nth(1).locator(".face")).toBeInViewport({ ratio: 1 });
});

for (const multiple of [false, true]) {
  test(
    multiple
      ? "drop waits for a choice when two plays share a Hex"
      : "drag previews legal Hexes and only commits on a legal drop",
    async ({ page }, info) => {
      if (multiple) {
        // The current catalog has one play per Card and Hex. Simulate a second
        // option at the projection boundary without changing the engine.
        await page.route("**/rune_lanes_browser.js", async (route) => {
          const response = await route.fetch();
          await route.fulfill({
            response,
            body:
              (await response.text()) +
              `
          const project = Arcania.prototype.view;
          Arcania.prototype.view = function() {
            const v = JSON.parse(project.call(this));
            for (const c of [...v.choices]) {
              if (c.intent.Play === 0) {
                c.label = "First option";
                v.choices.push({...c,label:"Second option"});
              }
            }
            return JSON.stringify(v);
          };`,
          });
        });
      }
      await movement(page);
      if (multiple)
        await page.getByRole("button", { name: "Switch to 2D" }).click();
      const card = page.locator(".slot").first();
      const saved = () =>
        page.evaluate(() => localStorage.getItem("arcania.match"));
      const before = await saved();
      const history = await journal(page);
      const touch =
        info.project.name === "mobile"
          ? await page.context().newCDPSession(page)
          : undefined;
      async function lift() {
        if (touch) {
          const start = await card.boundingBox();
          if (!start) throw new Error("Missing hand");
          const x = start.x + start.width / 2,
            y = start.y + start.height / 2;
          await touch.send("Input.dispatchTouchEvent", {
            type: "touchStart",
            touchPoints: [{ x, y }],
          });
          await touch.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x, y: y - 80 }],
          });
        } else {
          await card.hover();
          await page.mouse.down();
          await page.mouse.move(160, 160, { steps: 5 });
        }
        await expect(page.locator(".drag-card")).toBeVisible();
        await expect(page.locator(".hex.legal").first()).toBeVisible();
      }
      async function move(x: number, y: number) {
        if (touch)
          await touch.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x, y }],
          });
        else await page.mouse.move(x, y, { steps: 6 });
      }
      async function release() {
        if (touch)
          await touch.send("Input.dispatchTouchEvent", {
            type: "touchEnd",
            touchPoints: [],
          });
        else await page.mouse.up();
      }
      await lift();
      await move(1, 1);
      await release();
      await expect(page.locator(".drag-card")).toHaveCount(0);
      await expect(page.locator(".hex.legal")).toHaveCount(0);
      expect(await saved()).toEqual(before);
      await lift();
      const target = page.getByRole("button", {
        name: "Target Hex 0, 2",
        exact: true,
      });
      const box = await target.boundingBox();
      if (!box) throw new Error("Missing drop target");
      await move(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page.locator(".hex.legal.aim")).toHaveCount(1);
      await page.screenshot({ path: info.outputPath("drag.png") });
      await release();
      if (multiple) {
        const menu = page.getByRole("dialog", { name: "Choose an action" });
        await expect(menu.getByText("Second option")).toBeVisible();
        expect(await saved()).toEqual(before);
        await page.keyboard.press("Escape");
        await expect(menu).toHaveCount(0);
        await expect(card).toHaveAttribute("aria-pressed", "true");
        expect(await saved()).toEqual(before);
        await target.click();
        await menu.getByRole("button", { name: "Cancel" }).click();
        await expect(menu).toHaveCount(0);
        await expect(target).toBeFocused();
        expect(await saved()).toEqual(before);
        await target.press("Enter");
        await menu.getByText("First option").click();
        await expect(menu).toHaveCount(0);
      }
      // The bot may have already responded by the first poll. The first
      // command after release is the player's drop.
      await expect
        .poll(async () => (await journal(page))[history.length])
        .toEqual({ intent: { Play: 0 }, to: [0, 2] });
      await expect(
        page.getByRole("region", { name: "Your hand" }).getByRole("button"),
      ).toHaveCount(6);
      await expect(page.locator(".slot[aria-pressed=true]")).toHaveCount(0);
    },
  );
}

test("the public root and old bookmark share one Arcania save", async ({
  page,
}) => {
  const unexpected: string[] = [];
  page.on("request", (request) => {
    if (/\/(api|workshop|models)\//.test(request.url()))
      unexpected.push(request.url());
  });
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("rune-lanes.browser-match.v1", "historical match");
      sessionStorage.setItem("seeded", "1");
    }
  });
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Arcania" })).toBeVisible();
  await expect(page.getByText(/Defeat the opposing Hero/)).toBeVisible();
  await page.getByRole("button", { name: "Start match" }).click();
  await expect(page.getByText(/First game/)).toBeVisible();
  await page.getByRole("button", { name: "Keep hand" }).click();
  const ready = page.getByRole("button", { name: "Start attacks" });
  await expect(ready).toBeVisible();
  const save = await page.evaluate(() => localStorage.getItem("arcania.match"));
  expect(JSON.parse(save!).setup.version).toBe(6);
  await page.goto("arcania.html");
  await expect(ready).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("arcania.match"))).toBe(
    save,
  );
  expect(
    await page.evaluate(() =>
      localStorage.getItem("rune-lanes.browser-match.v1"),
    ),
  ).toBe("historical match");
  expect(unexpected).toEqual([]);
});

test("Solo profile earns once, unlocks a Rune and restores a backup", async ({
  page,
}, info) => {
  await page.goto("./");
  const rune = page.getByLabel("Seat 1 Rune");
  await expect(rune.locator('[value="Surge"]')).toBeDisabled();
  await page.getByRole("button", { name: "Duel", exact: true }).click();
  await rune.selectOption("Surge");
  await page.getByRole("button", { name: "Solo", exact: true }).click();
  await expect(rune).toHaveValue("");
  await rune.selectOption("Reserve");
  await page.getByRole("button", { name: "Start match" }).click();
  await expect(page.getByRole("button", { name: "Keep hand" })).toBeVisible();
  await page.evaluate(async () => {
    const mod = await import(
      new URL("engine/rune_lanes_browser.js", location.href).href
    );
    await mod.default();
    const match = JSON.parse(localStorage.getItem("arcania.match")!);
    if (match.setup.seats[0].rune !== "Reserve" || !match.id)
      throw Error("Missing loadout or identity");
    match.setup.solo = false;
    match.setup.seed = 42;
    match.watch = true;
    const bot = new mod.Arcania(JSON.stringify(match));
    for (let i = 0; i < 600; i++) {
      const v = JSON.parse(bot.view());
      if (v.winner !== null) break;
      bot.submit(v.auto);
    }
    if (JSON.parse(bot.view()).winner === null)
      throw Error("Fixture unfinished");
    const result = JSON.parse(bot.save());
    result.setup.solo = true;
    delete result.watch;
    localStorage.setItem("arcania.match", JSON.stringify(result));
    bot.free();
  });
  await page.reload();
  await expect(page.getByText(/Unlocked ·/)).toContainText("Surge");
  await page.reload();
  await page.getByRole("button", { name: /Profile · Traveler · Lv 2/ }).click();
  const dialog = page.getByRole("dialog", { name: "Local profile" });
  await expect(dialog.getByText(/1 completed/).first()).toBeVisible();
  await dialog.getByLabel("Display name").fill("Juniper");
  await dialog.getByRole("button", { name: "Rename" }).click();
  await page.screenshot({ path: info.outputPath("profile.png") });
  await dialog.getByText("Back up or restore").click();
  const backup = await dialog.getByLabel("Profile backup").inputValue();
  expect(JSON.parse(backup).results).toHaveLength(1);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole("button", { name: /Profile · Traveler/ }).click();
  await dialog.getByText("Back up or restore").click();
  await dialog.getByLabel("Restore profile").fill(backup);
  await dialog.getByRole("button", { name: "Merge backup" }).click();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("button", { name: /Profile · Juniper · Lv 2/ }),
  ).toBeVisible();
  await rune.selectOption("Surge");
  await expect(
    page.getByText("Mana · T1 +1 · T2 −1", { exact: true }),
  ).toBeVisible();
});
