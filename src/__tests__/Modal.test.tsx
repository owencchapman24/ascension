import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import Modal from "../Modal";

afterEach(cleanup);

describe("shared modal keyboard behavior", () => {
  it("wraps Tab from a focused final page of history and Shift+Tab from an introductory note", async () => {
    const user = userEvent.setup({ delay: null });
    render(<>
      <button>Outside</button>
      <Modal title="History" onCancel={vi.fn()}>
        <p tabIndex={-1}>Introduction</p>
        <button>Current</button>
        <button>Close</button>
        <ol><li tabIndex={-1}>Last entry</li></ol>
      </Modal>
      <button>Behind dialog</button>
    </>);
    screen.getByText("Last entry").focus();
    await user.tab();
    expect(screen.getByText("Current")).toHaveFocus();
    screen.getByText("Introduction").focus();
    await user.tab({ shift: true });
    expect(screen.getByText("Close")).toHaveFocus();
  });

  it("keeps focus in a busy dialog and restores the initial field once controls are usable", async () => {
    const user = userEvent.setup({ delay: null });
    const content = (busy: boolean) => <Modal title="Edit routine" onCancel={vi.fn()}>
      <fieldset disabled={busy}>
        <input data-initial-focus aria-label="Routine name" />
        <button>Save</button>
      </fieldset>
    </Modal>;
    const { rerender } = render(content(false));
    await user.tab();
    expect(screen.getByText("Save")).toHaveFocus();
    rerender(content(true));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveFocus();
    await user.tab();
    await user.tab({ shift: true });
    expect(dialog).toHaveFocus();
    rerender(content(false));
    expect(screen.getByLabelText("Routine name")).toHaveFocus();
  });

  it("ignores hidden and disabled controls and recovers when the focused button disappears", async () => {
    const user = userEvent.setup({ delay: null });
    const content = (more: boolean) => <Modal title="Inbox" onCancel={vi.fn()}>
      <div hidden><input data-initial-focus aria-label="Hidden" /></div>
      <button disabled>Unavailable</button>
      <input data-initial-focus aria-label="Search" />
      {more && <button>Show more</button>}
      <button tabIndex={-1}>Programmatic only</button>
    </Modal>;
    const { rerender } = render(content(true));
    const search = screen.getByLabelText("Search");
    expect(search).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByText("Show more")).toHaveFocus();
    rerender(content(false));
    expect(search).toHaveFocus();
    await user.tab();
    expect(search).toHaveFocus();
  });

  it("honors keyboard composition and child handlers, then returns to a visible fallback if the launcher vanished", async () => {
    const cancel = vi.fn();
    const { rerender } = render(<>
      <h2 id="work-heading" tabIndex={-1}>Work</h2>
      <button>Open</button>
    </>);
    const launcher = screen.getByText("Open");
    rerender(<>
      <h2 id="work-heading" tabIndex={-1}>Work</h2>
      <Modal title="Edit" launcher={launcher} onCancel={cancel}>
        <input data-initial-focus onKeyDown={event => event.preventDefault()} />
        <button>Close</button>
      </Modal>
    </>);
    fireEvent.keyDown(screen.getByText("Close"), { key: "Escape", isComposing: true });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(cancel).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByText("Close"), { key: "Escape" });
    expect(cancel).toHaveBeenCalledOnce();
    rerender(<>
      <h2 id="work-heading" tabIndex={-1}>Work</h2>
      <div className="editor-panel" hidden><input /></div>
    </>);
    await waitFor(() => expect(screen.getByText("Work")).toHaveFocus());
  });
});
