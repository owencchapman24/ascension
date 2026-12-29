import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../platform/client";
import { id, progressWorkspace, timestamp } from "../../progress/__tests__/fixtures";
import RiverReach from "../RiverReach";
import { discoveries, greetings } from "../discoveries";
import type { ChapterEnding, Route, WorldView } from "../types";
import { completeWorld, fundedWorld, queuedWorld, validPreview, world } from "./fixtures";

vi.mock("../../platform/client", async load => ({
  ...await load<typeof api>(), loadWorkspace: vi.fn(), loadWorld: vi.fn(), previewWorld: vi.fn(),
  worldCommand: vi.fn(), saveSteward: vi.fn(), acceptProgress: vi.fn(),
}));

const steward: api.Steward = {
  id: id(302), revision: 1, created_at: timestamp, updated_at: timestamp,
  name: "Rowan", title: "Keeper of the Ferry", emblem: "fox", crest: "bridge", palette: "clay",
};
const populated = { ...progressWorkspace, generation: id(301), identity: { steward } };
const save = vi.mocked(api.saveSteward);
const button = (name: string) => screen.getByRole("button", { name });
const nameField = () => screen.getByRole("textbox", { name: "Steward name" });
const fill = (name: string) => fireEvent.change(nameField(), { target: { value: name } });

function ending(route: Route): ChapterEnding {
  return { id: id(309), chapter_id: completeWorld.chapter!.id, content_version: "river-reach-v1", route,
    layout: completeWorld.chapter!.layout, capabilities: completeWorld.capabilities, funded_site_count: 6,
    spent_bc: 24, completed_at: timestamp, command_id: id(308), narrative: "An original account." };
}

const adopted = vi.fn();
const unchanged = vi.fn();
function Host({ initial, chronicle }: { initial: api.Workspace; chronicle: boolean }) {
  const [workspace, setWorkspace] = useState(initial);
  const [modal, setModal] = useState(false);
  const [pending, setPending] = useState(false);
  return <main inert={modal}><fieldset disabled={pending}>
    <RiverReach workspace={workspace} active chronicle={chronicle} busy={false}
      onWorkspace={value => { adopted(value); setWorkspace(value); }} onDirtyChange={unchanged}
      onPendingChange={setPending} onModalChange={unchanged} onIdentityModalChange={setModal}
      onReturnToWork={vi.fn()} onChronicle={vi.fn()} />
  </fieldset></main>;
}

async function open(value: WorldView = { ...world, chapter: null }, initial = progressWorkspace, chronicle = false) {
  vi.mocked(api.loadWorld).mockResolvedValue(value);
  vi.mocked(api.loadWorkspace).mockResolvedValue(initial);
  vi.mocked(api.previewWorld).mockResolvedValue(validPreview);
  render(<Host initial={initial} chronicle={chronicle} />);
  if (chronicle) await screen.findByRole("heading", { name: "Chronicle" });
  else await screen.findByRole("button", { name: "Edit steward" });
  return userEvent.setup({ delay: null });
}

beforeEach(() => vi.resetAllMocks());
afterEach(() => {
  cleanup();
  expect(api.worldCommand).not.toHaveBeenCalled();
  expect(api.acceptProgress).not.toHaveBeenCalled();
});

