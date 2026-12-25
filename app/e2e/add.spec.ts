import { expect, type Page, test } from "@playwright/test";

import { countTitle, deleteRun, newRun } from "./support/nodes";

const RUN = newRun();
const NODE_PAGE = /\/nodes\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test.afterAll(async () => {
  await deleteRun(RUN);
});

/** Opens the Add page's by-hand form, under Something else. */
async function openForm(page: Page) {
  await page.goto("/add");
  await page.getByRole("button", { name: "Something else" }).click();
}

async function chooseType(page: Page, type: string) {
  await page.getByLabel("Type", { exact: true }).click();
  await page.getByRole("option", { name: type, exact: true }).click();
}

/**
 * Opens the by-hand form, fills it in, and clicks Add. The title goes in Title or Name, whichever
 * the type asks for, and Year is left empty unless given.
 */
async function add(page: Page, fields: { type?: string; title: string; year?: string }) {
  await openForm(page);
  if (fields.type) await chooseType(page, fields.type);
  await page.getByLabel(/^(Title|Name)$/).fill(fields.title);
  if (fields.year) await page.getByLabel("Year", { exact: true }).fill(fields.year);
  await page.getByRole("button", { name: "Add", exact: true }).click();
}

test("adds a film with a year and opens its page (AC1)", async ({ page }) => {
  const title = `Stalker ${RUN}`;

  await add(page, { title, year: "1979" });

  await expect(page).toHaveURL(NODE_PAGE);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(main.getByText("Film", { exact: true })).toBeVisible();
  await expect(main.getByText("1979", { exact: true })).toBeVisible();
});

test("adds a person, who has a name and no year (AC1)", async ({ page }) => {
  const name = `Andrei Tarkovsky ${RUN}`;
  await openForm(page);

  await chooseType(page, "Person");

  await expect(page.getByLabel("Year", { exact: true })).toHaveCount(0);
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Add", exact: true }).click();

  await expect(page).toHaveURL(NODE_PAGE);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(main.getByText("Person", { exact: true })).toBeVisible();
});

test("refuses a universe already in Synapse, ignoring case, with a link to it (AC2)", async ({
  page,
}) => {
  const name = `Arda ${RUN}`;
  await add(page, { type: "Universe", title: name });
  await expect(page).toHaveURL(NODE_PAGE);
  const existing = page.url();

  await add(page, { type: "Universe", title: `arda ${RUN}` });

  // Within main: Next's route announcer is an alert too.
  const alert = page.getByRole("main").getByRole("alert");
  await expect(alert).toContainText(`A universe called "${name}" is already in Synapse`);
  // Not lost to <body>, where Chromium sends it when the focused Add is disabled.
  await expect(page.getByRole("button", { name: "Add", exact: true })).toBeFocused();
  await alert.getByRole("link", { name: "Open it" }).click();
  await expect(page).toHaveURL(existing);
  expect(await countTitle(`arda ${RUN}`)).toBe(0);
});

test("adds a second film with a title already in Synapse (AC2)", async ({ page }) => {
  const title = `Solaris ${RUN}`;
  await add(page, { title, year: "1972" });
  await expect(page).toHaveURL(NODE_PAGE);
  const first = page.url();

  await add(page, { title, year: "2002" });

  await expect(page).toHaveURL(NODE_PAGE);
  expect(page.url()).not.toBe(first);
  expect(await countTitle(title)).toBe(2);
});

test("Add is disabled while it saves, and a double click saves once (AC3)", async ({ page }) => {
  const title = `Mirror ${RUN}`;
  let posts = 0;
  page.on("request", (request) => {
    if (request.method() === "POST") posts += 1;
  });
  // Holds the save until the button has been checked. Without that, the second click is no test
  // of the button: React drops a submit queued behind one that redirects.
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/add", async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });
  await openForm(page);
  await page.getByLabel("Title", { exact: true }).fill(title);

  await page.getByRole("button", { name: "Add", exact: true }).dblclick();

  await expect(page.getByRole("button", { name: "Adding…", exact: true })).toBeDisabled();
  // Nor can the same title be added from a search meanwhile (#7).
  await expect(page.getByRole("button", { name: "Film", exact: true })).toBeDisabled();
  await page.getByLabel("Title", { exact: true }).press("Enter");
  release();
  await expect(page).toHaveURL(NODE_PAGE);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(title);
  expect(posts).toBe(1);
  expect(await countTitle(title)).toBe(1);
});

