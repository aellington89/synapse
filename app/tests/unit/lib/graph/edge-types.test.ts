// The edge types and validateEdge against the edge table in #5's spec (AC5, AC6). The table is
// written out by hand, not read from EDGE_TYPES, so a wrong entry there fails here.

import { describe, expect, it } from "vitest";

import {
  CREDIT_ROLES,
  EDGE_TYPES,
  validateEdge,
  type EdgeInput,
  type EdgeType,
  type EdgeWriter,
} from "@/lib/graph/edge-types";
import { NODE_TYPES, type NodeType } from "@/lib/graph/node-types";

const TITLE = ["film", "tv", "game", "book", "album"] as const;
const ENTITY = ["person", "group", "studio", "label"] as const;
const TITLE_OR_ENTITY = [...TITLE, ...ENTITY];

// Each type's allowed node types at either end, the writer it's reserved for, and metadata that
// passes.
const TABLE: Record<
  string,
  {
    source: readonly NodeType[];
    target: readonly NodeType[];
    writer?: EdgeWriter;
    metadata?: object;
  }
> = {
  tagged: { source: TITLE, target: ["theme", "trope", "tone"] },
  credit: { source: ENTITY, target: TITLE, metadata: { roles: ["director"] } },
  adaptation_of: { source: TITLE, target: TITLE },
  sequel_of: { source: TITLE, target: TITLE },
  remake_of: { source: TITLE, target: TITLE },
  spiritual_successor_of: { source: TITLE, target: TITLE },
  influenced_by: { source: TITLE_OR_ENTITY, target: TITLE_OR_ENTITY },
  in_universe: { source: TITLE, target: ["universe"] },
  member_of: { source: ["person"], target: ["group"] },
  moment_of: { source: ["moment"], target: TITLE, writer: "moment" },
  related: { source: TITLE_OR_ENTITY, target: TITLE_OR_ENTITY },
  in_genre: { source: TITLE, target: ["genre", "subgenre"], writer: "genre" },
  subgenre_of: { source: ["subgenre"], target: ["genre"], writer: "genre" },
};
const ROWS = Object.entries(TABLE);
const PLAIN_ROWS = ROWS.filter(([type]) => type !== "credit" && type !== "in_genre");

const sorted = (values: readonly string[]) => [...values].sort();

// pg's canonical form: lowercase, so LOW sorts before HIGH as text and as a uuid.
const LOW = "01938a4e-7b2c-7d3e-9f40-a1b2c3d4e5f6";
const HIGH = "01938a4e-7b2c-7d3e-9f40-a1b2c3d4e5f7";

function input(
  type: string,
  source: NodeType,
  target: NodeType,
  metadata?: unknown,
  [sourceId, targetId] = [LOW, HIGH],
): EdgeInput {
  return {
    type,
    source: { id: sourceId, type: source },
    target: { id: targetId, type: target },
    ...(metadata === undefined ? {} : { metadata }),
  };
}

const outcome = (result: ReturnType<typeof validateEdge>) => (result.ok ? "ok" : result.reason);

describe("EDGE_TYPES", () => {
  it("has exactly the table's 13 types", () => {
    expect(sorted(Object.keys(EDGE_TYPES))).toEqual(sorted(Object.keys(TABLE)));
  });

  // Only related is undirected, and only credit and in_genre carry metadata.
  it.each(ROWS)("gives %s the table's node types, writer, and metadata", (type, row) => {
    const { source, target, ...rest } = EDGE_TYPES[type as EdgeType];

    expect({ source: sorted(source), target: sorted(target), ...rest }).toEqual({
      source: sorted(row.source),
      target: sorted(row.target),
      symmetric: type === "related",
      reservedFor: row.writer,
      metadata: type === "credit" ? "credit" : type === "in_genre" ? "genre" : "none",
    });
  });

  // validateEdge checks the ends, then swaps them, which is only safe when they match.
  it.each(Object.entries(EDGE_TYPES).filter(([, edge]) => edge.symmetric))(
    "allows the same node types at both ends of symmetric %s",
    (_, edge) => expect(sorted(edge.source)).toEqual(sorted(edge.target)),
  );
});

describe("CREDIT_ROLES", () => {
  it("are the 15 roles of the spec", () => {
    expect(sorted(CREDIT_ROLES)).toEqual(
      sorted([
        "director",
        "writer",
        "author",
        "creator",
        "developer",
        "publisher",
        "composer",
        "performer",
        "producer",
        "actor",
        "designer",
        "cinematographer",
        "illustrator",
        "narrator",
        "translator",
      ]),
    );
  });
});

