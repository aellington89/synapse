// The node types and their groups, against the lists in #5's spec, written out by hand so a
// wrong constant fails here.

import { describe, expect, it } from "vitest";

import {
  ENTITY_TYPES,
  GENRE_TYPES,
  NODE_TYPES,
  TAG_TYPES,
  TITLE_TYPES,
  UNIQUE_NAME_TYPES,
} from "@/lib/graph/node-types";

const sorted = (values: readonly string[]) => [...values].sort();

describe("node types", () => {
  it("are the 18 of the spec, each once", () => {
    expect(sorted(NODE_TYPES)).toEqual(
      sorted([
        "film",
        "tv",
        "game",
        "book",
        "album",
        "track",
        "podcast",
        "person",
        "group",
        "studio",
        "label",
        "theme",
        "trope",
        "tone",
        "universe",
        "genre",
        "subgenre",
        "moment",
      ]),
    );
  });

  // track and podcast are titles from Phase 2, so until then they're in no group.
  it.each([
    ["TITLE_TYPES", TITLE_TYPES, ["film", "tv", "game", "book", "album"]],
    ["ENTITY_TYPES", ENTITY_TYPES, ["person", "group", "studio", "label"]],
    ["TAG_TYPES", TAG_TYPES, ["theme", "trope", "tone"]],
    ["GENRE_TYPES", GENRE_TYPES, ["genre", "subgenre"]],
    [
      "UNIQUE_NAME_TYPES",
      UNIQUE_NAME_TYPES,
      ["theme", "trope", "tone", "universe", "genre", "subgenre"],
    ],
  ])("%s holds its types", (_, group, expected) => {
    expect(sorted(group)).toEqual(sorted(expected));
  });
});
