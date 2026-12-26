import { expect, type Page, type Request, test } from "@playwright/test";

import { countTitle, deleteRun, insertNode, newRun } from "./support/nodes";
import { setSearch, stubRequests } from "./support/stub";

// Adding by search, from the page to the database, against the stand-in for TMDB
// (support/provider-stub.ts). It answers `<word> <RUN>` with its titles that hold the word, each
// ending in this file's RUN. A case that adds a title has one to itself, or it would be in
// Synapse already when the next case searched for it. So does one that counts details requests,
// since the app caches a title's details.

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

/** The browser's film search for a word, once it's canceled. Call it before the cancel. */
function canceled(page: Page, word: string) {
  const predicate = (request: Request) => {
    const url = new URL(request.url());
    return (
      url.pathname === "/api/metadata/search" &&
      url.searchParams.get("source") === "tmdb_movie" &&
      url.searchParams.get("q") === `${word} ${RUN}`
    );
  };
  return page.waitForEvent("requestfailed", { predicate, timeout: 5_000 });
}

/** Waits until the stub has a search for a word, which it's holding. */
async function heldSearch(word: string) {
  const requests = async () =>
    (await stubRequests(RUN)).filter(({ query }) => query === `${word} ${RUN}`);
  await expect.poll(requests).toMatchObject([{ closed: false }]);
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

test("typing again cancels the search, and shows only the new one's results (AC2)", async ({
  page,
}) => {
  await setSearch("movie", `metropolis ${RUN}`, "hold");
  await search(page, "metropolis");
  await heldSearch("metropolis");
  const first = canceled(page, "metropolis");

  await page.getByRole("searchbox", { name: "Search TMDB" }).fill(`nosferatu ${RUN}`);

  expect((await first).failure()?.errorText).toBe("net::ERR_ABORTED");
  await expect(rows(page)).toHaveText([`Nosferatu ${RUN}1922F. W. MurnauAdd`]);
});

test("changing the medium cancels the search, and searches the new one (AC2)", async ({ page }) => {
  await setSearch("movie", `fargo ${RUN}`, "hold");
  await search(page, "fargo");
  await heldSearch("fargo");
  const film = canceled(page, "fargo");

  await page.getByRole("button", { name: "TV series", exact: true }).click();

  expect((await film).failure()?.errorText).toBe("net::ERR_ABORTED");
  await expect(page.getByRole("searchbox", { name: "Search TMDB" })).toHaveValue(`fargo ${RUN}`);
  await expect(rows(page)).toHaveText([`Fargo ${RUN}2014Noah HawleyAdd`]);
});

test("a canceled search is dropped, and asks TMDB for no details (AC10)", async ({ page }) => {
  const before = (await stubRequests(RUN)).length;
  await setSearch("movie", `playtime ${RUN}`, "hold");
  await search(page, "playtime");
  await heldSearch("playtime");
  const answered = page.waitForResponse("**/api/metadata/search?*");

  await page.getByRole("searchbox", { name: "Search TMDB" }).fill(`ikiru ${RUN}`);

  // Well under 5 seconds, when the app gives up on any search and closes its connection anyway.
  await expect
    .poll(async () => (await stubRequests(RUN))[before].closed, { timeout: 2_000 })
    .toBe(true);
  // Too late for the app to hear it, so it still asks for no details.
  await setSearch("movie", `playtime ${RUN}`, "answer");
  const [ikiru] = (await (await answered).json()).results;
  await expect(rows(page)).toHaveText([`Ikiru ${RUN}1952Akira KurosawaAdd`]);
  // The new search's details are here, so the list would show the canceled one's too.
  expect((await stubRequests(RUN)).slice(before)).toEqual([
    { path: "/3/search/movie", query: `playtime ${RUN}`, closed: true },
    { path: "/3/search/movie", query: `ikiru ${RUN}`, closed: false },
    { path: `/3/movie/${ikiru.externalId}`, query: null, closed: false },
  ]);
});

test("a result lists the title you added by hand, and can be added as new (AC5)", async ({
  page,
}) => {
  const byHand = await insertNode("film", `HEAT ${RUN}`, 1994);
  await search(page, "heat");
  const matches = rows(page).getByRole("list", { name: "You added this by hand" });
  await expect(matches.getByRole("listitem")).toHaveText([`HEAT ${RUN}1994`]);

  await matches.getByRole("link", { name: `HEAT ${RUN}` }).click();
  await expect(page).toHaveURL(`/nodes/${byHand}`);

  await search(page, "heat");
  await rows(page).getByRole("button", { name: "Add as new", exact: true }).click();

  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(`Heat ${RUN}`);
  await expect(main.getByText("1995", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(NODE_PAGE);
  expect(page.url()).not.toContain(byHand);
  expect(await countTitle(`HEAT ${RUN}`)).toBe(1);
  expect(await countTitle(`Heat ${RUN}`)).toBe(1);
});

test("when TMDB fails, you can add by hand or retry (AC6)", async ({ page }) => {
  await setSearch("movie", `alien ${RUN}`, "fail");
  await search(page, "alien");
  const failure = page.getByRole("main").getByText("TMDB isn't responding", { exact: true });
  await expect(failure).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();

  await page.getByRole("button", { name: "Add by hand" }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(`alien ${RUN}`);
  // Its own element, since the trigger's text also holds Base UI's ▼.
  await expect(
    page.getByLabel("Type", { exact: true }).getByText("Film", { exact: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Film", exact: true }).click();
  await expect(failure).toBeVisible();
  await setSearch("movie", `alien ${RUN}`, "answer");
  await page.getByRole("button", { name: "Retry" }).click();

  await expect(rows(page)).toHaveText([`Alien ${RUN}1979Ridley ScottAdd`]);
  await expect(failure).toHaveCount(0);
});
