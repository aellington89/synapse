// The edge types against the edge table in #5's spec. The table is written out by hand, not read
// from EDGE_TYPES, so a wrong entry there fails here.

import { describe, expect, it } from "vitest";

import { CREDIT_ROLES, EDGE_TYPES, type EdgeType, type EdgeWriter } from "@/lib/graph/edge-types";
import { type NodeType } from "@/lib/graph/node-types";

const TITLE = ["film", "tv", "game", "book", "album"] as const;
const ENTITY = ["person", "group", "studio", "label"] as const;
const TITLE_OR_ENTITY = [...TITLE, ...ENTITY];

// Each type's allowed node types at either end, and the writer it's reserved for.
const TABLE: Record<
  string,
  { source: readonly NodeType[]; target: readonly NodeType[]; writer?: EdgeWriter }
> = {
  tagged: { source: TITLE, target: ["theme", "trope", "tone"] },
  credit: { source: ENTITY, target: TITLE },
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

const sorted = (values: readonly string[]) => [...values].sort();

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
