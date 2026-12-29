// The server action that adds a search result (#7), against a mocked add path: it checks the
// posted source and id first, adds the title on `db` and opens its page (AC7, AC4), and says why
// an add failed, logging the cause. The real add path is add-title.test.ts's.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { addFromSearchAction } from "@/lib/actions/metadata";
import type { ActionState } from "@/lib/actions/state";
import { db } from "@/lib/db";
import { addTitleFromProvider } from "@/lib/metadata/add-title";
import {
  ProviderError,
  ProviderNotFound,
  ProviderRecordUnusable,
  ProviderUnavailable,
} from "@/lib/metadata/http";

vi.mock("@/lib/metadata/add-title", () => ({ addTitleFromProvider: vi.fn() }));

// The real `redirect` throws, so this one does too: a redirect inside the action's `try` would
// be caught and turned into "Couldn't add", and these cases would see it.
const redirected = new Error("NEXT_REDIRECT");
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  redirect: vi.fn(() => {
    throw redirected;
  }),
}));
const { redirect } = await import("next/navigation");

// The real one needs a request's store, which a unit test hasn't got.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const { revalidatePath } = await import("next/cache");

const ID = "0193b5c4-7a2e-7000-8000-000000000001";
const prev: ActionState = { success: false, errors: {}, message: "" };
const film = { source: "tmdb_movie", externalId: "27205" };

/** Posts a result's form, with any other fields a tampered one holds. */
function add(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return addFromSearchAction(prev, data);
}

let log: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  // Each case sets its own: reset drops the last one's, and puts back `redirect`'s throw.
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe("addFromSearchAction", () => {
  it.each([
    ["adds the title (AC4, AC7)", true],
    ["finds a title already in Synapse (AC3)", false],
  ])("%s, revalidates the Library, then opens the node's page", async (_, created) => {
    vi.mocked(addTitleFromProvider).mockResolvedValue({ nodeId: ID, created });

    await expect(add(film)).rejects.toBe(redirected);

    expect(addTitleFromProvider).toHaveBeenCalledExactlyOnceWith(db, film);
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith("/library");
    expect(redirect).toHaveBeenCalledExactlyOnceWith(`/nodes/${ID}`);
    expect(log).not.toHaveBeenCalled();
  });

  it("passes on no title, year, or URL from the post (AC4)", async () => {
    vi.mocked(addTitleFromProvider).mockResolvedValue({ nodeId: ID, created: true });

    await expect(
      add({ ...film, title: "Not Inception", year: "1901", url: "http://127.0.0.1/" }),
    ).rejects.toBe(redirected);

    expect(addTitleFromProvider).toHaveBeenCalledExactlyOnceWith(db, film);
  });

  // The form's inputs are hidden, so the message is the form's: a field's would show nowhere.
  it.each([
    ["a source search doesn't have", { source: "tmdb_person" }, "Choose Film or TV series"],
    ["a malformed id", { externalId: "27205/.." }, "Choose a title from the results"],
  ])("refuses %s before adding anything", async (_, fields, message) => {
    expect(await add({ ...film, ...fields })).toEqual({ success: false, errors: {}, message });

    expect(addTitleFromProvider).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it.each<[string, Error, string, string]>([
    [
      "TMDB is unreachable",
      new ProviderUnavailable(
        "TMDB",
        null,
        "TMDB is unreachable for /3/movie/27205: ENOTFOUND",
        new Error("fetch"),
      ),
      "TMDB isn't responding. Try again.",
      "TMDB is unreachable for /3/movie/27205: ENOTFOUND",
    ],
    [
      "TMDB has no such title",
      new ProviderNotFound("TMDB", 404, "TMDB answered 404 for /3/movie/27205"),
      "TMDB no longer has this title",
      "TMDB answered 404 for /3/movie/27205",
    ],
    [
      "TMDB's record can't be stored",
      new ProviderRecordUnusable("TMDB", 200, "tmdb_movie/27205 has no usable title"),
      "TMDB's record for this title can't be added",
      "tmdb_movie/27205 has no usable title",
    ],
    [
      "TMDB refuses the token",
      new ProviderError("TMDB", 401, "TMDB answered 401 for /3/movie/27205"),
      "Couldn't add. Try again.",
      "TMDB answered 401 for /3/movie/27205",
    ],
    [
      "a query fails",
      new Error("Failed query: insert into nodes", { cause: new Error("connect ECONNREFUSED") }),
      "Couldn't add. Try again.",
      "connect ECONNREFUSED",
    ],
    [
      "the title is deleted during the add",
      new Error("tmdb_movie/27205 was added, then deleted, during this add"),
      "Couldn't add. Try again.",
      "tmdb_movie/27205 was added, then deleted, during this add",
    ],
  ])("says so, and logs the cause, when %s", async (_, thrown, message, why) => {
    vi.mocked(addTitleFromProvider).mockRejectedValue(thrown);

    expect(await add(film)).toEqual({ success: false, errors: {}, message });

    expect(log.mock.calls).toEqual([[`addFromSearchAction: ${why}`]]);
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });
});
