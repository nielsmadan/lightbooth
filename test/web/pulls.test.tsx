// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { parsePulls } from "../../src/server/sources/slimemold";
import type { Client } from "../../src/web/api";
import { PullsView } from "../../src/web/Pulls";
import { fixture } from "../server/fixture";

afterEach(cleanup);
test("groups pulls, links GitHub, identifies the maintainer and unread repositories", async () => {
  const data = parsePulls(fixture("hand-sm-pulls.json"));
  const firstRepo = data.repos[0];
  if (!firstRepo) throw new Error("missing repo fixture");
  firstRepo.complete = false;
  const draft = firstRepo.pulls[1];
  if (!draft) throw new Error("missing draft fixture");
  draft.url = "https://example.com/no";
  const client = {
    pulls: vi.fn().mockResolvedValue({
      serverTime: "2026-12-11T00:00:00Z",
      pulls: { ok: true, data, fetchedAt: "2026-12-11T00:00:00Z", warnings: [], stale: null },
    }),
  } as unknown as Client;
  render(<PullsView client={client} localNow={Date.parse("2026-12-11T00:00:00Z")} />);
  expect(await screen.findAllByText(/maintainer review: gamma/)).toHaveLength(2);
  for (const name of ["Open", "Draft", "Closed", "Merged"])
    expect(screen.getByRole("heading", { name })).toBeTruthy();
  expect(screen.getByText(/example-owner\/example-other: unread/)).toBeTruthy();
  expect(screen.getByText(/example-owner\/example-repo: unread/)).toBeTruthy();
  const link = screen.getByRole("link", { name: "#1 example-title" });
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  const row = screen.getByText(/#2 example-title/).closest("li");
  if (!row) throw new Error("missing row");
  expect(within(row).queryByRole("link")).toBeNull();
});
test("shows a source error panel", async () => {
  const client = {
    pulls: vi.fn().mockResolvedValue({
      serverTime: "2026-12-11T00:00:00Z",
      pulls: {
        ok: false,
        error: { source: "slimemold", command: "slimemold pulls --json", message: "unavailable" },
        fetchedAt: "2026-12-11T00:00:00Z",
        warnings: [],
      },
    }),
  } as unknown as Client;
  render(<PullsView client={client} localNow={Date.now()} />);
  expect((await screen.findByRole("alert")).textContent).toContain("unavailable");
});

test("qualifies empty groups when coverage is incomplete and displays unknown states", async () => {
  const data = parsePulls(fixture("hand-sm-pulls.json"));
  const repo = data.repos[0];
  if (!repo?.pulls[0]) throw new Error("missing fixture");
  repo.pulls = [{ ...repo.pulls[0], state: "queued" }];
  const client = {
    pulls: vi.fn().mockResolvedValue({
      serverTime: "2026-12-11T00:00:00Z",
      pulls: {
        ok: true,
        data,
        fetchedAt: "2026-12-11T00:00:00Z",
        warnings: ["1 slimemold records skipped"],
        stale: null,
      },
    }),
  } as unknown as Client;
  render(<PullsView client={client} localNow={Date.parse("2026-12-11T00:00:00Z")} />);
  expect(await screen.findByText("State: queued")).toBeTruthy();
  expect(screen.getAllByText(/repository coverage may be incomplete/)).toHaveLength(4);
});
