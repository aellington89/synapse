import { expect, type Page, test } from "@playwright/test";

import { countTitle, deleteRun, newRun } from "./support/nodes";

// Adding by search, from the page to the database, against the stand-in for TMDB
// (support/provider-stub.ts). It answers `<word> <RUN>` with its titles that hold the word, each
// ending in this file's RUN. A case that adds a title has one to itself, or it would be in
// Synapse already when the next case searched for it.

const RUN = newRun();
const NODE_PAGE = /\/nodes\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test.afterAll(async () => {
  await deleteRun(RUN);
});

/** Opens the Add page and searches for a word, in films unless `medium` says otherwise. */
async function search(page: Page, word: string, medium = "Film") {
  await page.goto("/add");
  await page.getByRole("button", { name: medium, exact: true }).click();
  await page.getByRole("searchbox", { name: "Search TMDB" }).fill(`${word} ${RUN}`);
}

function rows(page: Page) {
  return page.getByRole("list", { name: "Results" }).getByRole("listitem");
}

test("a film search shows each result's year and directors, and no image (AC1)", async ({
  page,
}) => {
  await search(page, "matrix");

  // Each row's whole text, so the last shows that a film with no director has only its year.
  await expect(rows(page)).toHaveText([
    `The Matrix ${RUN}1999Lana Wachowski, Lilly WachowskiAdd`,
    `The Matrix Revisited ${RUN}2001Josh OreckAdd`,
    `Making The Matrix ${RUN}1999Add`,
  ]);
  // By element, since an image with a blank alt has no img role.
  await expect(page.getByRole("main").locator("img")).toHaveCount(0);
});

test("a TV series search shows each result's year and creators (AC1)", async ({ page }) => {
  await search(page, "peaks", "TV series");

  await expect(rows(page)).toHaveText([`Twin Peaks ${RUN}1990Mark Frost, David LynchAdd`]);
});

test("a result already in Synapse is marked, and opens its page (AC3)", async ({ page }) => {
  const title = `Solaris ${RUN}`;
  await search(page, "solaris");
  await rows(page).getByRole("button", { name: "Add", exact: true }).click();
  await expect(page).toHaveURL(NODE_PAGE);
  const existing = page.url();

  await search(page, "solaris");

  await expect(rows(page).getByText("In Synapse", { exact: true })).toBeVisible();
  await expect(rows(page).getByRole("button")).toHaveCount(0);
  await rows(page).getByRole("link", { name: title }).click();
  await expect(page).toHaveURL(existing);
  expect(await countTitle(title)).toBe(1);
});

test("adding a result posts only its source and id, and opens its page (AC4)", async ({ page }) => {
  const title = `Stalker ${RUN}`;
  const searched = page.waitForResponse("**/api/metadata/search?*");
  await search(page, "stalker");
  const [result] = (await (await searched).json()).results;
  const posted = page.waitForRequest((request) => request.method() === "POST");

  await rows(page).getByRole("button", { name: "Add", exact: true }).click();

  await expect(page).toHaveURL(NODE_PAGE);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(main.getByText("Film", { exact: true })).toBeVisible();
  await expect(main.getByText("1979", { exact: true })).toBeVisible();

  // Read as fields, since the id's own digits could hold the year. React posts the form's inputs
  // with a prefix, such as `_1_source`, and the form's last answer in a field beside them.
  const REACT_PREFIX = /^_\d+_/;
  const request = await posted;
  const body = new Response(new Uint8Array(request.postDataBuffer()!), {
    headers: { "Content-Type": request.headers()["content-type"] },
  });
  const fields = [...(await body.formData())].map(([name, value]) => [name, String(value)]);
  const inputs = fields.filter(([name]) => REACT_PREFIX.test(name));
  expect(inputs.map(([name, value]) => [name.replace(REACT_PREFIX, ""), value])).toEqual([
    ["source", "tmdb_movie"],
    ["externalId", result.externalId],
  ]);
  const others = fields.filter((field) => !inputs.includes(field));
  expect(JSON.stringify(others)).not.toMatch(/stalker|1979|http/i);
});
