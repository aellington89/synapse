// What the Add form and the node route accept (#6): the ten types, the trimmed title or name,
// the year rules, and the id.

import { describe, expect, it } from "vitest";

import { BY_HAND_TYPES, ENTITY_TYPES, NODE_TYPES, TITLE_TYPES } from "@/lib/graph/node-types";
import { MAX_TITLE_LENGTH, nodeInputSchema, parseNodeId } from "@/lib/validations/node";

// Each issue's message by field, as the form shows them.
function errorsOf(input: unknown): Record<string, string[]> {
  const result = nodeInputSchema.safeParse(input);
  if (result.success) throw new Error("expected the input to be refused");
  const errors: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    (errors[String(issue.path[0])] ??= []).push(issue.message);
  }
  return errors;
}

function parse(input: unknown) {
  const result = nodeInputSchema.safeParse(input);
  if (!result.success) throw new Error(JSON.stringify(result.error.issues));
  return result.data;
}

describe("nodeInputSchema", () => {
  describe("type", () => {
    it.each(BY_HAND_TYPES)("accepts %s", (type) => {
      expect(nodeInputSchema.safeParse({ type, title: "Blade Runner", year: "" }).success).toBe(
        true,
      );
    });

    it.each(NODE_TYPES.filter((type) => !(BY_HAND_TYPES as readonly string[]).includes(type)))(
      "refuses %s, which has its own way in",
      (type) => {
        expect(errorsOf({ type, title: "Blade Runner", year: "" })).toEqual({
          type: ["Choose a type"],
        });
      },
    );

    it.each([[""], ["Film"], [undefined], [null], [7]])("refuses %j", (type) => {
      expect(errorsOf({ type, title: "Blade Runner", year: "" }).type).toEqual(["Choose a type"]);
    });
  });

  describe("title", () => {
    it("is trimmed", () => {
      expect(parse({ type: "film", title: "  Blade Runner \t", year: "" }).title).toBe(
        "Blade Runner",
      );
    });

    // Postgres's \s doesn't match U+00A0, so nodes_title_trimmed lets it through; trim() strips it.
    it("is trimmed of a no-break space, which Postgres's \\s lets through", () => {
      expect(parse({ type: "film", title: "Cyberpunk ", year: "" }).title).toBe("Cyberpunk");
      expect(parse({ type: "film", title: " Cyberpunk", year: "" }).title).toBe("Cyberpunk");
    });

    it("keeps what's inside", () => {
      expect(parse({ type: "film", title: "Blade  Runner 2049", year: "" }).title).toBe(
        "Blade  Runner 2049",
      );
    });

    it.each(["", "   ", " ", "\t\n"])("refuses %j, blank", (title) => {
      expect(errorsOf({ type: "film", title, year: "" })).toEqual({ title: ["Title is required"] });
    });

    it.each([[undefined], [null], [7]])("refuses %j, not text", (title) => {
      expect(errorsOf({ type: "film", title, year: "" }).title).toEqual(["Title is required"]);
    });

    it("takes 500 characters and refuses 501, counted after the trim", () => {
      const ok = parse({ type: "film", title: "x".repeat(MAX_TITLE_LENGTH), year: "" });
      expect(ok.title).toHaveLength(MAX_TITLE_LENGTH);
      expect(
        parse({ type: "film", title: ` ${"x".repeat(MAX_TITLE_LENGTH)} `, year: "" }).title,
      ).toHaveLength(MAX_TITLE_LENGTH);
      expect(errorsOf({ type: "film", title: "x".repeat(MAX_TITLE_LENGTH + 1), year: "" })).toEqual(
        { title: ["Title must be 500 characters or fewer"] },
      );
    });

    it.each(TITLE_TYPES)("says Title for %s", (type) => {
      expect(errorsOf({ type, title: "", year: "" })).toEqual({ title: ["Title is required"] });
    });

    it.each([...ENTITY_TYPES, "universe"] as const)("says Name for %s", (type) => {
      expect(errorsOf({ type, title: "", year: "" })).toEqual({ title: ["Name is required"] });
      expect(errorsOf({ type, title: "x".repeat(501), year: "" })).toEqual({
        title: ["Name must be 500 characters or fewer"],
      });
    });

    // A tampered post: the form always sends the field as text.
    it.each([[undefined], [null], [7]])("says Name for a person whose name is %j", (title) => {
      expect(errorsOf({ type: "person", title, year: "" })).toEqual({
        title: ["Name is required"],
      });
    });

    it("says Name for a person posted with no title field", () => {
      expect(errorsOf({ type: "person", year: "" })).toEqual({ title: ["Name is required"] });
    });

    // .length would count each emoji twice, refusing 250 of them.
    it("counts characters, not UTF-16 code units", () => {
      const clapper = "\u{1F3AC}";
      expect(parse({ type: "film", title: clapper.repeat(MAX_TITLE_LENGTH), year: "" }).title).toBe(
        clapper.repeat(MAX_TITLE_LENGTH),
      );
      expect(
        errorsOf({ type: "film", title: clapper.repeat(MAX_TITLE_LENGTH + 1), year: "" }),
      ).toEqual({ title: ["Title must be 500 characters or fewer"] });
    });
  });

  describe("year", () => {
    it.each([
      ["1999", 1999],
      ["300 BCE", -300],
      ["300 bc", -300],
      ["1999 CE", 1999],
      ["", null],
      ["  ", null],
    ])("reads %j as %j for a title", (year, expected) => {
      expect(parse({ type: "book", title: "The Iliad", year }).year).toBe(expected);
    });

    it.each([undefined, null])("treats %j as no year", (year) => {
      expect(parse({ type: "book", title: "The Iliad", year }).year).toBeNull();
    });

    // year.test.ts owns parseYear's messages; this checks one reaches the Year field.
    it("refuses a year parseYear refuses, with its message", () => {
      expect(errorsOf({ type: "book", title: "The Iliad", year: "0" })).toEqual({
        year: ["There's no year 0"],
      });
    });

    it("refuses a year that isn't text", () => {
      expect(errorsOf({ type: "book", title: "The Iliad", year: 1999 }).year).toEqual([
        "Year must be a whole number, like 1999 or 300 BCE",
      ]);
    });

    it.each([...ENTITY_TYPES, "universe"] as const)("refuses a year on %s", (type) => {
      expect(errorsOf({ type, title: "Ridley Scott", year: "1937" })).toEqual({
        year: ["Only films, TV series, games, books, and albums have a year"],
      });
    });

    it.each([...ENTITY_TYPES, "universe"] as const)(
      "gives %s no year when there's none",
      (type) => {
        expect(parse({ type, title: "Ridley Scott", year: "" }).year).toBeNull();
        expect(parse({ type, title: "Ridley Scott" }).year).toBeNull();
      },
    );
  });

  it("reports the title and the year together", () => {
    expect(errorsOf({ type: "film", title: " ", year: "abc" })).toEqual({
      title: ["Title is required"],
      year: ["Year must be a whole number, like 1999 or 300 BCE"],
    });
  });

  it("returns exactly the type, title, and year", () => {
    expect(parse({ type: "film", title: " Alien ", year: "1979", extra: "x" })).toEqual({
      type: "film",
      title: "Alien",
      year: 1979,
    });
  });
});

