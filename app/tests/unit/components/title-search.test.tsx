// The Add page's search, against a fake `fetch`: when it searches (AC1), what a result says (AC1),
// and that only the latest query's results are ever shown (AC2). The route is
// tests/integration/metadata-search.test.ts's.
//
// The timers are fake, so the debounce is exact. user-event waits on real ones, so these cases
// type and click with fireEvent.

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TitleSearch } from "@/components/title-search";
import type { SearchResult } from "@/lib/metadata/types";

/** A request the component sent, which the case answers when it chooses. */
type Sent = {
  url: string;
  signal: AbortSignal;
  answer: (results: SearchResult[], status?: number) => Promise<void>;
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
      answer: (results, status = 200) =>
        act(async () => resolve(Response.json({ results }, { status }))),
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

const field = () => screen.getByRole("searchbox", { name: "Search TMDB" });
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const rows = () => screen.queryAllByRole("listitem").map((row) => row.textContent);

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
    render(<TitleSearch />);
    type("dun");
    await wait(299);
    type(" dune ");
    await wait(299);
    expect(sent).toHaveLength(0);

    await wait(1);
    expect(sent.map(({ url }) => url)).toEqual([FILM_DUNE]);
  });

  it.each(["a", "  a  ", "🎬"])("sends nothing for %j, under 2 code points", async (query) => {
    render(<TitleSearch />);
    await search(query);
    await choose("TV series");
    expect(sent).toHaveLength(0);
  });
});

it("stops at the longest query the server takes", () => {
  render(<TitleSearch />);
  expect(field()).toHaveAttribute("maxlength", "200");
});

it("shows each result's title, year, and subtitle, and no image (AC1)", async () => {
  render(<TitleSearch />);
  await search("dune");
  await sent[0].answer([
    result(),
    result({ externalId: "2", title: "Epic", year: -300, subtitle: null }),
    result({ externalId: "3", title: "Untitled", year: null, subtitle: null }),
  ]);

  expect(screen.getByRole("list", { name: "Results" })).toBeVisible();
  expect(rows()).toEqual(["Dune2021Denis Villeneuve", "Epic300 BCE", "Untitled"]);
  expect(screen.queryByRole("img")).toBeNull();
});

describe("only the latest query's results (AC2)", () => {
  it.each(["dune p", "d"])(
    "cancels the last search and clears its results for %j",
    async (next) => {
      render(<TitleSearch />);
      await search("dune");
      await sent[0].answer([result()]);
      expect(rows()).toHaveLength(1);

      type(next);
      expect(sent[0].signal.aborted).toBe(true);
      expect(rows()).toHaveLength(0);
    },
  );

  it("discards a late response, even one the abort didn't stop", async () => {
    render(<TitleSearch />);
    await search("dune");
    await search("solaris");
    await sent[1].answer([result({ title: "Solaris" })]);
    await sent[0].answer([result()]);
    expect(rows()).toEqual([expect.stringContaining("Solaris")]);
  });

  it("searches a new medium at once, and cancels the old one's search", async () => {
    render(<TitleSearch />);
    await search("dune");
    await choose("TV series");
    expect(field()).toHaveValue("dune");
    expect(sent.map(({ url }) => url)).toEqual([FILM_DUNE, TV_DUNE]);
    expect(sent.map(({ signal }) => signal.aborted)).toEqual([true, false]);
  });

  it("never sends a search the medium changed under, before its 300 ms", async () => {
    render(<TitleSearch />);
    type("dune");
    await choose("TV series");
    await wait(300);
    expect(sent.map(({ url }) => url)).toEqual([TV_DUNE]);
  });

  it("does nothing when the chosen medium is pressed again", async () => {
    render(<TitleSearch />);
    await search("dune");
    await choose("Film");
    expect(screen.getByRole("button", { name: "Film" })).toHaveAttribute("aria-pressed", "true");
    expect(sent).toHaveLength(1);
    expect(sent[0].signal.aborted).toBe(false);
  });

  it("hides the field for Something else, and searches the kept query on the way back", async () => {
    render(<TitleSearch />);
    await search("dune");
    await choose("Something else");
    expect(sent[0].signal.aborted).toBe(true);
    expect(screen.queryByRole("searchbox")).toBeNull();

    await choose("Film");
    expect(field()).toHaveValue("dune");
    expect(sent).toHaveLength(2);
  });

  it("cancels its search when it unmounts, sent or still waiting", async () => {
    const first = render(<TitleSearch />);
    await search("dune");
    first.unmount();
    expect(sent[0].signal.aborted).toBe(true);

    const second = render(<TitleSearch />);
    type("dune");
    second.unmount();
    await wait(300);
    expect(sent).toHaveLength(1);
  });
});

it("shows nothing for a failed search, and searches again after it", async () => {
  render(<TitleSearch />);
  await search("dune");
  await sent[0].answer([result()], 502);
  expect(rows()).toHaveLength(0);

  await search("dune 2");
  await sent[1].fail(new TypeError("Failed to fetch"));
  expect(rows()).toHaveLength(0);

  await search("dune 3");
  await sent[2].answer([result()]);
  expect(rows()).toHaveLength(1);
});
