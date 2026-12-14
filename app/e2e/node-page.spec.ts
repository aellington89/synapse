import { expect, test } from "@playwright/test";

import { deleteRun, insertNode, newRun } from "./support/nodes";

const RUN = newRun();

test.afterAll(async () => {
  await deleteRun(RUN);
});

test("a node's page shows its type, title, and year", async ({ page }) => {
  const title = `Stalker ${RUN}`;
  const id = await insertNode("film", title, 1999);

  await page.goto(`/nodes/${id}`);

  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(main.getByText("Film", { exact: true })).toBeVisible();
  await expect(main.getByText("1999", { exact: true })).toBeVisible();
  await expect(page).toHaveTitle(`${title} · Synapse`);
});

test("a BCE year shows as 800 BCE, not as a negative number (AC5)", async ({ page }) => {
  const id = await insertNode("book", `The Iliad ${RUN}`, -800);

  await page.goto(`/nodes/${id}`);

  const main = page.getByRole("main");
  await expect(main).toContainText("800 BCE");
  await expect(main).not.toContainText("-800");
});

for (const [name, id] of [
  ["an id that isn't a UUID", "not-a-uuid"],
  ["a UUID that names no node", "00000000-0000-7000-8000-000000000000"],
]) {
  test(`${name} shows the not-found page (AC8)`, async ({ page }) => {
    await page.goto(`/nodes/${id}`);

    await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
    await page.getByRole("link", { name: "Go to Synapse's home page" }).click();
    await expect(page).toHaveURL("/");
  });
}
