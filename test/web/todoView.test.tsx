// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { AppScreen, viewOf } from "../../src/web/App";
import type { Client } from "../../src/web/api";
import { fixtureClient } from "../../src/web/stories/fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = (client: Client) => render(<AppScreen client={client} view="todo" localNow={0} />);
const card = async (name: RegExp) => within(await screen.findByRole("region", { name }));
const tab = () => screen.getByRole("link", { name: /^Todo/ });

test("routes the todo hash", () => {
  expect(viewOf("#todo")).toBe("todo");
});

test("lists pull requests and tasks, and gives the header and badge one total", async () => {
  show(fixtureClient("todo"));
  const tasks = await card(/Decisions and tasks/);
  const rows = (await tasks.findAllByRole("listitem")).map((row) => row.textContent);
  expect(rows).toHaveLength(5);
  expect(rows[0]).toContain("EX-31 · Example decision with a proposal");
  expect(rows[0]).toContain("In progress");
  expect(rows[0]).toContain("alpha");
  expect(rows[1]).toContain("New");
  expect(rows[1]).toContain("unassigned");
  expect(rows[2]).toContain("Ready");
  const pulls = await card(/Pull requests/);
  expect(pulls.getByText("Ready to merge")).toBeTruthy();
  expect(pulls.getByText("Your review")).toBeTruthy();
  expect(screen.getByText("2 pull requests and 4 decisions wait for you, 1 on hold.")).toBeTruthy();
  expect(tab().textContent).toBe("Todo6 waiting for you");
  expect(document.querySelector(".ui-stat-value")?.textContent).toBe("6");
});

test("folds tasks on hold away with their reason", async () => {
  show(fixtureClient("todo"));
  const summary = await screen.findByText("On hold (1)");
  const group = summary.closest("details");
  if (!group) throw new Error("missing group");
  expect(group.open).toBe(false);
  expect(within(group).getByText(/wait for now, look again later/)).toBeTruthy();
});

test("links web items in a new tab and offers a proposal path for copying", async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  show(fixtureClient("todo"));
  const link = await screen.findByRole("link", { name: /Example task with a web link/ });
  expect(link.getAttribute("href")).toBe("https://example.com/item");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  expect(screen.getByText(/Example decision with a proposal/).closest("a")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Copy proposals/example-decision.md" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Copied"));
  expect(writeText).toHaveBeenCalledWith("proposals/example-decision.md");
});

test("the copied label clears by itself", async () => {
  vi.stubGlobal("navigator", { clipboard: { writeText: async () => {} } });
  show(fixtureClient("todo"));
  const button = await screen.findByRole("button", { name: /^Copy proposals/ });
  vi.useFakeTimers();
  try {
    fireEvent.click(button);
    await act(async () => {});
    expect(button.textContent).toBe("Copied");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(button.textContent).toBe("Copy");
  } finally {
    vi.useRealTimers();
  }
});

test("says when copying fails", async () => {
  vi.stubGlobal("navigator", {});
  show(fixtureClient("todo"));
  fireEvent.click(await screen.findByRole("button", { name: /^Copy proposals/ }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Copy failed"));
});

test("nothing waiting shows a zero and no badge", async () => {
  show(fixtureClient("todo-empty"));
  expect(await screen.findAllByText("Nothing waiting for you")).toHaveLength(2);
  expect(screen.getByText("Nothing waits for you.")).toBeTruthy();
  expect(tab().textContent).toBe("Todo");
});

test("unconfigured tasks are named and leave the pull requests counted", async () => {
  show(fixtureClient("unconfigured"));
  expect(await screen.findByText("Tasks are not configured")).toBeTruthy();
  expect(screen.getByText("2 pull requests wait for you.")).toBeTruthy();
  expect(tab().textContent).toBe("Todo2 waiting for you");
});

describe("unread sources", () => {
  test("an unreadable task source leaves a lower bound", async () => {
    show(fixtureClient("todo-unread"));
    expect((await screen.findByRole("alert")).textContent).toContain("Task data unavailable");
    expect(tab().textContent).toBe("Todo2+ waiting for you");
    expect(screen.queryByText("Nothing waiting for you")).toBeNull();
  });

  test("with nothing known the total is unknown and there is no badge", async () => {
    show(fixtureClient("error"));
    expect(await screen.findAllByText("Slime Mold data unavailable")).toHaveLength(2);
    expect(tab().textContent).toBe("Todo");
    expect(document.querySelector(".ui-stat-value")?.textContent).toContain("—");
  });

  test("an unread repository is not reported as nothing waiting", async () => {
    const client = fixtureClient("todo-empty");
    const response = await client.pulls(new AbortController().signal);
    if (!response.pulls.ok) throw new Error("missing fixture");
    for (const repo of response.pulls.data.repos) repo.complete = false;
    show({ ...client, pulls: async () => response });
    const pulls = await card(/Pull requests/);
    expect(
      await pulls.findByText("None found in the repositories that could be read"),
    ).toBeTruthy();
  });

  test("a failed request is told apart from loading", async () => {
    const client = fixtureClient("todo");
    show({ ...client, work: () => Promise.reject(new TypeError("down")) });
    const tasks = await card(/Decisions and tasks/);
    expect(await tasks.findByText("Could not be loaded")).toBeTruthy();
    expect(
      screen.getByText("2 pull requests wait for you. Some sources can't be read."),
    ).toBeTruthy();
  });

  test("a failed refresh keeps the last list and total under a banner", async () => {
    vi.useFakeTimers();
    try {
      const client = fixtureClient("todo");
      const work = vi
        .fn(client.work)
        .mockImplementationOnce(client.work)
        .mockRejectedValue(new TypeError("down"));
      show({ ...client, work });
      await act(async () => {});
      expect(screen.queryByRole("alert")).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(work).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("alert").textContent).toBe("server unreachable");
      expect(screen.getByText(/Example decision with a proposal/)).toBeTruthy();
      expect(tab().textContent).toBe("Todo6 waiting for you");
    } finally {
      vi.useRealTimers();
    }
  });

  test("a source still loading says so", async () => {
    const client = fixtureClient("todo");
    show({ ...client, work: () => new Promise(() => {}) });
    expect(
      await screen.findByText("2 pull requests wait for you. Still loading the rest."),
    ).toBeTruthy();
  });
});

test("says how many tasks are listed when Slime Mold caps them", async () => {
  show(fixtureClient("long"));
  expect(await screen.findByText("Showing 51 of 61")).toBeTruthy();
});
