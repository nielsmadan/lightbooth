// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { parseWork } from "../../src/server/sources/slimemold";
import type { WorkResponse } from "../../src/shared/api";
import { Status } from "../../src/web/Status";
import { TaskItem, TodoView } from "../../src/web/TodoView";
import { Plan, pullStateChip } from "../../src/web/ui";
import type { PollState } from "../../src/web/usePoll";

afterEach(cleanup);

const NOW = 1766400000 * 1000;

const baseCounts = {
  in_progress: 0,
  blocked: 0,
  for_maintainer: 0,
  pulls: 0,
  workers: 0,
  stale: 0,
};

function makeWorkDoc(overrides: Record<string, unknown> = {}) {
  return {
    schema_version: 1,
    generated_at: 1766400000,
    stale_after_days: 5,
    warnings: [],
    sources: {
      tasks: { status: "ok", read_at: 1766400000 },
      pulls: { status: "ok", read_at: 1766400000 },
      workers: { status: "ok", read_at: 1766400000 },
      sessions: { status: "ok", read_at: 1766400000 },
    },
    owners: [],
    unowned: { count: 0, counts: baseCounts, tasks: [] },
    ...overrides,
  };
}

const rawTask = (key: string, pull_state?: string | null) => ({
  key,
  title: `Task ${key}`,
  state: "blocked",
  phase: "blocked",
  hold_reason: null,
  link: "https://github.com/example/repo/pull/1",
  updated_at: 1766390000,
  for_maintainer: true,
  stale: false,
  ...(pull_state !== undefined ? { pull_state } : {}),
});

const rawWaiting = (key: string, overrides: Record<string, unknown> = {}) => ({
  kind: "task",
  key,
  title: `Item ${key}`,
  url: "https://github.com/example/repo/pull/1",
  owner: "alpha",
  since: "2026-01-01T10:00:00Z",
  reason: null,
  needs: "action",
  asked_by: null,
  detail: null,
  bot: null,
  ...overrides,
});

const pollOf = <T,>(data: T): PollState<T> => ({
  data,
  error: null,
  receivedAt: NOW,
});

describe("pullStateChip", () => {
  test.each([
    ["draft", "PR Draft"],
    ["open", "PR Open"],
    ["merged", "PR Merged"],
    ["closed", "PR Closed"],
  ])("renders %s as %s", (state, expected) => {
    const { container } = render(pullStateChip(state));
    expect(container.textContent).toBe(expected);
  });

  test.each([null, undefined, "", "queued", "toString"])("renders nothing for %s", (state) => {
    expect(pullStateChip(state)).toBeNull();
  });
});

