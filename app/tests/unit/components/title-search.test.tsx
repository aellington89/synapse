// The Add page's search, against a fake `fetch`: when it searches (AC1), what a result says (AC1,
// AC3, AC5), that only the latest query's results are ever shown (AC2), and what it says while it
// searches, finds nothing, or fails (AC6). Then, against a fake action, adding a result, and what
// it says when the add is refused (AC4), and the by-hand form under Something else (AC6), whose own
// cases are node-form.test.tsx's. The route is tests/integration/metadata-search.test.ts's,
// and the action tests/unit/lib/actions/metadata.test.ts's.
//
// The timers are fake, so the debounce is exact. user-event waits on real ones, so these cases
// type and click with fireEvent.

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TitleSearch } from "@/components/title-search";
import type { ActionState, FormAction } from "@/lib/actions/state";
import type { SearchResult } from "@/lib/metadata/types";

/** A request the component sent, which the case answers when it chooses. */
type Sent = {
  url: string;
  signal: AbortSignal;
  answer: (results: SearchResult[]) => Promise<void>;
  respond: (response: Response) => Promise<void>;
  fail: (error: Error) => Promise<void>;
};

let sent: Sent[];

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  // It ignores an abort, as a response already on its way does.
  vi.stubGlobal("fetch", (url: string, { signal }: { signal: AbortSignal }) => {
    const { promise, resolve, reject } = Promise.withResolvers<Response>();
    sent.push({
      url,
      signal,
      answer: (results) => act(async () => resolve(Response.json({ results }))),
      respond: (response) => act(async () => resolve(response)),
      fail: (error) => act(async () => reject(error)),
    });
    return promise;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function result(fields: Partial<SearchResult> = {}): SearchResult {
  return {
    source: "tmdb_movie",
    externalId: "438631",
    type: "film",
    title: "Dune",
    year: 2021,
    subtitle: "Denis Villeneuve",
    existingNodeId: null,
    byHandMatches: [],
    ...fields,
  };
}

/** A failed action's answer: a successful one redirects instead. */
const REFUSED: ActionState = { success: false, errors: {}, message: "Couldn't add. Try again." };

/** An action that answers once released. */
function held() {
  const { promise, resolve } = Promise.withResolvers<ActionState>();
  const action = vi.fn<FormAction>(() => promise);
  return { action, release: () => act(async () => resolve(REFUSED)) };
}

function renderSearch(
  action: FormAction = async () => REFUSED,
  byHandAction: FormAction = async () => REFUSED,
) {
  return render(<TitleSearch action={action} byHandAction={byHandAction} />);
}

const field = () => screen.getByRole("searchbox", { name: "Search TMDB" });
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const rows = () => screen.queryAllByRole("listitem").map((row) => row.textContent);
const status = () => screen.getByRole("status");
const button = (name: string) => screen.queryByRole("button", { name });
/** What you're adding: Film, TV series, and Something else. */
const media = () =>
  within(screen.getByRole("group", { name: "What are you adding?" })).getAllByRole("button");
const skeletons = () => document.querySelectorAll('[data-slot="skeleton-row"]');

const FILM_DUNE = "/api/metadata/search?source=tmdb_movie&q=dune";
const TV_DUNE = "/api/metadata/search?source=tmdb_tv&q=dune";

/** Chooses a medium, whose search is sent at once: on the next tick. */
async function choose(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
  await wait(0);
}

/** Types a query and waits out the debounce. */
async function search(query: string) {
  type(query);
  await wait(300);
}

describe("when it searches (AC1)", () => {
  it("waits 300 ms after the last keystroke, then sends the trimmed query once", async () => {
    renderSearch();
    type("dun");
    await wait(299);
    type(" dune ");
    await wait(299);
    expect(sent).toHaveLength(0);

    await wait(1);
    expect(sent.map(({ url }) => url)).toEqual([FILM_DUNE]);
  });

  it.each(["a", "  a  ", "🎬"])("sends nothing for %j, under 2 code points", async (query) => {
    renderSearch();
    await search(query);
    await choose("TV series");
    expect(sent).toHaveLength(0);
  });
});

it("stops at the longest query the server takes", () => {
  renderSearch();
  expect(field()).toHaveAttribute("maxlength", "200");
});

it("shows each result's title, year, and subtitle, and no image (AC1)", async () => {
  renderSearch();
  await search("dune");
  await sent[0].answer([
    result(),
    result({ externalId: "2", title: "Epic", year: -300, subtitle: null }),
    result({ externalId: "3", title: "Untitled", year: null, subtitle: null }),
  ]);

  expect(screen.getByRole("list", { name: "Results" })).toBeVisible();
  expect(rows()).toEqual(["Dune2021Denis VilleneuveAdd", "Epic300 BCEAdd", "UntitledAdd"]);
  expect(screen.queryByRole("img")).toBeNull();
});

describe("only the latest query's results (AC2)", () => {
  it.each(["dune p", "d"])(
    "cancels the last search and clears its results for %j",
    async (next) => {
      renderSearch();
      await search("dune");
      await sent[0].answer([result()]);
      expect(rows()).toHaveLength(1);

      type(next);
      expect(sent[0].signal.aborted).toBe(true);
      expect(rows()).toHaveLength(0);
    },
  );

  it("discards a late response, even one the abort didn't stop", async () => {
    renderSearch();
    await search("dune");
    await search("solaris");
    await sent[1].answer([result({ title: "Solaris" })]);
    await sent[0].answer([result()]);
    expect(rows()).toEqual([expect.stringContaining("Solaris")]);
  });

  it("searches a new medium at once, and cancels the old one's search", async () => {
    renderSearch();
    await search("dune");
    await choose("TV series");
    expect(field()).toHaveValue("dune");
    expect(sent.map(({ url }) => url)).toEqual([FILM_DUNE, TV_DUNE]);
    expect(sent.map(({ signal }) => signal.aborted)).toEqual([true, false]);
  });

  it("never sends a search the medium changed under, before its 300 ms", async () => {
    renderSearch();
    type("dune");
    await choose("TV series");
    await wait(300);
    expect(sent.map(({ url }) => url)).toEqual([TV_DUNE]);
  });

  it("does nothing when the chosen medium is pressed again", async () => {
    renderSearch();
    await search("dune");
    await choose("Film");
    expect(screen.getByRole("button", { name: "Film" })).toHaveAttribute("aria-pressed", "true");
    expect(sent).toHaveLength(1);
    expect(sent[0].signal.aborted).toBe(false);
  });

  it("hides the field for Something else, and searches the kept query on the way back", async () => {
    renderSearch();
    await search("dune");
    await choose("Something else");
    expect(sent[0].signal.aborted).toBe(true);
    expect(screen.queryByRole("searchbox")).toBeNull();

    await choose("Film");
    expect(field()).toHaveValue("dune");
    expect(sent).toHaveLength(2);
  });

  it("cancels its search when it unmounts, sent or still waiting", async () => {
    const first = renderSearch();
    await search("dune");
    first.unmount();
    expect(sent[0].signal.aborted).toBe(true);

    const second = renderSearch();
    type("dune");
    second.unmount();
    await wait(300);
    expect(sent).toHaveLength(1);
  });
});

describe("what it says about a search (AC6)", () => {
  it("shows three skeleton rows from the first keystroke until the answer", async () => {
    renderSearch();
    type("d");
    expect(skeletons()).toHaveLength(0);
    type("du");
    expect(skeletons()).toHaveLength(3);
    await wait(300);
    expect(skeletons()).toHaveLength(3);

    await sent[0].answer([result()]);
    expect(skeletons()).toHaveLength(0);
  });

  it("names the query that found nothing", async () => {
    renderSearch();
    await search(" dune ");
    await sent[0].answer([]);
    expect(status()).toHaveTextContent(/^No results for "dune"$/);
    expect(screen.queryByRole("list")).toBeNull();
    expect(button("Retry")).toBeNull();
    expect(button("Add by hand")).toBeVisible();
  });

  const NOT_SET_UP = "Film and TV search isn't set up. Add TMDB_READ_TOKEN to .env.";
  const refusal = (error: string, code: number) => (request: Sent) =>
    request.respond(Response.json({ error }, { status: code }));
  it.each([
    ["unavailable", refusal("unavailable", 502), "TMDB isn't responding", true],
    ["not configured", refusal("not_configured", 503), NOT_SET_UP, false],
    ["failed", refusal("failed", 500), "Search failed", true],
    ["an error it doesn't know", refusal("toString", 500), "Search failed", true],
    ["a page", (r: Sent) => r.respond(new Response("<html>")), "Search failed", true],
    ["no results list", (r: Sent) => r.respond(Response.json({})), "Search failed", true],
    ["no answer", (r: Sent) => r.fail(new TypeError("fetch failed")), "Search failed", true],
  ])("explains a failure: %s", async (_, fail, message, retries) => {
    renderSearch();
    await search("dune");
    await fail(sent[0]);
    expect(status().textContent).toBe(message);
    expect(button("Retry") !== null).toBe(retries);
    expect(button("Add by hand")).toBeVisible();

    await search("dune 2");
    expect(status()).toBeEmptyDOMElement();
    await sent[1].answer([result()]);
    expect(rows()).toHaveLength(1);
  });

  it("retries the same search at once, and moves focus to the field", async () => {
    renderSearch();
    await search("dune");
    await refusal("unavailable", 502)(sent[0]);

    button("Retry")!.focus();
    fireEvent.click(button("Retry")!);
    expect(button("Retry")).toBeNull();
    expect(status()).toBeEmptyDOMElement();
    expect(field()).toHaveFocus();

    await wait(0);
    expect(sent.map(({ url }) => url)).toEqual([FILM_DUNE, FILM_DUNE]);
    await sent[1].answer([result()]);
    expect(rows()).toHaveLength(1);
  });

  it("never shows a canceled search's failure (AC2)", async () => {
    renderSearch();
    await search("dune");
    type("dune p");
    await refusal("unavailable", 502)(sent[0]);
    expect(status()).toBeEmptyDOMElement();
    expect(skeletons()).toHaveLength(3);
  });

  it("announces how many results there are, in one live region", async () => {
    renderSearch();
    const region = status();
    await search("dune");
    expect(region).toBeEmptyDOMElement();
    await sent[0].answer([result()]);
    expect(region).toHaveTextContent(/^1 result$/);

    await search("dune p");
    expect(region).toBeEmptyDOMElement();
    await sent[1].answer(["1", "2", "3"].map((externalId) => result({ externalId })));
    expect(region).toHaveTextContent(/^3 results$/);
    expect(status()).toBe(region);
  });

  it("offers Add by hand once there's a query, which switches to Something else", async () => {
    renderSearch();
    expect(button("Add by hand")).toBeNull();
    await search("dune");
    fireEvent.click(button("Add by hand")!);
    expect(button("Something else")).toHaveAttribute("aria-pressed", "true");
    expect(sent[0].signal.aborted).toBe(true);
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(button("Add by hand")).toBeNull();
  });
});

describe("adding by hand (AC6)", () => {
  const title = () => screen.getByLabelText("Title");

  it.each([
    ["Film", "film"],
    ["TV series", "tv"],
  ])("Add by hand carries %s and the query into the form, and focuses Title", async (...row) => {
    const [medium, nodeType] = row;
    const action = vi.fn<FormAction>(async () => REFUSED);
    const byHandAction = vi.fn<FormAction>(async () => REFUSED);
    renderSearch(action, byHandAction);
    await choose(medium);
    await search(" dune ");
    fireEvent.click(button("Add by hand")!);

    expect(screen.getByLabelText("Type")).toHaveTextContent(medium);
    expect(title()).toHaveValue("dune");
    expect(title()).toHaveFocus();

    await act(async () => void fireEvent.click(button("Add")!));
    expect(Object.fromEntries(byHandAction.mock.calls[0][1])).toEqual({
      type: nodeType,
      title: "dune",
      year: "",
    });
    expect(action).not.toHaveBeenCalled();
  });

  it("opens a blank form for Something else, and leaves focus on it", async () => {
    renderSearch();
    await choose("TV series");
    await search("dune");
    // Filled in by Add by hand first, which mustn't carry over.
    fireEvent.click(button("Add by hand")!);
    await choose("Film");

    button("Something else")!.focus();
    await choose("Something else");
    expect(screen.getByLabelText("Type")).toHaveTextContent("Film");
    expect(title()).toHaveValue("");
    expect(button("Something else")).toHaveFocus();
  });

  it("keeps you on the form until its save is answered, so it can't be added from TMDB too", async () => {
    const { action, release } = held();
    renderSearch(undefined, action);
    await search("dune");
    fireEvent.click(button("Add by hand")!);

    try {
      await act(async () => void fireEvent.click(button("Add")!));
      for (const medium of media()) expect(medium).toBeDisabled();
      await choose("Film");
      expect(title()).toHaveValue("dune");
      expect(sent).toHaveLength(1);
    } finally {
      await release();
    }
    for (const medium of media()) expect(medium).toBeEnabled();
    expect(screen.getByRole("alert")).toHaveTextContent(REFUSED.message);
    expect(title()).toHaveValue("dune");
  });
});

describe("what Synapse already holds", () => {
  const link = (name: string) => screen.getByRole("link", { name });

  it("marks a result in Synapse, and links it to its page (AC3)", async () => {
    renderSearch();
    await search("dune");
    await sent[0].answer([
      result({ existingNodeId: "node-1" }),
      result({ externalId: "2", title: "Dune: Part Two" }),
    ]);
    expect(link("Dune")).toHaveAttribute("href", "/nodes/node-1");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(rows()).toEqual([
      expect.stringContaining("In Synapse"),
      expect.not.stringContaining("In Synapse"),
    ]);
    expect(screen.queryByText("You added this by hand")).toBeNull();
    // Only the new one can be added.
    expect(button("Add")).toHaveAccessibleDescription("Dune: Part Two 2021");
    expect(button("Add as new")).toBeNull();
  });

  it("lists each title added by hand that a result matches, and Add as new (AC5)", async () => {
    renderSearch();
    await search("dune");
    await sent[0].answer([
      result({
        byHandMatches: [
          { id: "a", title: "dune", year: -300 },
          { id: "b", title: "DUNE", year: 2020 },
          { id: "c", title: "Dune", year: null },
        ],
      }),
    ]);
    expect(screen.getByText("You added this by hand")).toBeVisible();
    const matches = within(screen.getByRole("list", { name: "You added this by hand" }));
    expect(matches.getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "dune300 BCE",
      "DUNE2020",
      "Dune",
    ]);
    expect(matches.getAllByRole("link").map((match) => match.getAttribute("href"))).toEqual([
      "/nodes/a",
      "/nodes/b",
      "/nodes/c",
    ]);
    expect(button("Add as new")).toBeVisible();
    expect(button("Add")).toBeNull();
    expect(screen.queryByText("In Synapse")).toBeNull();
  });
});

describe("adding a result (AC4)", () => {
  const BY_HAND = [{ id: "a", title: "Dune", year: null }];
  /** Every row's add button, whatever it says. */
  const adds = () =>
    within(screen.getByRole("list", { name: "Results" })).getAllByRole<HTMLButtonElement>("button");
  const labels = () => adds().map((add) => add.textContent);
  const click = (add: HTMLElement) => act(async () => void fireEvent.click(add));

  it.each([
    ["Add", "Film", { source: "tmdb_movie", externalId: "11" }, []],
    ["Add as new", "TV series", { source: "tmdb_tv", externalId: "12" }, BY_HAND],
  ] as const)("%s posts the source and the id, and nothing else", async (...row) => {
    const [name, medium, ids, byHandMatches] = row;
    const action = vi.fn<FormAction>(async () => REFUSED);
    renderSearch(action);
    await choose(medium);
    await search("dune");
    await sent[0].answer([result({ ...ids, byHandMatches: [...byHandMatches] })]);

    await click(button(name)!);
    expect(action).toHaveBeenCalledOnce();
    expect([...action.mock.calls[0][1].entries()]).toEqual(Object.entries(ids));
  });

  it("disables every row's button while one is added, and adds once", async () => {
    const { action, release } = held();
    renderSearch(action);
    await search("dune");
    await sent[0].answer([
      result({ externalId: "1" }),
      result({ externalId: "2" }),
      result({ externalId: "3", byHandMatches: BY_HAND }),
    ]);

    const [, second] = adds();
    try {
      await click(second);
      expect(labels()).toEqual(["Add", "Adding…", "Add as new"]);
      for (const add of adds()) expect(add).toBeDisabled();
      // Saving it by hand as well would add it twice.
      expect(button("Add by hand")).toBeDisabled();
      await click(second);
    } finally {
      // React holds every later transition, the next cases' included, until this one finishes.
      await release();
    }

    expect(labels()).toEqual(["Add", "Add", "Add as new"]);
    for (const add of adds()) expect(add).toBeEnabled();
    expect(button("Add by hand")).toBeEnabled();
    expect(action).toHaveBeenCalledOnce();
  });

  it("keeps a new search's buttons disabled until the add is answered", async () => {
    const { action, release } = held();
    renderSearch(action);
    await search("dune");
    await sent[0].answer([result({ externalId: "1" })]);

    try {
      await click(button("Add")!);
      await search("dune 2");
      await sent[1].answer([result({ externalId: "2" }), result({ externalId: "1" })]);
      expect(labels()).toEqual(["Add", "Adding…"]);
      for (const add of adds()) expect(add).toBeDisabled();
    } finally {
      await release();
    }
    for (const add of adds()) expect(add).toBeEnabled();
  });

  it("describes each button by its result's title and year", async () => {
    renderSearch();
    await search("dune");
    await sent[0].answer([
      result({ externalId: "1" }),
      result({ externalId: "2", year: 1984 }),
      result({ externalId: "3", title: "Dune Drifter", year: null, byHandMatches: BY_HAND }),
    ]);
    const [first, second, third] = adds();
    expect(first).toHaveAccessibleDescription("Dune 2021");
    expect(second).toHaveAccessibleDescription("Dune 1984");
    expect(third).toHaveAccessibleDescription("Dune Drifter");
  });

  it("says the add failed, and keeps the results, when the action can't answer", async () => {
    const unreachable = new TypeError("Failed to fetch");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    renderSearch(() => Promise.reject(unreachable));
    await search("dune");
    await sent[0].answer([result()]);

    await click(button("Add")!);
    expect(screen.getByRole("alert")).toHaveTextContent(REFUSED.message);
    expect(rows()).toHaveLength(1);
    expect(button("Add")).toBeEnabled();
    expect(log).toHaveBeenCalledExactlyOnceWith(
      "TitleSearch: the action didn't answer",
      unreachable,
    );
    log.mockRestore();
  });

  it("says why an add was refused, in the picked row and on its button alone", async () => {
    renderSearch();
    await search("dune");
    await sent[0].answer([
      result({ externalId: "1" }),
      result({ externalId: "2", year: 1984, byHandMatches: BY_HAND }),
    ]);
    expect(screen.queryByRole("alert")).toBeNull();

    await click(button("Add as new")!);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/^Couldn't add\. Try again\.$/);
    expect(button("Add as new")!.closest("form")).toContainElement(alert);
    expect(button("Add as new")).toHaveAccessibleDescription("Dune 1984 Couldn't add. Try again.");
    expect(button("Add")).toHaveAccessibleDescription("Dune 2021");
  });

  it("moves focus back to the picked button when the add lost it", async () => {
    const { action, release } = held();
    renderSearch(action);
    await search("dune");
    await sent[0].answer([result({ externalId: "1" }), result({ externalId: "2" })]);

    const [first] = adds();
    try {
      first.focus();
      await click(first);
      // As Chromium does to a focused button that's disabled. jsdom keeps focus on it.
      first.blur();
      expect(document.body).toHaveFocus();
    } finally {
      await release();
    }
    expect(first).toHaveFocus();
  });

  it("names the title in a refusal that arrives after you've typed on, and leaves focus in the field", async () => {
    const { action, release } = held();
    renderSearch(action);
    await search("dune");
    await sent[0].answer([result()]);

    try {
      await click(button("Add")!);
      field().focus();
      await search("alien");
      await sent[1].answer([result({ externalId: "348", title: "Alien" })]);
    } finally {
      await release();
    }
    // Below the results, since its row is gone.
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/^Dune: Couldn't add\. Try again\.$/);
    const list = screen.getByRole("list", { name: "Results" });
    expect(list.compareDocumentPosition(alert)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(field()).toHaveFocus();
  });

  it("shows a late refusal in the picked row when a new search lists it too", async () => {
    const { action, release } = held();
    renderSearch(action);
    await search("dune");
    await sent[0].answer([result()]);

    try {
      await click(button("Add")!);
      field().focus();
      await search("dune 2021");
      await sent[1].answer([result()]);
    } finally {
      await release();
    }
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/^Couldn't add\. Try again\.$/);
    expect(button("Add")!.closest("form")).toContainElement(alert);
    expect(field()).toHaveFocus();
  });

  it("keeps you on the search until the add is answered, so it can't be saved by hand too", async () => {
    const { action, release } = held();
    renderSearch(action);
    await search("dune");
    await sent[0].answer([result()]);

    try {
      await click(button("Add")!);
      for (const medium of media()) expect(medium).toBeDisabled();
      await choose("Something else");
      expect(field()).toBeVisible();
    } finally {
      await release();
    }
    for (const medium of media()) expect(medium).toBeEnabled();
    expect(screen.getByRole("alert")).toHaveTextContent(REFUSED.message);
  });

  it.each([
    ["query", async () => search("dune 2"), async () => search("dune")],
    ["medium", async () => choose("TV series"), async () => choose("Film")],
  ])("hides a refusal once the %s changes, for good", async (_, change, changeBack) => {
    renderSearch();
    await search("dune");
    await sent[0].answer([result()]);
    await click(button("Add")!);
    expect(screen.getByRole("alert")).toBeVisible();

    await change();
    expect(screen.queryByRole("alert")).toBeNull();
    await changeBack();
    await sent[2].answer([result()]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(button("Add")).toHaveAccessibleDescription("Dune 2021");
  });

  it("hides a refusal while another result is added, then shows that one's", async () => {
    const { action, release } = held();
    action.mockResolvedValueOnce({ ...REFUSED });
    renderSearch(action);
    await search("dune");
    await sent[0].answer([result({ externalId: "1" }), result({ externalId: "2", year: 1984 })]);
    const [first, second] = adds();
    await click(first);

    try {
      await click(second);
      expect(screen.queryByRole("alert")).toBeNull();
    } finally {
      await release();
    }
    expect(screen.getByRole("alert")).toHaveTextContent(/^Couldn't add\. Try again\.$/);
    expect(first).toHaveAccessibleDescription("Dune 2021");
    expect(second).toHaveAccessibleDescription("Dune 1984 Couldn't add. Try again.");
  });
});
