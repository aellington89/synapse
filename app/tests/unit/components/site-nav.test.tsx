// The header's navigation: Library and Add (#6, AC7), and About (#7, AC9), with the current page
// marked. That each link opens a page that answers is e2e/library.spec.ts's.

import { render, screen, within } from "@testing-library/react";
import { usePathname } from "next/navigation";
import { describe, expect, it, vi } from "vitest";

import { SiteNav } from "@/components/site-nav";

vi.mock("next/navigation", () => ({ usePathname: vi.fn() }));

function renderAt(pathname: string) {
  vi.mocked(usePathname).mockReturnValue(pathname);
  render(<SiteNav />);
  return within(screen.getByRole("navigation", { name: "Main" })).getAllByRole("link");
}

describe("SiteNav", () => {
  it("links to Library, Add, and About, in that order (AC7, #7's AC9)", () => {
    const links = renderAt("/library");

    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Library", "/library"],
      ["Add", "/add"],
      ["About", "/about"],
    ]);
  });

  it.each([
    ["only Library", "/library", "Library"],
    ["only Add", "/add", "Add"],
    ["only About", "/about", "About"],
    ["no link", "/nodes/0193b5c4-7a2e-7000-8000-000000000001", null],
  ])("marks %s as the current page at %s (AC7)", (_marks, pathname, current) => {
    const links = renderAt(pathname);

    for (const link of links) {
      if (link.textContent === current) expect(link).toHaveAttribute("aria-current", "page");
      else expect(link).not.toHaveAttribute("aria-current");
    }
  });
});