describe("pull_state from parsed work to rendered rows", () => {
  test("TodoView ListView shows PR state on task rows (active, confirm, on hold, snoozed) and skips pull rows and unknown/null/missing", () => {
    const parsed = parseWork(
      makeWorkDoc({
        waiting_for_maintainer: {
          complete: true,
          problems: [],
          items: [
            rawWaiting("EX-1", { pull_state: "draft" }),
            rawWaiting("EX-2", { pull_state: "open" }),
            rawWaiting("EX-3", { pull_state: "merged", needs: "confirm", detail: "Check it" }),
            rawWaiting("EX-4", { pull_state: "closed", needs: "parked" }),
            rawWaiting("EX-5", { pull_state: null }),
            rawWaiting("EX-6"),
            rawWaiting("EX-7", { pull_state: "queued" }),
            rawWaiting("example/repo#9", { kind: "pull", pull_state: "open" }),
          ],
          snoozed: [rawWaiting("EX-8", { pull_state: "merged", until: "2026-01-02T09:00:00Z" })],
        },
      }),
    );

    const workResponse: WorkResponse = {
      serverTime: "2026-01-01T12:00:00Z",
      work: {
        ok: true,
        data: parsed,
        fetchedAt: "2026-01-01T12:00:00Z",
        warnings: [],
        stale: null,
      },
    };

    render(
      <TodoView
        work={pollOf(workResponse)}
        pulls={pollOf({
          serverTime: "2026-01-01T12:00:00Z",
          pulls: {
            ok: true,
            data: { generatedAt: 1766400000, maintainer: "you", repos: [] },
            fetchedAt: "2026-01-01T12:00:00Z",
            warnings: [],
            stale: null,
          },
        })}
        localNow={NOW}
        controls={null}
        refresh={null}
      />,
    );

    const rowFor = (title: string) => {
      const el = screen.getByText(title).closest("li.ui-row");
      if (!el) throw new Error(`missing row for ${title}`);
      return el as HTMLElement;
    };

    expect(within(rowFor("Item EX-1")).getByText("PR Draft")).toBeTruthy();
    expect(within(rowFor("Item EX-2")).getByText("PR Open")).toBeTruthy();
    expect(within(rowFor("Item EX-3")).getByText("PR Merged")).toBeTruthy();
    expect(within(rowFor("Item EX-4")).getByText("PR Closed")).toBeTruthy();
    expect(within(rowFor("Item EX-8")).getByText("PR Merged")).toBeTruthy();

    for (const title of ["Item EX-5", "Item EX-6", "Item EX-7", "Item example/repo#9"]) {
      const row = rowFor(title);
      expect(within(row).queryByText(/^PR /)).toBeNull();
    }
  });

  test("TaskItem shows PR state for known values and omits null, missing and unknown", () => {
    const parsed = parseWork(
      makeWorkDoc({
        unowned: {
          count: 4,
          counts: baseCounts,
          tasks: [
            rawTask("T-1", "merged"),
            rawTask("T-2", null),
            rawTask("T-3"),
            rawTask("T-4", "queued"),
          ],
        },
      }),
    );

    render(
      <ul>
        {parsed.unowned.tasks.map((task) => (
          <TaskItem key={task.key} item={{ task, owner: "alpha" }} now={NOW} />
        ))}
      </ul>,
    );

    const [first, second, third, fourth] = screen.getAllByRole("listitem");
    if (!first || !second || !third || !fourth) throw new Error("missing rows");
    expect(within(first).getByText("PR Merged")).toBeTruthy();
    expect(within(second).queryByText(/^PR /)).toBeNull();
    expect(within(third).queryByText(/^PR /)).toBeNull();
    expect(within(fourth).queryByText(/^PR /)).toBeNull();
  });

  test("Status TaskRow and PlanCard show PR state for known values and omit unknown", () => {
    const parsed = parseWork(
      makeWorkDoc({
        unowned: {
          count: 3,
          counts: baseCounts,
          tasks: [rawTask("S-1", "draft"), rawTask("S-2", "closed"), rawTask("S-3", "queued")],
        },
      }),
    );

    render(<Status work={parsed} now={NOW} />);
    expect(screen.getByText("PR Draft")).toBeTruthy();
    expect(screen.getByText("PR Closed")).toBeTruthy();
    expect(screen.queryByText(/queued/i)).toBeNull();

    const { container } = render(
      <Plan
        available
        tasks={[
          {
            key: "P-1",
            title: "Plan draft",
            state: "doing",
            phase: "in_progress",
            step: 1,
            pullState: "draft",
          },
          {
            key: "P-2",
            title: "Plan open",
            state: "doing",
            phase: "in_progress",
            step: 1,
            pullState: "open",
          },
          {
            key: "P-3",
            title: "Plan merged",
            state: "blocked",
            phase: "blocked",
            step: 1,
            pullState: "merged",
          },
          {
            key: "P-4",
            title: "Plan closed",
            state: "ready",
            phase: "ready",
            step: 2,
            pullState: "closed",
          },
          {
            key: "P-5",
            title: "Plan none",
            state: "ready",
            phase: "ready",
            step: 2,
            pullState: null,
          },
          {
            key: "P-6",
            title: "Plan unknown",
            state: "ready",
            phase: "ready",
            step: 2,
            pullState: "queued",
          },
        ]}
      />,
    );
    expect(within(container).getByText("PR Draft")).toBeTruthy();
    expect(within(container).getByText("PR Open")).toBeTruthy();
    expect(within(container).getByText("PR Merged")).toBeTruthy();
    expect(within(container).getByText("PR Closed")).toBeTruthy();
    expect(within(container).queryByText(/queued/i)).toBeNull();
  });
});
