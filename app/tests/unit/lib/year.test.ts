// parseYear and formatYear: a year is typed and shown as `300 BCE`, stored as -300, and never
// shown as a negative number (#6).

import { describe, expect, it } from "vitest";

import { formatYear, MAX_YEAR, MIN_YEAR, parseYear } from "@/lib/year";

const MINUS_MESSAGE = "Write a BCE year as 300 BCE";
const WHOLE_NUMBER_MESSAGE = "Year must be a whole number, like 1999 or 300 BCE";
const RANGE_MESSAGE = "Year must be between 3000 BCE and 2100";

describe("parseYear", () => {
  it.each([
    ["", null],
    ["   ", null],
    ["1999", 1999],
    ["1", 1],
    ["2100", 2100],
    ["  1999  ", 1999],
    ["1999 CE", 1999],
    ["1999CE", 1999],
    ["300 AD", 300],
    ["300 ad", 300],
    ["300 BCE", -300],
    ["300BCE", -300],
    ["300 bce", -300],
    ["300 BC", -300],
    ["300 bc", -300],
    ["300bc", -300],
    ["1 BCE", -1],
    ["3000 BCE", -3000],
    ["0300", 300],
    ["300  BCE", -300],
  ])("reads %j as %j", (text, year) => {
    expect(parseYear(text)).toEqual({ year });
  });

  it.each(["-300", "−300", "-300 BCE", "- 300", "-1999", "-0"])(
    "refuses %j, a leading minus",
    (text) => {
      expect(parseYear(text)).toEqual({ error: MINUS_MESSAGE });
    },
  );

  it.each(["0", "0 BCE", "0 CE", "000"])("refuses %j, there being no year 0", (text) => {
    expect(parseYear(text)).toEqual({ error: "There's no year 0" });
  });

  it.each(["3001 BCE", "3001 BC", "2101", "2101 CE", "10000", "99999999999999999999"])(
    "refuses %j, outside 3000 BCE to 2100",
    (text) => {
      expect(parseYear(text)).toEqual({ error: RANGE_MESSAGE });
    },
  );

  it.each(["10.4", "1999.0", "abc", "AD 300", "BCE", "300 BCE BCE", "300 AD BCE", "+300", "٣٠٠"])(
    "refuses %j, not a whole number",
    (text) => {
      expect(parseYear(text)).toEqual({ error: WHOLE_NUMBER_MESSAGE });
    },
  );
});

describe("formatYear", () => {
  it.each([
    [1999, "1999"],
    [1, "1"],
    [2100, "2100"],
    [-300, "300 BCE"],
    [-1, "1 BCE"],
    [-3000, "3000 BCE"],
  ])("shows %i as %j", (year, text) => {
    expect(formatYear(year)).toBe(text);
  });

  it("never shows a minus sign", () => {
    for (let year = MIN_YEAR; year <= MAX_YEAR; year++) {
      expect(formatYear(year)).not.toMatch(/[-−]/);
    }
  });

  // Years sort by the stored number, so formatYear and parseYear have to agree on every year.
  it("round-trips through parseYear for every year in range", () => {
    for (let year = MIN_YEAR; year <= MAX_YEAR; year++) {
      if (year === 0) continue;
      expect(parseYear(formatYear(year))).toEqual({ year });
    }
  });

  it.each([-3000, -1, 1, 2100])("round-trips %i", (year) => {
    expect(parseYear(formatYear(year))).toEqual({ year });
  });
});
