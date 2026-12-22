// What a form says when its action can't answer for itself: the form's own verb and log label,
// and Next's redirect let through. The forms' own tests show the message on the page, and
// e2e/add.spec.ts gets the real rejection from a server that doesn't know the action.

import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";
import { redirect } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answeringFailures } from "@/lib/actions/answering-failures";
import type { ActionState, FormAction } from "@/lib/actions/state";

const prev: ActionState = { success: false, errors: {}, message: "" };
const WORDING = { label: "TitleSearch", verb: "add" };

let log: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("answeringFailures", () => {
  it("passes on the form's post and the action's answer", async () => {
    const answer: ActionState = { success: false, errors: { title: ["Required"] }, message: "" };
    const action = vi.fn<FormAction>(async () => answer);
    const formData = new FormData();

    expect(await answeringFailures(action, WORDING)(prev, formData)).toBe(answer);

    expect(action).toHaveBeenCalledExactlyOnceWith(prev, formData);
    expect(log).not.toHaveBeenCalled();
  });

  it.each<[string, Error, string]>([
    ["the server is unreachable", new TypeError("Failed to fetch"), "Couldn't add. Try again."],
    [
      "the server no longer knows the action",
      new UnrecognizedActionError('Server Action "0" was not found on the server.'),
      "Synapse has been updated since this page opened. Reload the page, then add again.",
    ],
  ])("answers in the form's words, and logs why, when %s", async (_, error, message) => {
    const guarded = answeringFailures(() => Promise.reject(error), WORDING);

    expect(await guarded(prev, new FormData())).toEqual({ success: false, errors: {}, message });

    expect(log).toHaveBeenCalledExactlyOnceWith("TitleSearch: the action didn't answer", error);
  });

  it("lets the redirect that ends a save through, unlogged", async () => {
    const guarded = answeringFailures(async () => redirect("/nodes/1"), WORDING);

    await expect(guarded(prev, new FormData())).rejects.toHaveProperty(
      "digest",
      expect.stringContaining("NEXT_REDIRECT"),
    );

    expect(log).not.toHaveBeenCalled();
  });
});
