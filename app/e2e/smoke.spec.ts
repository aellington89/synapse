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

test("GET /api/health answers ok", async ({ request }) => {
  const response = await request.get("/api/health");

  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: "ok", db: "connected" });
});
