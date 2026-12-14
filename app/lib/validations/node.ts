// What a node's form and route accept (Phase 1 §3.2). Every rule has an authored message: the
// schema's own wording is what the form shows beside the field. The server checks all of it, so
// a malformed payload never reaches the database.

import { z } from "zod";

import { BY_HAND_TYPES, hasYear } from "@/lib/graph/node-types";
import { parseYear } from "@/lib/year";

/**
 * The longest title or name a form accepts, counted in code points, not UTF-16 code units, so 🎬
 * counts once (an emoji built from several, such as a flag, counts each). `nodes.title` itself
 * has no limit.
 */
export const MAX_TITLE_LENGTH = 500;

/**
 * `{ type, title, year }` as a form posts them, all strings. The title or name is trimmed with JS
 * `trim()` first, which strips a no-break space (U+00A0) that Postgres's `\s` in
 * `nodes_title_trimmed` lets through, so the check and the saved value agree. A year is parsed by
 * `parseYear`, and only a title may have one. The checks that depend on the type run once the
 * type is valid, since "Title" or "Name" follows it. On success, `year` is the stored number.
 *
 * `type` is the form's field here. 1.3.1's Edit takes it from the stored row instead.
 */
export const nodeInputSchema = z
  .object({
    type: z.enum(BY_HAND_TYPES, { error: "Choose a type" }),
    // Missing, or not text (only a tampered post), is blank, so the check below reports it
    // under the type's label. `.optional()` lets a missing key reach the transform.
    title: z
      .unknown()
      .optional()
      .transform((value) => (typeof value === "string" ? value.trim() : "")),
    // A field that isn't on the form (an entity's Year) posts nothing.
    year: z
      .string({ error: "Year must be a whole number, like 1999 or 300 BCE" })
      .nullish()
      .transform((value) => value ?? ""),
  })
  .transform((input, ctx) => {
    const label = hasYear(input.type) ? "Title" : "Name";
    const fail = (path: "title" | "year", message: string) => {
      ctx.issues.push({ code: "custom", message, input: input[path], path: [path] });
    };

    if (input.title === "") {
      fail("title", `${label} is required`);
    } else if ([...input.title].length > MAX_TITLE_LENGTH) {
      fail("title", `${label} must be ${MAX_TITLE_LENGTH} characters or fewer`);
    }

    let year: number | null = null;
    if (!hasYear(input.type)) {
      if (input.year.trim() !== "") {
        fail("year", "Only films, TV series, games, books, and albums have a year");
      }
    } else {
      const parsed = parseYear(input.year);
      if ("error" in parsed) fail("year", parsed.error);
      else year = parsed.year;
    }

    return { type: input.type, title: input.title, year };
  });

export type NodeInput = z.output<typeof nodeInputSchema>;

// Postgres reads a uuid in several spellings (braces, no hyphens), but ids here only ever come
// from a link or the address bar, in the canonical form `uuidv7()` writes.
const NODE_ID = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

/**
 * A route's `id`, or null when it isn't a UUID, so a malformed id is a not-found page and never
 * reaches Postgres as a `22P02`. Callers supply their own message.
 */
export function parseNodeId(value: unknown): string | null {
  const result = NODE_ID.safeParse(value);
  return result.success ? result.data : null;
}
