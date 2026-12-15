import { test as base, expect, type Page } from "@playwright/test";

export const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await use(page);
    expect(errors, "Uncaught errors during the match").toEqual([]);
  },
});

export function journal(page: Page) {
  return page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("arcania.match")!).commands as {
        intent: unknown;
        to: number[];
      }[],
  );
}

export async function movement(page: Page) {
  await deal(page);
  await page.getByRole("button", { name: "Keep hand" }).click();
  await expect(
    page.getByRole("button", { name: "Start attacks" }),
  ).toBeVisible();
}

export async function deal(page: Page, version = 3) {
  await page.addInitScript((version) => {
    if (!localStorage.getItem("arcania.match")) {
      localStorage.setItem(
        "arcania.match",
        JSON.stringify({
          setup: {
            version,
            seed: 42,
            seats: [
              { hero: 0, deck: 0, counts: null },
              { hero: 1, deck: 1, counts: null },
            ],
            solo: true,
          },
          commands: [],
        }),
      );
    }
  }, version);
  await page.goto("arcania.html");
}