test("a failed save says why and keeps the input (AC4)", async ({ page }) => {
  await openForm(page);
  await chooseType(page, "Book");
  await page.getByLabel("Year", { exact: true }).fill("10.4");

  await page.getByRole("button", { name: "Add", exact: true }).click();

  const main = page.getByRole("main");
  await expect(main.getByText("Title is required", { exact: true })).toBeVisible();
  await expect(
    main.getByText("Year must be a whole number, like 1999 or 300 BCE", { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Year", { exact: true })).toHaveValue("10.4");
  // On the first field to fix, which reads out its message, not lost to <body>.
  await expect(page.getByLabel("Title", { exact: true })).toBeFocused();
  // Contains, since the trigger's text also holds Base UI's ▼, which shadcn's chevron hides.
  await expect(page.getByLabel("Type", { exact: true })).toContainText("Book");

  // The type kept is the one posted, not only the one shown.
  const title = `The Odyssey ${RUN}`;
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Year", { exact: true }).fill("700 BCE");
  await page.getByRole("button", { name: "Add", exact: true }).click();

  await expect(page).toHaveURL(NODE_PAGE);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(main.getByText("Book", { exact: true })).toBeVisible();
  await expect(main.getByText("700 BCE", { exact: true })).toBeVisible();
});

test("a save from a page older than the running build says to reload (AC4)", async ({ page }) => {
  // A rebuild gives each action a new id. Posting an id the server doesn't know, as an Add page
  // opened before `docker compose up --build` would, gets the server's real answer to that.
  await page.route("**/add", async (route) => {
    const headers = route.request().headers();
    if (route.request().method() !== "POST" || !headers["next-action"]) return route.continue();
    const id = headers["next-action"];
    const stale = id.slice(0, -1) + (id.endsWith("0") ? "1" : "0");
    await route.continue({ headers: { ...headers, "next-action": stale } });
  });
  const title = `Nostalghia ${RUN}`;

  await add(page, { title, year: "1983" });

  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Synapse has been updated since this page opened. Reload the page, then save again.",
  );
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(title);
  await expect(page.getByLabel("Year", { exact: true })).toHaveValue("1983");
  expect(await countTitle(title)).toBe(0);
});

test("a refused search result says why, and Add by hand takes the query along (#7, AC4, AC6)", async ({
  page,
}) => {
  // The search is answered here, so nothing is sent to TMDB. The add is the server's own answer: it
  // refuses the id 0 before it asks TMDB for anything.
  const film = { source: "tmdb_movie", type: "film", existingNodeId: null, byHandMatches: [] };
  await page.route("**/api/metadata/search?*", (route) =>
    route.fulfill({
      json: {
        results: [
          { ...film, externalId: "1", title: "Dune", year: 1984, subtitle: "David Lynch" },
          { ...film, externalId: "0", title: "Dune", year: 2021, subtitle: "Denis Villeneuve" },
        ],
      },
    }),
  );
  await page.goto("/add");
  await page.getByRole("searchbox", { name: "Search TMDB" }).fill("dune");
  const row = page.getByRole("list", { name: "Results" }).getByRole("listitem").nth(1);
  await expect(row.getByText("2021", { exact: true })).toBeVisible();
  await expect(row.getByText("Denis Villeneuve", { exact: true })).toBeVisible();

  await row.getByRole("button", { name: "Add", exact: true }).click();

  await expect(row.getByRole("alert")).toHaveText("Choose a title from the results");
  // Not lost to <body>, where Chromium sends it when the picked button is disabled.
  await expect(row.getByRole("button", { name: "Add", exact: true })).toBeFocused();

  await page.getByRole("button", { name: "Add by hand" }).click();

  await expect(page.getByLabel("Title", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("dune");
  // Its own element, since the trigger's text also holds Base UI's ▼.
  await expect(
    page.getByLabel("Type", { exact: true }).getByText("Film", { exact: true }),
  ).toBeVisible();
});
