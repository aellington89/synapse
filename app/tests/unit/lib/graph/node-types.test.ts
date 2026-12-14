// The node types and their groups, against the lists in #5's spec, written out by hand so a
// wrong constant fails here.

import { describe, expect, it } from "vitest";

import {
  BY_HAND_TYPES,
  ENTITY_TYPES,
  GENRE_TYPES,
  hasYear,
  NODE_TYPE_LABELS,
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

describe("BY_HAND_TYPES", () => {
  // The Add form's order: titles, entities, then universe (#6).
  it("are the ten the Add form offers, in its order", () => {
    expect([...BY_HAND_TYPES]).toEqual([
      "film",
      "tv",
      "game",
      "book",
      "album",
      "person",
      "group",
      "studio",
      "label",
      "universe",
    ]);
  });
});

describe("NODE_TYPE_LABELS", () => {
  it("names every type, once", () => {
    expect(sorted(Object.keys(NODE_TYPE_LABELS))).toEqual(sorted(NODE_TYPES));
    const labels = Object.values(NODE_TYPE_LABELS);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it.each([
    ["film", "Film"],
    ["tv", "TV series"],
    ["person", "Person"],
    ["universe", "Universe"],
    ["subgenre", "Sub-genre"],
  ] as const)("calls %s %s", (type, label) => {
    expect(NODE_TYPE_LABELS[type]).toBe(label);
  });
});

describe("hasYear", () => {
  it.each(NODE_TYPES)("is %s a title?", (type) => {
    expect(hasYear(type)).toBe((TITLE_TYPES as readonly string[]).includes(type));
  });
});
