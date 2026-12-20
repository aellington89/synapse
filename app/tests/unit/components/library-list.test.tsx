// The Library's list, from rows as the page reads them: the titles, the second section for
// people, groups, studios, labels, and universes, and the empty state (AC6). Years show through
// formatYear (AC5). The query's order is tests/integration/node-data.test.ts's.

import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LibraryList } from "@/components/library-list";
import type { NodeSummary } from "@/lib/nodes/nodes";

const OTHERS = "People, groups, studios, labels, and universes";

const id = (n: number) => `0193b5c4-7a2e-7000-8000-00000000000${n}`;

const STALKER: NodeSummary = { id: id(1), type: "film", title: "Stalker", year: 1979 };
const ILIAD: NodeSummary = { id: id(2), type: "book", title: "The Iliad", year: -800 };
const TARKOVSKY: NodeSummary = { id: id(3), type: "person", title: "Andrei Tarkovsky", year: null };
const ARDA: NodeSummary = { id: id(4), type: "universe", title: "Arda", year: null };

/** Each row of a section, as its text. */
function rows(section: HTMLElement) {
  return within(section)
    .getAllByRole("listitem")
    .map((row) => row.textContent);
}

describe("LibraryList", () => {
  it("with no titles, says the library is empty and offers Add your first title (AC6)", () => {
    render(<LibraryList nodes={[]} />);

    const titles = screen.getByRole("region", { name: "Titles" });
    expect(titles).toHaveTextContent("Your library is empty. Titles you add are listed here.");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Add your first title" })).toHaveAttribute(
      "href",
      "/add",
    );
    expect(screen.queryByRole("region", { name: OTHERS })).not.toBeInTheDocument();
  });

  it("lists each title's type, title, and year, linking to its page (AC5, AC6)", () => {
    render(<LibraryList nodes={[STALKER, ILIAD]} />);

    const titles = screen.getByRole("region", { name: "Titles" });
    expect(rows(titles)).toEqual(["FilmStalker1979", "BookThe Iliad800 BCE"]);
    expect(titles).not.toHaveTextContent("-800");
    expect(within(titles).getByRole("link", { name: "Stalker" })).toHaveAttribute(
      "href",
      `/nodes/${STALKER.id}`,
    );
    expect(within(titles).getByRole("link", { name: "The Iliad" })).toHaveAttribute(
      "href",
      `/nodes/${ILIAD.id}`,
    );
    expect(screen.queryByText(/Your library is empty/)).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: OTHERS })).not.toBeInTheDocument();
  });

  it("lists people, groups, studios, labels, and universes in a second section (AC6)", () => {
    render(<LibraryList nodes={[ARDA, TARKOVSKY, STALKER]} />);

    expect(rows(screen.getByRole("region", { name: "Titles" }))).toEqual(["FilmStalker1979"]);
    const others = screen.getByRole("region", { name: OTHERS });
    expect(rows(others)).toEqual(["UniverseArda", "PersonAndrei Tarkovsky"]);
    expect(within(others).getByRole("link", { name: "Arda" })).toHaveAttribute(
      "href",
      `/nodes/${ARDA.id}`,
    );
  });

  it("still offers the first title when only a person has been added (AC6)", () => {
    render(<LibraryList nodes={[TARKOVSKY]} />);

    expect(screen.getByRole("link", { name: "Add your first title" })).toBeInTheDocument();
    expect(rows(screen.getByRole("region", { name: OTHERS }))).toEqual(["PersonAndrei Tarkovsky"]);
  });
});