describe("Steward and settlement", () => {
  it("previews free styles before chapter entry, submits once and displays only the confirmed steward", async () => {
    const user = await open();
    const launch = button("Edit steward");
    const banner = launch.closest(".rr-identity");
    expect(button("Enter River Reach")).toBeVisible();
    launch.focus(); await user.keyboard("{Enter}");
    expect(document.querySelector("main")).toHaveAttribute("inert");
    expect(nameField()).toHaveFocus();
    await user.keyboard(steward.name + "{Tab}" + steward.title);
    for (const name of ["Fox", "Bridge", "Clay"]) {
      const option = screen.getByRole("radio", { name });
      option.focus(); await user.keyboard(" ");
      expect(option).toBeChecked();
    }
    expect(save).not.toHaveBeenCalled();
    expect(banner).not.toHaveTextContent(steward.name);
    let finish!: (workspace: api.Workspace) => void;
    save.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    await user.dblClick(button("Save steward"));
    expect(button("Save steward")).toBeDisabled();
    expect(adopted).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(save).toHaveBeenCalledExactlyOnceWith({ expected_generation: progressWorkspace.generation,
      name: steward.name, title: steward.title, emblem: "fox", crest: "bridge", palette: "clay" });
    await act(async () => finish(populated));
    await waitFor(() => expect(launch).toHaveFocus());
    expect(adopted).toHaveBeenCalledWith(populated);
    expect(document.querySelector("main")).not.toHaveAttribute("inert");
    expect(banner).toHaveTextContent("Rowan");
    expect(banner).toHaveAttribute("data-palette", "clay");
    expect(button("Enter River Reach")).toBeVisible();
  });

  it("counts Unicode scalars, rejects control characters and protects a dirty draft", async () => {
    const user = await open(world, populated);
    const launch = button("Edit steward");
    await user.click(launch);
    for (const name of ["🦉".repeat(49), "North\u0000bridge", "A\u2028B", "A\u007fB"]) {
      fill(name);
      await user.click(button("Save steward"));
      expect(screen.getByRole("alert")).toHaveTextContent("48");
      expect(nameField()).toHaveFocus();
    }
    await user.click(button("Use defaults"));
    expect(nameField()).toHaveValue("");
    expect(screen.getByRole("radio", { name: "Heron" })).toBeChecked();
    fill("🦉".repeat(48));
    expect(nameField()).toHaveAttribute("aria-invalid", "false");
    await user.keyboard("{Escape}");
    expect(button("Keep editing")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(nameField()).toHaveValue("🦉".repeat(48));
    await user.click(button("Cancel"));
    await user.click(button("Discard draft"));
    await waitFor(() => expect(launch).toHaveFocus());
    expect(launch.closest(".rr-identity")).toHaveTextContent(steward.name);
    expect(save).not.toHaveBeenCalled();
  });

  it("keeps a draft through an unrelated conflict and uses the refreshed generation", async () => {
    const user = await open();
    await user.click(button("Edit steward"));
    fill("Linn");
    save.mockRejectedValueOnce({ code: "conflict", message: "Records changed." });
    await user.click(button("Save steward"));
    await waitFor(() => expect(button("Refresh and keep draft")).toHaveFocus());
    expect(button("Save steward")).toBeDisabled();
    vi.mocked(api.loadWorkspace).mockResolvedValueOnce({ ...progressWorkspace, generation: id(404) });
    await user.keyboard("{Enter}");
    await waitFor(() => expect(nameField()).toHaveFocus());
    expect(nameField()).toHaveValue("Linn");
    save.mockResolvedValueOnce({ ...populated, identity: { steward: { ...steward, name: "Linn" } } });
    await user.click(button("Save steward"));
    expect(save.mock.lastCall?.[0].expected_generation).toBe(id(404));
  });

  it("requires review after a lost response and never overwrites a different saved steward", async () => {
    const user = await open();
    await user.click(button("Edit steward"));
    fill("Linn");
    save.mockRejectedValueOnce(new Error("Response lost."));
    await user.click(button("Save steward"));
    vi.mocked(api.loadWorkspace).mockResolvedValueOnce(populated);
    await user.click(button("Refresh and keep draft"));
    expect(screen.getByRole("alert")).toHaveTextContent("saved steward changed");
    expect(nameField()).toHaveValue("Linn");
    expect(button("Save steward")).toBeDisabled();
    expect(save).toHaveBeenCalledOnce();
  });

  it("withholds the editor and journal when the service reports an active study", async () => {
    const user = await open();
    await user.click(button("Edit steward"));
    fill("Linn");
    save.mockRejectedValueOnce({ code: "study_active", message: "World withheld." });
    await user.click(button("Save steward"));
    expect(await screen.findByRole("alert")).toHaveTextContent("World withheld.");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.querySelector(".rr-identity")).toBeNull();
    await waitFor(() => expect(document.querySelector("main")).not.toHaveAttribute("inert"));
    expect(api.loadWorkspace).toHaveBeenCalledOnce();
  });

  it("introduces both inhabitants without a chapter, and opens the journal read-only", async () => {
    const user = await open();
    const launch = button("Settlement journal");
    await user.click(launch);
    const journal = within(screen.getByRole("dialog", { name: "Settlement journal" }));
    expect(journal.getByText("Nera Vale")).toBeVisible();
    expect(journal.getByText("Bram Reed")).toBeVisible();
    expect(journal.getByText(/first keepsake/)).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(launch).toHaveFocus());
    expect(save).not.toHaveBeenCalled();
    expect(adopted).not.toHaveBeenCalled();
  });

  it("derives stable objects from permanent capacity, independent of layout and reservations", () => {
    expect(discoveries(null)).toEqual([]);
    expect(discoveries(queuedWorld.chapter)).toEqual([]);
    const [first] = discoveries(fundedWorld.chapter);
    expect(first.name).toBe("The tide stick");
    expect(greetings(world.chapter)).not.toEqual(greetings(fundedWorld.chapter));
    for (const [funded_site_count, count] of [[1, 1], [2, 1], [3, 2], [5, 2], [6, 3]]) {
      const chapter = { ...fundedWorld.chapter!, funded_site_count };
      const original = discoveries(chapter);
      expect(original).toHaveLength(count);
      expect(original).toContainEqual(first);
      expect(discoveries({ ...chapter, layout: [], previous_layout: chapter.layout,
        revision: 42, selected_route: "beacon_mesh" })).toEqual(original);
    }
  });

  it.each([
    ["stone_causeway", "The mason’s seal"],
    ["river_compact", "The speaking ring"],
    ["beacon_mesh", "Banner of the beacons"],
  ] as const)("remembers the original %s keepsake after a sandbox change and a restart", async (route, name) => {
    const completion = ending(route);
    const chapter = { ...completeWorld.chapter!, selected_route: route, completion };
    const after = { ...chapter, layout: [], sandbox_alternatives: 3 };
    const original = discoveries(chapter);
    expect(original).toHaveLength(4);
    expect(new Set(original.map(row => row.id)).size).toBe(4);
    expect(discoveries(after)).toEqual(original);
    const user = await open({ ...completeWorld, chapter: after });
    const launch = button("Settlement journal");
    await user.click(launch);
    const object = screen.getByText(name).closest("article");
    expect(object).toHaveAttribute("data-discovery-id", original[0].id);
    await user.click(button("Close journal"));
    await waitFor(() => expect(launch).toHaveFocus());
    cleanup();
    await open({ ...completeWorld, chapter: structuredClone(after) }, populated, true);
    expect(screen.getByText(name).closest("article")).toHaveAttribute("data-discovery-id", original[0].id);
    expect(screen.getByText(completion.narrative)).toBeVisible();
    expect(save).not.toHaveBeenCalled();
  });
});
