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
  await page.goto("./");
}
test.beforeAll(async ({ request }) => {
  const expectedRevision = process.env.ARCANIA_PAGES_REVISION;
  if (expectedRevision) {
    test.setTimeout(120_000);
    // Wait for the CDN to serve this deployment before exercising the public UI.
    await expect
      .poll(
        async () => {
          const response = await request.get(
            `./deployment.json?revision=${expectedRevision}`,
            { headers: { "Cache-Control": "no-cache" } },
          );
          return response.ok() ? response.json() : null;
        },
        { timeout: 90_000 },
      )
      .toEqual({ revision: expectedRevision });
  }
});