describe("validateEdge: the edge table (AC5)", () => {
  it.each(ROWS)("accepts %s between its node types", (type, row) => {
    const result = validateEdge(input(type, row.source[0], row.target[0], row.metadata), {
      writer: row.writer,
    });

    expect(result).toEqual({
      ok: true,
      edge: { type, sourceId: LOW, targetId: HIGH, metadata: row.metadata ?? {} },
    });
  });

  it.each(ROWS)("accepts %s between exactly the node types the table names", (type, row) => {
    const wrong: string[] = [];
    for (const source of NODE_TYPES) {
      for (const target of NODE_TYPES) {
        const expected = !row.source.includes(source)
          ? "source_type"
          : !row.target.includes(target)
            ? "target_type"
            : "ok";
        const actual = outcome(
          validateEdge(input(type, source, target, row.metadata), { writer: row.writer }),
        );
        if (actual !== expected) wrong.push(`${source} → ${target}: ${actual}, not ${expected}`);
      }
    }

    expect(wrong).toEqual([]);
  });

  it.each(ROWS)("refuses track and podcast at either end of %s", (type, row) => {
    for (const phase2 of ["track", "podcast"] as const) {
      const options = { writer: row.writer };
      expect(outcome(validateEdge(input(type, phase2, row.target[0], row.metadata), options))).toBe(
        "source_type",
      );
      expect(outcome(validateEdge(input(type, row.source[0], phase2, row.metadata), options))).toBe(
        "target_type",
      );
    }
  });
});

describe("validateEdge: related (AC6)", () => {
  const LOWER_A = "01938a4e-7b2c-7d3e-9f40-a1b2c3d4e5fa";
  const UPPER_B = "01938A4E-7B2C-7D3E-9F40-A1B2C3D4E5FB";

  it.each([
    ["the lower id first", LOW, HIGH, LOW, HIGH],
    ["the higher id first", HIGH, LOW, LOW, HIGH],
    // As text, "A" sorts before "a", but as a uuid 0xa comes before 0xb.
    ["ids in different case", UPPER_B, LOWER_A, LOWER_A, UPPER_B],
  ])("puts the lower id at the source, given %s", (_, given1, given2, sourceId, targetId) => {
    expect(validateEdge(input("related", "film", "person", undefined, [given1, given2]))).toEqual({
      ok: true,
      edge: { type: "related", sourceId, targetId, metadata: {} },
    });
  });

  it("leaves every other type in the direction it's given", () => {
    expect(validateEdge(input("influenced_by", "film", "person", undefined, [HIGH, LOW]))).toEqual({
      ok: true,
      edge: { type: "influenced_by", sourceId: HIGH, targetId: LOW, metadata: {} },
    });
  });
});

describe("validateEdge: reserved types (AC6)", () => {
  it.each<[string, NodeType, NodeType, EdgeWriter | undefined, string]>([
    ["moment_of", "moment", "film", undefined, "reserved"],
    ["moment_of", "moment", "film", "genre", "reserved"],
    ["moment_of", "moment", "film", "moment", "ok"],
    ["in_genre", "film", "genre", undefined, "reserved"],
    ["in_genre", "film", "genre", "moment", "reserved"],
    ["in_genre", "film", "genre", "genre", "ok"],
    ["subgenre_of", "subgenre", "genre", undefined, "reserved"],
    ["subgenre_of", "subgenre", "genre", "moment", "reserved"],
    ["subgenre_of", "subgenre", "genre", "genre", "ok"],
    ["tagged", "film", "theme", "moment", "ok"],
    ["tagged", "film", "theme", "genre", "ok"],
  ])("%s from %s to %s, by writer %s: %s", (type, source, target, writer, expected) => {
    expect(outcome(validateEdge(input(type, source, target), { writer }))).toBe(expected);
  });
});

