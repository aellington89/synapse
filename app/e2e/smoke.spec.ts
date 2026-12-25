import { expect, test } from "@playwright/test";

import { tabTo } from "./support/keyboard";

test("the home page opens the Library in the shell", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("banner")).toContainText("Synapse");
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText("Library");
});

test("the theme toggle switches to dark from the keyboard", async ({ page }) => {
  await page.goto("/");

  // By Tab, past the header's Library, Add, and About links, as a keyboard user reaches it.
  await tabTo(page, page.getByRole("button", { name: "Theme: system" }));

  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Theme: light" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/\blight\b/);

  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Theme: dark" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
});

test("the header opens About, which credits TMDB as its terms require (#7, AC9)", async ({
  page,
}) => {
  await page.goto("/");

  await page.getByRole("banner").getByRole("link", { name: "About" }).click();

  await expect(page).toHaveURL("/about");
  const main = page.getByRole("main");
  const logo = main.getByRole("img", { name: "TMDB" });
  await expect(logo).toBeVisible();
  // Loaded, since a broken image is visible too, as its alt text.
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).not.toBe(0);
  await expect(
    main.getByText(
      "This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(main.getByRole("link", { name: "themoviedb.org" })).toHaveAttribute(
    "href",
    "https://www.themoviedb.org",
  );
});

test("GET /api/health answers ok", async ({ request }) => {
  const response = await request.get("/api/health");

  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: "ok", db: "connected" });
});
