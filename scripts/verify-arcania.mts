import { chromium, expect } from "@playwright/test";
import { pathToFileURL } from "node:url";
const browser = await chromium.launch({
  args: process.env.ARCANIA_SOFTWARE_RENDERING === "1"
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
  ).toHaveCount(37);
  await expect(page.locator("canvas")).toBeVisible();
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
  expect(errors).toEqual([]);
} finally {
  await browser.close();
}
