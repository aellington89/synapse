import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import AboutPage from "@/app/(app)/about/page";

// About (AC9): TMDB's credit as its terms require (https://www.themoviedb.org/api-terms-of-use
// §3): its approved logo, served from Synapse, the notice word for word, and a link to TMDB. That
// the logo is smaller than Synapse's name is checked by eye, in both themes.
describe("the About page", () => {
  it("credits TMDB with its logo, its notice, and a link to it (AC9)", () => {
    render(<AboutPage />);

    expect(screen.getByRole("heading", { level: 1, name: "About" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "TMDB" })).toHaveAttribute(
      "src",
      "/attribution/tmdb.svg",
    );
    expect(
      screen.getByText(
        "This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /themoviedb\.org/ })).toHaveAttribute(
      "href",
      "https://www.themoviedb.org",
    );
  });
});
