import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import ErrorPage from "@/app/(app)/error";

// The (app) error boundary (AC9). Its page logged the cause on the server; in production the
// boundary gets only a digest, so it shows none of it.
function renderBoundary() {
  const retry = vi.fn();
  const error = Object.assign(new Error("An error occurred in the Server Components render."), {
    digest: "1234",
  });
  render(<ErrorPage error={error} retry={retry} />);
  return retry;
}

describe("the (app) error boundary", () => {
  it("says the page couldn't load, without the error's message", () => {
    renderBoundary();

    expect(screen.getByRole("heading", { name: "Couldn't load this page." })).toBeInTheDocument();
    expect(screen.queryByText(/Server Components/)).not.toBeInTheDocument();
  });

  it("retries once on Try again", async () => {
    const user = userEvent.setup();
    const retry = renderBoundary();

    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(retry).toHaveBeenCalledOnce();
  });
});
