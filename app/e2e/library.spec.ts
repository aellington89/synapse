import { expect, type Page, test } from "@playwright/test";

import { tabTo } from "./support/keyboard";
import { deleteRun, insertNode, newRun } from "./support/nodes";

const RUN = newRun();
const NODE_PAGE = /\/nodes\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const OTHERS = "People, groups, studios, labels, and universes";

test.afterAll(async () => {
  await deleteRun(RUN);
});

/** A section's row that holds `title`. */
function row(page: Page, section: string, title: string) {
  return page
    .getByRole("region", { name: section })
    .getByRole("listitem")
    .filter({ hasText: title });
}

test("/ redirects to the Library, temporarily (AC6)", async ({ page, request }) => {
  // Temporary, since 1.11 (#14) puts Atlas at /.
  const response = await request.get("/", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(response.headers().location).toBe("/library");

  await page.goto("/");

  await expect(page).toHaveURL("/library");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Library");
  await expect(page).toHaveTitle("Library · Synapse");
});

test("lists a title under Titles and a person in the second section, each linking to its page (AC6)", async ({
  page,
}) => {
  const film = `Stalker ${RUN}`;
  const person = `Andrei Tarkovsky ${RUN}`;
  const filmId = await insertNode("film", film, 1979);
  await insertNode("person", person);

  await page.goto("/library");

  await expect(row(page, "Titles", film)).toContainText("Film");
  await expect(row(page, "Titles", film)).toContainText("1979");
  await expect(row(page, OTHERS, person)).toContainText("Person");
  await expect(row(page, "Titles", person)).toHaveCount(0);

  await row(page, "Titles", film).getByRole("link", { name: film }).click();
  await expect(page).toHaveURL(`/nodes/${filmId}`);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(film);
});

test("Back from a node added from the Library shows the Library with it (AC6)", async ({
  page,
}) => {
  const title = `Solaris ${RUN}`;
  await page.goto("/library");
  await expect(row(page, "Titles", title)).toHaveCount(0);

  await page.getByRole("banner").getByRole("link", { name: "Add" }).click();
  await expect(page).toHaveURL("/add");
  await page.getByRole("button", { name: "Something else" }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Year", { exact: true }).fill("1972");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page).toHaveURL(NODE_PAGE);

  // Back and forward are served from Next's client cache, unless the save revalidated it.
  await page.goBack();
  await expect(page).toHaveURL("/add");
  await page.goBack();

  await expect(page).toHaveURL("/library");
  await expect(row(page, "Titles", title)).toContainText("Film");
  await expect(row(page, "Titles", title)).toContainText("1972");
});

test("the header has Library, Add, and About, marks the current page, and each answers 200 (AC7)", async ({
  page,
}) => {
  const header = page.getByRole("banner");
  const library = header.getByRole("link", { name: "Library" });
  const add = header.getByRole("link", { name: "Add" });
  const about = header.getByRole("link", { name: "About" });
  await page.goto("/library");

  await expect(header.getByRole("link")).toHaveText(["Library", "Add", "About"]);
  await expect(library).toHaveAttribute("aria-current", "page");
  await expect(add).not.toHaveAttribute("aria-current");
  for (const link of [library, add, about]) {
    const href = await link.getAttribute("href");
    expect((await page.request.get(href!)).status()).toBe(200);
  }

  await add.click();

  await expect(page).toHaveURL("/add");
  await expect(add).toHaveAttribute("aria-current", "page");
  await expect(library).not.toHaveAttribute("aria-current");
});

test.describe("at 1024px", () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  test("adds a book by keyboard alone, with 800 BCE, and finds it from the header (AC5, AC10)", async ({
    page,
  }) => {
    const title = `The Iliad ${RUN}`;
    const header = page.getByRole("banner");
    await page.goto("/library");

    await tabTo(page, header.getByRole("link", { name: "Add" }));
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/add");

    // The picker is one Tab stop, with arrow keys between its buttons.
    await tabTo(page, page.getByRole("button", { name: "Film", exact: true }));
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("button", { name: "Something else" })).toBeFocused();
    await page.keyboard.press("Enter");

    const type = page.getByLabel("Type", { exact: true });
    await tabTo(page, type);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toBeVisible();
    // From Film, past TV series and Game.
    for (let presses = 0; presses < 3; presses++) await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    // Contains, since the trigger's text also holds Base UI's ▼, which shadcn's chevron hides.
    await expect(type).toContainText("Book");
    await tabTo(page, page.getByLabel("Title", { exact: true }));
    await page.keyboard.type(title);
    await tabTo(page, page.getByLabel("Year", { exact: true }));
    await page.keyboard.type("800 BCE");
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(NODE_PAGE);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(main.getByText("Book", { exact: true })).toBeVisible();
    await expect(main.getByText("800 BCE", { exact: true })).toBeVisible();

    await tabTo(page, header.getByRole("link", { name: "Library" }));
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL("/library");
    await expect(row(page, "Titles", title)).toContainText("Book");
    await expect(row(page, "Titles", title)).toContainText("800 BCE");
  });
});
