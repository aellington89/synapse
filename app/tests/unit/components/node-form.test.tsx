// The Add form, against a fake action: what it asks for by type (AC1), what it posts (AC1), that
// it saves once while a save is in progress (AC3), and how it shows a failed save without losing
// the input (AC2, AC4). The real action is tests/unit/lib/actions/nodes.test.ts's, and the real
// round trip is e2e/add.spec.ts's.

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";
import { describe, expect, it, vi } from "vitest";

import { NodeForm } from "@/components/node-form";
import type { ActionState } from "@/lib/actions/state";

const ID = "0193b5c4-7a2e-7000-8000-000000000001";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/** A failed action's answer: nothing to say unless the case says it. */
function failed(state: Partial<ActionState> = {}): ActionState {
  return { success: false, errors: {}, message: "", ...state };
}

/**
 * A fake action that answers `state` at once, as a new object each time, as the real action's
 * answers are, since they cross the wire.
 */
function answering(state: ActionState = failed()) {
  return vi.fn<Action>(async () => ({ ...state }));
}

function renderForm(action = answering()) {
  const user = userEvent.setup();
  const { container } = render(<NodeForm action={action} />);
  return { user, action, container };
}

async function chooseType(user: UserEvent, label: string) {
  await user.click(screen.getByLabelText("Type"));
  await user.click(await screen.findByRole("option", { name: label }));
}

/** What the form posted on its `call`th submit. */
function posted(action: ReturnType<typeof answering>, call = 0) {
  return Object.fromEntries(action.mock.calls[call][1].entries());
}

function optionNames(container: HTMLElement) {
  return within(container)
    .getAllByRole("option")
    .map((option) => option.textContent);
}

