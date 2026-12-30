import { chromium, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
const browser = await chromium.launch({
  args:
    process.env.ARCANIA_SOFTWARE_RENDERING === "1"
      ? ["--disable-gpu", "--use-angle=swiftshader"]
      : [],
});
try {
  const page = await browser.newPage({ offline: true });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message.slice(0, 200)));
  await page.goto(pathToFileURL("target/Arcania.html").href);
  await page
    .getByRole("button", { name: "Start match" })
    .click({ timeout: 8000 });
  await page.getByRole("button", { name: "Keep hand" }).click();
  await expect(
    page.getByRole("button", { name: "Start attacks" }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Hex arena" }).getByRole("button"),
  ).toHaveCount(61);
  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.locator("[data-board=ready]")).toBeVisible();
  await page.getByRole("button", { name: "Switch to 2D" }).click();
  await expect(page.locator("canvas")).toHaveCount(0);
  await page.evaluate(async () => {
    for (const element of [document.body, document.querySelector(".art")]) {
      if (!element) {
        throw new Error("Missing portrait");
      }
      const url = getComputedStyle(element).backgroundImage.match(
        /url\("(data:image[^"]+)"\)/,
      )?.[1];
      if (!url) {
        throw new Error("Missing embedded image");
      }
      const image = new Image();
      image.src = url;
      await image.decode();
    }
  });
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Start attacks" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Switch to 3D" }).click();
  await expect(page.locator("canvas")).toBeVisible();
  // Remote file viewers can embed HTML without a base URL or origin storage.
  // Run the real bundle offline, with only script execution permitted.
  await page.goto("about:blank");
  await page.setContent(
    '<iframe sandbox="allow-scripts" width="1150" height="680"></iframe>',
  );
  await page.locator("iframe").evaluate(
    (frame: HTMLIFrameElement, source) => {
      frame.srcdoc = source;
    },
    await readFile("target/Arcania.html", "utf8"),
  );
  const game = page.frameLocator("iframe");
  await expect(game.getByText(/Temporary match/)).toBeVisible();
  await game.getByRole("button", { name: /Profile · Traveler/ }).click();
  await game.getByLabel("Display name").fill("Traveler Two");
  await game.getByRole("button", { name: "Rename" }).click();
  await game.getByText("Back up or restore").click();
  await expect(game.getByLabel("Profile backup")).toHaveValue(/Traveler Two/);
  await game.getByRole("button", { name: "Close" }).click();
  await game.getByRole("button", { name: "Start match" }).click();
  await game.getByRole("button", { name: "Keep hand" }).click();
  await expect(
    game.getByRole("button", { name: "Start attacks" }),
  ).toBeVisible();
  await game.getByRole("button", { name: "Switch to 2D" }).click();
  await game.getByRole("button", { name: /Runekeeper Seat 1/ }).click();
  await game
    .getByRole("button", { name: "Target Hex 0, 2", exact: true })
    .click();
  await expect(
    game.getByRole("button", { name: /Runekeeper Seat 1 Hex 0, 2/ }),
  ).toBeVisible();
  await game.getByRole("button", { name: "Switch to 3D" }).click();
  await expect(game.locator("canvas")).toBeVisible();
  await expect(game.locator("[data-board=ready]")).toBeVisible();
  await game.getByRole("button", { name: "Start attacks" }).click();
  await expect(game.getByRole("button", { name: "End turn" })).toBeVisible();
  expect(errors).toEqual([]);
} finally {
  await browser.close();
}
