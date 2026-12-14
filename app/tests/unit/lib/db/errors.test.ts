// What the data layer reads from a failed query: pg's own message for the log (`reason`), whether
// it was a unique violation on a given constraint (`isUniqueViolation`, AC2), and a page's log
// line for a failed read (`loggedRead`, AC9). Drizzle wraps pg's error as "Failed query: …" with
// it in `cause`, so each case covers both shapes.

import { notFound } from "next/navigation";
import { DatabaseError } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";

import { isUniqueViolation, loggedRead, reason } from "@/lib/db/errors";

/** pg's error for a failed statement, with its SQLSTATE and constraint. */
function pgError(code: string, constraint?: string) {
  const error = new DatabaseError("duplicate key value violates unique constraint", 0, "error");
  error.code = code;
  error.constraint = constraint;
  return error;
}

/** The error Drizzle rejects with, holding `cause`. */
const wrapped = (cause: unknown) => new Error("Failed query: insert into nodes", { cause });

describe("reason", () => {
  it.each<[string, unknown, string]>([
    ["an error's own message", new Error("connect ECONNREFUSED"), "connect ECONNREFUSED"],
    ["pg's message, not Drizzle's", wrapped(new Error("password failed")), "password failed"],
    [
      "each address's error, when every address refuses",
      wrapped(
        new AggregateError(
          [new Error("connect ECONNREFUSED ::1:5434"), new Error("connect ECONNREFUSED 127.0.0.1")],
          "",
        ),
      ),
      "connect ECONNREFUSED ::1:5434; connect ECONNREFUSED 127.0.0.1",
    ],
    ["a thrown value that isn't an error", "timeout", "timeout"],
  ])("gives %s", (_, error, expected) => {
    expect(reason(error)).toBe(expected);
  });
});

describe("isUniqueViolation", () => {
  it.each<[string, unknown]>([
    ["Drizzle's error for one", wrapped(pgError("23505", "nodes_unique_name"))],
    ["pg's error for one, unwrapped", pgError("23505", "nodes_unique_name")],
  ])("recognizes %s on the constraint (AC2)", (_, error) => {
    expect(isUniqueViolation(error, "nodes_unique_name")).toBe(true);
  });

  it.each<[string, unknown]>([
    ["a unique violation on another constraint", wrapped(pgError("23505", "external_ids_pkey"))],
    ["a check violation on the same name", wrapped(pgError("23514", "nodes_unique_name"))],
    ["a unique violation that names no constraint", wrapped(pgError("23505"))],
    ["Drizzle's error around a plain error", wrapped(new Error("connect ECONNREFUSED"))],
    ["a plain error", new Error("nodes_unique_name")],
    ["an object shaped like pg's error", { code: "23505", constraint: "nodes_unique_name" }],
    ["a string", "23505"],
    ["undefined", undefined],
  ])("refuses %s", (_, error) => {
    expect(isUniqueViolation(error, "nodes_unique_name")).toBe(false);
  });
});

describe("loggedRead", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("gives what the read gives, and logs nothing", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(loggedRead("Node page", async () => "row")).resolves.toBe("row");
    expect(log).not.toHaveBeenCalled();
  });

  it("logs the page and pg's own message, then rethrows the same error (AC9)", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = wrapped(new Error("connect ECONNREFUSED 127.0.0.1:5434"));

    await expect(
      loggedRead("Node page", async () => {
        throw error;
      }),
    ).rejects.toBe(error);
    expect(log).toHaveBeenCalledExactlyOnceWith("Node page: connect ECONNREFUSED 127.0.0.1:5434");
  });

  it("passes Next's own throws through without logging them", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(loggedRead("Node page", async () => notFound())).rejects.toHaveProperty(
      "digest",
      expect.stringMatching(/^NEXT_HTTP_ERROR_FALLBACK;404/),
    );
    expect(log).not.toHaveBeenCalled();
  });
});