describe("parseNodeId", () => {
  it("returns a UUID", () => {
    const id = "0193c5a8-7b2e-7c3d-9a41-5f6e8d2b1c04";
    expect(parseNodeId(id)).toBe(id);
    expect(parseNodeId(id.toUpperCase())).toBe(id.toUpperCase());
  });

  it.each([
    "not-a-uuid",
    "",
    " ",
    "0193c5a8-7b2e-7c3d-9a41-5f6e8d2b1c0",
    "0193c5a8-7b2e-7c3d-9a41-5f6e8d2b1c044",
    "0193c5a87b2e7c3d9a415f6e8d2b1c04",
    "{0193c5a8-7b2e-7c3d-9a41-5f6e8d2b1c04}",
    " 0193c5a8-7b2e-7c3d-9a41-5f6e8d2b1c04",
    "0193c5a8-7b2e-7c3d-9a41-5f6e8d2b1c0g",
    "1",
  ])("refuses %j", (value) => {
    expect(parseNodeId(value)).toBeNull();
  });

  it.each([undefined, null, 7, {}, ["0193c5a8-7b2e-7c3d-9a41-5f6e8d2b1c04"]])(
    "refuses %j, not text",
    (value) => {
      expect(parseNodeId(value)).toBeNull();
    },
  );
});
