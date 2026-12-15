import { expect, test, type WebSocket } from "@playwright/test";

// Keep short-lived signaling credentials out of traces and CI artifacts.
test.use({ trace: "off", screenshot: "off", reducedMotion: "reduce" });
test("two browsers broker a Duel, alternate priority and leave without overwriting Solo", async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.skip(
    process.env.ARCANIA_LIVE_DUEL !== "1" || info.project.name !== "desktop",
    "Explicit live broker smoke test",
  );
  const guest = await browser.newPage({ reducedMotion: "reduce" });
  const origin = "https://moritzbrantner.github.io/arcania/";
  const sockets: WebSocket[] = [];
  const requests: string[] = [];
  try {
    for (const player of [page, guest]) {
      player.on("websocket", (socket) => sockets.push(socket));
      player.on("request", (request) => {
        const url = new URL(request.url());
        if (url.hostname.endsWith("moenarch.com")) requests.push(url.pathname);
      });
      await player.addInitScript(() => {
        const Native = window.RTCPeerConnection;
        window.RTCPeerConnection = class extends Native {
          constructor(config?: RTCConfiguration) {
            super(config);
            for (const server of this.getConfiguration().iceServers ?? []) {
              if ([server.urls].flat().some((url) => !url.startsWith("stun:")))
                throw Error("Duel configured a relay");
            }
          }
        };
      });
      if (!process.env.ARCANIA_PAGES_URL) {
        // Use the built site under the configured Pages origin. Broker HTTP, WSS
        // and peer traffic all use their real transports.
        await player.route(origin + "**", async (route) => {
          const url = route.request().url().replace(origin, baseURL!);
          await route.fulfill({ response: await route.fetch({ url }) });
        });
      }
      player.on("pageerror", (error) => {
        throw error;
      });
    }
    await page.goto(origin);
    await page.getByRole("button", { name: "Start match" }).click();
    await page.getByRole("button", { name: "New match" }).click();
    const saved = await page.evaluate(() =>
      localStorage.getItem("arcania.match"),
    );
    await page.getByRole("button", { name: "Online" }).click();
    await page.getByRole("button", { name: "Create Duel" }).click();
    const link = await page.getByLabel("Invitation link").inputValue();
    await guest.goto(link);
    await guest.getByLabel("Seat 1 Hero").selectOption("6");
    await guest.getByRole("button", { name: "Join Duel" }).click();
    const keep = (p: typeof page) =>
      p.getByRole("button", { name: "Keep hand" });
    await expect(keep(page)).toBeVisible({ timeout: 18000 });
    await expect(guest.getByText("Opponent to act")).toBeVisible();
    await expect(keep(guest)).toHaveCount(0);
    expect(sockets).toHaveLength(2);
    await expect.poll(() => sockets.every((s) => s.isClosed())).toBe(true);
    expect(requests).toEqual([
      "/rooms",
      expect.stringMatching(/^\/rooms\/[^/]+\/join$/),
    ]);
    for (const player of [page, guest])
      await player.route("https://moenarch.com/**", (route) => route.abort());
    await keep(page).click();
    await keep(guest).click();
    await page.getByRole("button", { name: "Start attacks" }).click();
    await page.getByRole("button", { name: "End turn" }).click();
    await expect(
      guest.getByRole("button", { name: "Start attacks" }),
    ).toBeVisible();
    await expect(page.getByText("Opponent to act")).toBeVisible();
    expect(sockets).toHaveLength(2);
    expect(requests).toHaveLength(2);
    await guest.getByRole("button", { name: "Leave Duel" }).click();
    await expect(page.getByText("Duel ended")).toBeVisible();
    expect(
      await page.evaluate(() => localStorage.getItem("arcania.match")),
    ).toBe(saved);
    expect(
      await guest.evaluate(() => localStorage.getItem("arcania.match")),
    ).toBeNull();
  } finally {
    await guest.close();
  }
});