describe("NodeForm", () => {
  it("starts on Film, asking for a Title and a Year, and offers the ten types grouped (AC1)", async () => {
    const { user } = renderForm();

    expect(screen.getByLabelText("Type")).toHaveTextContent("Film");
    expect(screen.getByLabelText("Title")).toHaveValue("");
    expect(screen.getByLabelText("Year")).toHaveAccessibleDescription(
      "For example, 1999 or 300 BCE",
    );

    await user.click(screen.getByLabelText("Type"));
    const titles = await screen.findByRole("group", { name: "Titles" });
    expect(optionNames(titles)).toEqual(["Film", "TV series", "Game", "Book", "Album"]);
    const creators = screen.getByRole("group", { name: "Creators" });
    expect(optionNames(creators)).toEqual(["Person", "Group", "Studio", "Label"]);
    expect(optionNames(document.body)).toEqual([
      "Film",
      "TV series",
      "Game",
      "Book",
      "Album",
      "Person",
      "Group",
      "Studio",
      "Label",
      "Universe",
    ]);
  });

  it("starts on the type and title it's given, with focus on Title, and posts them (#7, AC6)", async () => {
    const user = userEvent.setup();
    const action = answering();
    render(<NodeForm action={action} initialType="tv" initialTitle="Dark" />);

    expect(screen.getByLabelText("Type")).toHaveTextContent("TV series");
    expect(screen.getByLabelText("Title")).toHaveValue("Dark");
    expect(screen.getByLabelText("Title")).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(action).toHaveBeenCalledOnce());
    expect(posted(action)).toEqual({ type: "tv", title: "Dark", year: "" });
  });

  it("ignores Enter still held from opening it, which would save at once (#7, AC6)", () => {
    render(<NodeForm action={answering()} initialTitle="Dark" />);
    // fireEvent gives false when the key's default, submitting the form, was prevented.
    const enter = (repeat: boolean) =>
      fireEvent.keyDown(screen.getByLabelText("Title"), { key: "Enter", repeat });

    expect(enter(true)).toBe(false);
    expect(enter(false)).toBe(true);
  });

  it("asks a person for a Name and no Year, and clears Year on the way (AC1)", async () => {
    const { user } = renderForm();
    await user.type(screen.getByLabelText("Year"), "1999");

    await chooseType(user, "Person");

    expect(screen.getByLabelText("Name")).toHaveValue("");
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Year")).not.toBeInTheDocument();

    await chooseType(user, "Film");

    expect(screen.getByLabelText("Year")).toHaveValue("");
  });

  it("posts the type, title, and year as typed, and no year for a person (AC1)", async () => {
    const { user, action } = renderForm();

    await chooseType(user, "Book");
    await user.type(screen.getByLabelText("Title"), "The Iliad");
    await user.type(screen.getByLabelText("Year"), "800 BCE");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(action).toHaveBeenCalledOnce());

    expect(posted(action)).toEqual({ type: "book", title: "The Iliad", year: "800 BCE" });

    await chooseType(user, "Person");
    await user.clear(screen.getByLabelText("Name"));
    await user.type(screen.getByLabelText("Name"), "Homer");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));

    expect(posted(action, 1)).toEqual({ type: "person", title: "Homer" });
  });

  it("disables Add while it saves, so a double click and a second Enter save once (AC3)", async () => {
    // Every call waits for one release, so a submit queued behind the first finishes too.
    let release: () => void = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const action = vi.fn<Action>(async () => {
      await released;
      return failed();
    });
    const { user } = renderForm(action);
    await user.type(screen.getByLabelText("Title"), "Stalker");

    try {
      await user.dblClick(screen.getByRole("button", { name: "Add" }));

      expect(screen.getByRole("button", { name: "Adding…" })).toBeDisabled();

      await user.type(screen.getByLabelText("Title"), "{Enter}");
    } finally {
      // useActionState queues a second submit rather than dropping it, so count once the saves
      // have finished: a queued one would have been called by then. Released even on a failure,
      // since React holds every later transition, the next cases' included, until they finish.
      await act(async () => release());
    }

    expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
    expect(action).toHaveBeenCalledOnce();
  });

  it("shows each field's message beside it, and keeps the input (AC4)", async () => {
    const { user, container } = renderForm(
      answering(
        failed({
          errors: {
            title: ["Title is required"],
            year: ["Year must be a whole number, like 1999 or 300 BCE"],
          },
        }),
      ),
    );
    await chooseType(user, "Book");
    await user.type(screen.getByLabelText("Title"), "  ");
    await user.type(screen.getByLabelText("Year"), "10.4");

    await user.click(screen.getByRole("button", { name: "Add" }));

    const title = await screen.findByLabelText("Title");
    await waitFor(() => expect(title).toHaveAccessibleDescription("Title is required"));
    expect(title).toBeInvalid();
    expect(title).toHaveValue("  ");
    // Focus moves to the first invalid field, so a screen reader reads its message.
    expect(title).toHaveFocus();
    const year = screen.getByLabelText("Year");
    expect(year).toHaveAccessibleDescription(
      "For example, 1999 or 300 BCE Year must be a whole number, like 1999 or 300 BCE",
    );
    expect(year).toBeInvalid();
    expect(year).toHaveValue("10.4");
    expect(screen.getByLabelText("Type")).toHaveTextContent("Book");
    expect(container.querySelector('input[name="type"]')).toHaveValue("book");
  });

  it("keeps a field's message while its input stays, and drops Year's once it's cleared (AC4)", async () => {
    const { user } = renderForm(
      answering(
        failed({
          errors: {
            title: ["Title is required"],
            year: ["Year must be a whole number, like 1999 or 300 BCE"],
          },
        }),
      ),
    );
    await user.type(screen.getByLabelText("Year"), "10.4");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.getByLabelText("Year")).toBeInvalid());

    // A book keeps the blank title and 10.4, so both are still wrong.
    await chooseType(user, "Book");

    expect(screen.getByLabelText("Title")).toBeInvalid();
    expect(screen.getByLabelText("Year")).toBeInvalid();

    // A person clears Year, which comes back empty, and valid, so its message about 10.4 mustn't
    // come back with it.
    await chooseType(user, "Person");
    await chooseType(user, "Film");

    expect(screen.getByLabelText("Title")).toBeInvalid();
    const year = screen.getByLabelText("Year");
    expect(year).toHaveValue("");
    expect(year).toBeValid();
    expect(year).toHaveAccessibleDescription("For example, 1999 or 300 BCE");

    // The next answer shows its own.
    await user.type(year, "10.4");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(screen.getByLabelText("Year")).toBeInvalid());
  });

  it("refuses a universe already in Synapse with a link to it (AC2)", async () => {
    const { user } = renderForm(
      answering(
        failed({
          message: 'A universe called "Middle-earth" is already in Synapse',
          existing: { id: ID, title: "Middle-earth" },
        }),
      ),
    );
    await chooseType(user, "Universe");
    await user.type(screen.getByLabelText("Name"), "middle-earth");

    await user.click(screen.getByRole("button", { name: "Add" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent('A universe called "Middle-earth" is already in Synapse');
    expect(within(alert).getByRole("link", { name: "Open it" })).toHaveAttribute(
      "href",
      `/nodes/${ID}`,
    );
    expect(screen.getByLabelText("Name")).toHaveValue("middle-earth");
  });

  it("says a save failed, with no link, and keeps the input (AC4)", async () => {
    const { user } = renderForm(answering(failed({ message: "Couldn't save. Try again." })));
    await user.type(screen.getByLabelText("Title"), "Stalker");
    await user.type(screen.getByLabelText("Year"), "1979");

    await user.click(screen.getByRole("button", { name: "Add" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't save. Try again.");
    expect(within(alert).queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("Stalker");
    expect(screen.getByLabelText("Year")).toHaveValue("1979");
    // With no field to fix, focus goes back to Add, enabled again by then.
    expect(screen.getByRole("button", { name: "Add" })).toHaveFocus();
  });

  it("says a save failed, and keeps the input, when the action can't answer (AC4)", async () => {
    // As the client's call rejects when the server is unreachable, or no longer knows the
    // action after a rebuild. The redirect a save ends in is a rejection too: e2e/add.spec.ts
    // shows that one still navigates.
    const unreachable = new TypeError("Failed to fetch");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { user } = renderForm(vi.fn<Action>(() => Promise.reject(unreachable)));
    await user.type(screen.getByLabelText("Title"), "Stalker");
    await user.type(screen.getByLabelText("Year"), "1979");

    await user.click(screen.getByRole("button", { name: "Add" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't save. Try again.");
    expect(screen.getByLabelText("Title")).toHaveValue("Stalker");
    expect(screen.getByLabelText("Year")).toHaveValue("1979");
    expect(log).toHaveBeenCalledWith("NodeForm: the action didn't answer", unreachable);
    log.mockRestore();
  });

  it("says to reload, and keeps the input, when the server no longer knows the action (AC4)", async () => {
    // As the client's call rejects when the page is older than the running build: the action's
    // id changed with the build, so trying again can't work until the page is reloaded.
    const stale = new UnrecognizedActionError('Server Action "0" was not found on the server.');
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { user } = renderForm(vi.fn<Action>(() => Promise.reject(stale)));
    await user.type(screen.getByLabelText("Title"), "Stalker");
    await user.type(screen.getByLabelText("Year"), "1979");

    await user.click(screen.getByRole("button", { name: "Add" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Synapse has been updated since this page opened. Reload the page, then save again.",
    );
    expect(screen.getByLabelText("Title")).toHaveValue("Stalker");
    expect(screen.getByLabelText("Year")).toHaveValue("1979");
    expect(log).toHaveBeenCalledWith("NodeForm: the action didn't answer", stale);
    log.mockRestore();
  });
});
