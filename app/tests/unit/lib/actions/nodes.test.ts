// The Add form's server action, against mocked data functions: it checks the form before any
// query (AC4), saves and redirects (AC1), refuses a duplicate universe with a link to the one
// already in Synapse (AC2), and says why a save failed, logging pg's own error (AC4). The real
// queries are node-data.test.ts's, and the real navigation is e2e/add.spec.ts's (part 4b).

import { DatabaseError } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createNodeAction } from "@/lib/actions/nodes";
import type { ActionState } from "@/lib/actions/state";
import { db } from "@/lib/db";
import { createNode, findSameName } from "@/lib/nodes/nodes";

vi.mock("@/lib/nodes/nodes", () => ({ createNode: vi.fn(), findSameName: vi.fn() }));

// The real `redirect` throws, so this one does too: a redirect inside the action's `try` would
// be caught and turned into "Couldn't save", and these cases would see it.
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

/** The form as the browser posts it. A field left out isn't on the form (an entity's Year). */
function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

/** pg's unique violation, as Drizzle rejects with it (`errors.test.ts`). */
function uniqueViolation(constraint: string) {
  const error = new DatabaseError("duplicate key value violates unique constraint", 0, "error");
  error.code = "23505";
  error.constraint = constraint;
  return new Error("Failed query: insert into nodes", { cause: error });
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

describe("createNodeAction", () => {
  it.each<[string, Record<string, string>, Record<string, string[]>]>([
    [
      "a blank title and a decimal year",
      { type: "film", title: "  ", year: "10.4" },
      {
        title: ["Title is required"],
        year: ["Year must be a whole number, like 1999 or 300 BCE"],
      },
    ],
    [
      "a type the form doesn't offer",
      { type: "moment", title: "Ending" },
      { type: ["Choose a type"] },
    ],
  ])("refuses %s before any query (AC4)", async (_, fields, errors) => {
    const state = await createNodeAction(prev, form(fields));

    expect(state).toEqual({ success: false, errors, message: "" });
    expect(createNode).not.toHaveBeenCalled();
  });

  it("saves the trimmed title and the stored year, revalidates the Library, then opens the node's page (AC1)", async () => {
    vi.mocked(createNode).mockResolvedValue({ id: ID });

    await expect(
      createNodeAction(prev, form({ type: "book", title: "  The Iliad\u00A0", year: "800 BCE" })),
    ).rejects.toBe(redirected);

    expect(createNode).toHaveBeenCalledExactlyOnceWith(db, {
      type: "book",
      title: "The Iliad",
      year: -800,
    });
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith("/library");
    expect(redirect).toHaveBeenCalledExactlyOnceWith(`/nodes/${ID}`);
  });

  it("saves a person, who has no Year field, with no year", async () => {
    vi.mocked(createNode).mockResolvedValue({ id: ID });

    await expect(
      createNodeAction(prev, form({ type: "person", title: "Andrei Tarkovsky" })),
    ).rejects.toBe(redirected);

    expect(createNode).toHaveBeenCalledExactlyOnceWith(db, {
      type: "person",
      title: "Andrei Tarkovsky",
      year: null,
    });
  });

  it("refuses a universe already in Synapse, with a link to it (AC2)", async () => {
    vi.mocked(createNode).mockRejectedValue(uniqueViolation("nodes_unique_name"));
    vi.mocked(findSameName).mockResolvedValue([{ id: ID, title: "Middle-earth", year: null }]);

    const state = await createNodeAction(prev, form({ type: "universe", title: "middle-earth " }));

    expect(findSameName).toHaveBeenCalledExactlyOnceWith(db, "universe", "middle-earth");
    expect(state).toEqual({
      success: false,
      errors: {},
      message: 'A universe called "Middle-earth" is already in Synapse',
      existing: { id: ID, title: "Middle-earth" },
    });
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it("still refuses the duplicate when the existing universe is gone by the lookup", async () => {
    vi.mocked(createNode).mockRejectedValue(uniqueViolation("nodes_unique_name"));
    vi.mocked(findSameName).mockResolvedValue([]);

    const state = await createNodeAction(prev, form({ type: "universe", title: "middle-earth" }));

    expect(state).toEqual({
      success: false,
      errors: {},
      message: 'A universe called "middle-earth" is already in Synapse',
    });
  });

  it.each<[string, () => void]>([
    [
      "the save",
      () => {
        vi.mocked(createNode).mockRejectedValue(
          new Error("Failed query: insert into nodes", {
            cause: new Error("connect ECONNREFUSED 127.0.0.1:5434"),
          }),
        );
      },
    ],
    [
      "the duplicate's lookup",
      () => {
        vi.mocked(createNode).mockRejectedValue(uniqueViolation("nodes_unique_name"));
        vi.mocked(findSameName).mockRejectedValue(
          new Error("Failed query: select from nodes", {
            cause: new Error("connect ECONNREFUSED 127.0.0.1:5434"),
          }),
        );
      },
    ],
  ])("says the save failed, and logs pg's error, when %s fails (AC4)", async (_, fail) => {
    fail();

    const state = await createNodeAction(prev, form({ type: "universe", title: "Middle-earth" }));

    expect(state).toEqual({ success: false, errors: {}, message: "Couldn't save. Try again." });
    expect(log).toHaveBeenCalledExactlyOnceWith(
      "createNodeAction: connect ECONNREFUSED 127.0.0.1:5434",
    );
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });
});
