// The rules a provider's values follow before they're shown or stored (#7, What a provider may
// store): the same ones a title added by hand follows (lib/validations/node.ts, lib/year.ts).

import { describe, expect, it } from "vitest";

import { providerTitle, yearFromDate } from "@/lib/metadata/values";

describe("providerTitle", () => {
  it.each([
    { value: "  Inception ", expected: "Inception" },
    { value: "\u00a0Cyberpunk\u00a0", expected: "Cyberpunk" },
    { value: "🎬".repeat(500), expected: "🎬".repeat(500) },
    { value: "Inception\ud800", expected: "Inception\ufffd" },
    { value: "\udc00 Inception", expected: "\ufffd Inception" },
  ])("keeps $value as $expected", ({ value, expected }) => {
    expect(providerTitle(value)).toBe(expected);
  });

  it.each([
    { label: "an empty string", value: "" },
    { label: "whitespace only", value: " \u00a0\t" },
    { label: "a NUL, which Postgres can't store", value: "Inception\u0000" },
    { label: "a number", value: 42 },
    { label: "null", value: null },
    { label: "a missing value", value: undefined },
    { label: "501 code points", value: "🎬".repeat(501) },
  ])("refuses $label", ({ value }) => {
    expect(providerTitle(value)).toBeNull();
  });
});

describe("yearFromDate", () => {
  it.each([
    { value: "1999-10-15", expected: 1999 },
    { value: "2100-12-31", expected: 2100 },
    { value: "0001-01-01", expected: 1 },
    { value: "2101-01-01", expected: null },
    { value: "0000-01-01", expected: null },
    { value: "", expected: null },
    { value: undefined, expected: null },
    { value: null, expected: null },
    { value: "1999", expected: null },
    { value: 1999, expected: null },
  ])("reads $value as $expected", ({ value, expected }) => {
    expect(yearFromDate(value)).toBe(expected);
  });
});