describe("validateEdge: self-loops, unknown types, and the order of checks (AC6)", () => {
  it.each([
    ["the same id", LOW],
    ["the same id in another case", LOW.toUpperCase()],
  ])("refuses a self-loop: %s", (_, targetId) => {
    expect(
      outcome(validateEdge(input("sequel_of", "film", "film", undefined, [LOW, targetId]))),
    ).toBe("self_loop");
  });

  it.each(["tag", "Tagged", "", "constructor", "toString", "__proto__", "hasOwnProperty"])(
    "refuses the unknown type %j",
    (type) => {
      expect(outcome(validateEdge(input(type, "film", "theme")))).toBe("unknown_type");
    },
  );

  // Object.hasOwn would read ["tagged"] as the key "tagged".
  it("refuses a type that isn't a string", () => {
    const edge = { ...input("tagged", "film", "theme"), type: ["tagged"] as unknown as string };

    expect(outcome(validateEdge(edge))).toBe("unknown_type");
  });

  it.each([
    [
      "an unknown type before a self-loop",
      input("tag", "film", "film", {}, [LOW, LOW]),
      "unknown_type",
    ],
    [
      "a reserved type before a self-loop",
      input("moment_of", "moment", "film", {}, [LOW, LOW]),
      "reserved",
    ],
    [
      "a self-loop before node types",
      input("member_of", "film", "film", {}, [LOW, LOW]),
      "self_loop",
    ],
    ["the source's type before the target's", input("member_of", "film", "film"), "source_type"],
    ["node types before metadata", input("tagged", "person", "theme", { x: 1 }), "source_type"],
    ["the target's type before metadata", input("tagged", "film", "film", { x: 1 }), "target_type"],
  ])("checks %s", (_, edge, expected) => {
    expect(outcome(validateEdge(edge))).toBe(expected);
  });
});

describe("validateEdge: credit roles (AC6)", () => {
  it.each([
    ["one role", ["director"]],
    ["several roles", ["writer", "director"]],
    ["all 15 roles", [...CREDIT_ROLES]],
  ])("accepts %s", (_, roles) => {
    const result = validateEdge(input("credit", "person", "film", { roles }));

    expect(result.ok && result.edge.metadata).toEqual({ roles });
  });

  it.each([
    ["no metadata", undefined],
    ["no roles", {}],
    ["an empty list", { roles: [] }],
    ["a repeated role", { roles: ["director", "director"] }],
    ["an unknown role", { roles: ["auteur"] }],
    ["a role in another case", { roles: ["Director"] }],
    ["roles that aren't a list", { roles: "director" }],
    ["a role that isn't a string", { roles: [1] }],
    // A role and a hole: every() would skip the hole and accept it.
    ["a list with a hole", { roles: Object.assign(new Array(2), { 0: "director" }) }],
    ["a key beside roles", { roles: ["director"], primary: true }],
    ["null", null],
    ["an array", [["director"]]],
  ])("refuses %s", (_, metadata) => {
    expect(outcome(validateEdge(input("credit", "person", "film", metadata)))).toBe("metadata");
  });
});

describe("validateEdge: in_genre's metadata (AC6)", () => {
  const genre = { writer: "genre" } as const;

  it.each([
    ["no metadata", undefined, {}],
    ["{}", {}, {}],
    ["{ primary: true }", { primary: true }, { primary: true }],
  ])("accepts %s", (_, metadata, expected) => {
    const result = validateEdge(input("in_genre", "film", "genre", metadata), genre);

    expect(result.ok && result.edge.metadata).toEqual(expected);
  });

  it.each([
    ["{ primary: false }", { primary: false }],
    ['{ primary: "true" }', { primary: "true" }],
    ["{ primary: 1 }", { primary: 1 }],
    ["a key beside primary", { primary: true, weight: 1 }],
    ["another key", { main: true }],
    ["null", null],
    ["an array", []],
  ])("refuses %s", (_, metadata) => {
    expect(outcome(validateEdge(input("in_genre", "film", "genre", metadata), genre))).toBe(
      "metadata",
    );
  });
});

describe("validateEdge: every other type's metadata (AC6)", () => {
  it.each(PLAIN_ROWS)("accepts %s with no metadata or {}, as {}", (type, row) => {
    for (const metadata of [undefined, {}]) {
      const edge = input(type, row.source[0], row.target[0], metadata);
      const result = validateEdge(edge, { writer: row.writer });

      expect(result.ok && result.edge.metadata).toEqual({});
    }
  });

  it.each(PLAIN_ROWS)("refuses %s with non-empty metadata", (type, row) => {
    const edge = input(type, row.source[0], row.target[0], { note: "x" });

    expect(outcome(validateEdge(edge, { writer: row.writer }))).toBe("metadata");
  });

  it.each([
    ["null", null],
    ["an array", []],
    ["a string", ""],
    ["a number", 0],
    ["a date", new Date(0)],
  ])("refuses %s as metadata", (_, metadata) => {
    expect(outcome(validateEdge(input("tagged", "film", "theme", metadata)))).toBe("metadata");
  });

  it("returns metadata of its own, not the caller's", () => {
    const metadata = { roles: ["director"] };
    const result = validateEdge(input("credit", "person", "film", metadata));
    metadata.roles.push("writer");

    expect(result.ok && result.edge.metadata).toEqual({ roles: ["director"] });
  });
});
