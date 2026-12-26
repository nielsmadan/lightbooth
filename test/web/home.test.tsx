// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { App, AppScreen } from "../../src/web/App";
import { ApiError, type Client } from "../../src/web/api";
import { fixtureClient } from "../../src/web/stories/fixtures";
import { Screen } from "../../src/web/stories/Screen";
import type { UsageState } from "../../src/web/stories/usageFixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

async function show(state: Parameters<typeof fixtureClient>[0], overrides: Partial<Client> = {}) {
  const client = { ...fixtureClient(state), ...overrides };
  render(<AppScreen client={client} view="home" localNow={0} />);
  await act(async () => {});
}

const card = (name: string) => within(screen.getByRole("region", { name }));
const stat = (label: string) =>
  screen
    .getAllByText(label)
    .map((element) => element.closest("a"))
    .find((link) => link !== null) as HTMLElement;
const value = (label: string, scope = stat(label)) =>
  scope.querySelector(".ui-stat-value [aria-hidden]")?.textContent ??
  scope.querySelector(".ui-stat-value")?.textContent;

describe("Home route", () => {
  test.each([
    ["", "Home"],
    ["#", "Home"],
    ["#home", "Home"],
    ["#fleet", "Fleet"],
    ["#example-unknown", "Home"],
  ])("opens the right tab for %j", async (hash, tab) => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    window.history.replaceState(null, "", `/${hash}`);
    render(<App />);
    expect(screen.getByRole("link", { current: "page" }).textContent).toBe(tab);
  });

  test("comes first in the bar", async () => {
    await show("populated");
    const tabs = within(screen.getByRole("navigation", { name: "Views" })).getAllByRole("link");
    expect(tabs[0]?.getAttribute("href")).toBe("#home");
  });
});

describe("Home cards", () => {
  test.each([
    ["Waiting for you", "Open Todo", "#todo"],
    ["Fleet", "Open Fleet", "#fleet"],
    ["Clock", "Open Clock", "#clock"],
    ["Pull requests", "Open PRs", "#prs"],
    ["Subscriptions", "Open Usage", "#usage"],
  ])("%s links to its tab", async (name, label, href) => {
    await show("populated");
    expect(card(name).getByRole("link", { name: label }).getAttribute("href")).toBe(href);
  });

  test("each headline number links to its tab", async () => {
    await show("populated");
    expect(
      ["Waiting for you", "of 2 sessions working", "Blocked tasks", "Open PRs"].map((label) =>
        stat(label).getAttribute("href"),
      ),
    ).toEqual(["#todo", "#fleet", "#status", "#prs"]);
  });

  test("says so when nothing waits", async () => {
    await show("todo-empty");
    expect(value("Waiting for you")).toBe("0");
    expect(card("Waiting for you").getByText("Nothing waiting for you")).toBeTruthy();
    expect(
      screen.getByText("Nothing waits for you · 2 sessions working · clock healthy"),
    ).toBeTruthy();
  });

  test("holds the summary line with hidden text until the first answers arrive", async () => {
    await show("loading");
    expect(
      screen.getByText("Nothing waits for you · 0 sessions working · clock healthy").className,
    ).toBe("ui-invisible");
  });

  const footer = async (usage: UsageState) => {
    render(<Screen view="home" state="populated" usage={usage} />);
    await screen.findByText("Claude Code · Weekly");
    return (
      screen.getByRole("region", { name: "Subscriptions" }).querySelector(".ui-card-foot")
        ?.textContent ?? null
    );
  };

  test("puts yesterday's implementation share and spend under the subscriptions when cost exists", async () => {
    expect(await footer("ok")).toMatch(/^Yesterday: \d+% on implementation · \$[\d.,]+$/);
  });

  test("marks partial spend as at least under the subscriptions", async () => {
    expect(await footer("partial-cost")).toMatch(
      /^Yesterday: \d+% on implementation · at least \$[\d.,]+$/,
    );
  });

  test("keeps yesterday's tokens and top agent when cost is missing", async () => {
    expect(await footer("no-cost")).toMatch(/^Yesterday: [\d.]+B tokens, top agent alpha$/);
  });

  test("dates the last day of a stale report", async () => {
    expect(await footer("stale")).toMatch(/^Dec 29: \d+% on implementation · \$[\d.,]+$/);
  });

  test("says when the last day is only partly counted", async () => {
    expect(await footer("one-day")).toMatch(/on implementation · \$[\d.,]+ · partly counted$/);
  });

  test.each([
    ["missing", "Token report unavailable"],
    ["unreadable", "Token report unavailable"],
    ["source-error", "Token report unavailable"],
    ["paused", null],
    ["unconfigured", null],
    ["off", null],
  ] as const)("shows no figure under the subscriptions when usage is %s", async (usage, text) => {
    expect(await footer(usage)).toBe(text);
  });

  test("names the failing source in each card and shows unknown numbers as a dash", async () => {
    await show("error");
    for (const name of ["Waiting for you", "Fleet", "Clock", "Pull requests"]) {
      expect(card(name).getAllByText("Slime Mold data unavailable").length).toBeGreaterThan(0);
    }
    expect(card("Subscriptions").getByText("Ringleader data unavailable")).toBeTruthy();
    expect(["Waiting for you", "Blocked tasks", "Open PRs"].map((label) => value(label))).toEqual([
      "—",
      "—",
      "—",
    ]);
    expect(value("of 1+ sessions working")).toBe("1+");
  });

  test("marks partly read counts and names what was not read", async () => {
    await show("partial");
    expect(value("Open PRs")).toBe("1+");
    const waiting = card("Waiting for you");
    expect(
      waiting.getByText("Pull requests not fully read: example-owner/example-repo"),
    ).toBeTruthy();
    expect(waiting.getByText("Task data unavailable")).toBeTruthy();
  });

  test("shows a failed request in its card and keeps the others", async () => {
    await show("populated", { clock: () => Promise.reject(new ApiError(null)) });
    expect(card("Clock").getByText("Lightbooth data unavailable")).toBeTruthy();
    expect(card("Fleet").getByText("Example other task")).toBeTruthy();
  });

  test("keeps the last data and says how old it is when a later request fails", async () => {
    vi.useFakeTimers();
    try {
      const client = fixtureClient("populated");
      const clock = vi
        .fn<Client["clock"]>()
        .mockImplementationOnce(client.clock)
        .mockRejectedValue(new ApiError(500, "Example failure"));
      await show("populated", { clock });
      expect(screen.queryByText(/^Lightbooth data/)).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(card("Clock").getByText(/^Lightbooth data stale since /)).toBeTruthy();
      expect(card("Clock").getByText("Healthy")).toBeTruthy();
      expect(screen.getAllByText(/^Lightbooth data/)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  test("shows a warning shared by both session lists once", async () => {
    const response = await fixtureClient("populated").fleet(new AbortController().signal);
    const warnings = ["1 example records skipped"];
    await show("populated", {
      fleet: async () => ({
        ...response,
        stewards: { ...response.stewards, warnings },
        otherSessions: { ...response.otherSessions, warnings },
      }),
    });
    expect(card("Fleet").getAllByText("1 example records skipped")).toHaveLength(1);
    expect(value("of 2+ sessions working")).toBe("2+");
  });

  test("shows an unhealthy clock, held starts and the folded failure", async () => {
    const response = await fixtureClient("populated").clock(new AbortController().signal);
    if (!response.health.ok) throw new Error("missing fixture");
    const [job] = response.health.data.jobs;
    if (!job) throw new Error("missing fixture");
    const jobs = [
      { ...job, healthy: false, lastError: { at: job.lastRunAt ?? 0, message: "Example output" } },
    ];
    const health = { ...response.health, data: { ...response.health.data, jobs } };
    const pause = {
      ...response.health,
      data: { decision: "paused", reason: null },
    };
    await show("populated", { clock: async () => ({ ...response, health, pause }) });
    expect(card("Clock").getByText("Unhealthy")).toBeTruthy();
    expect(card("Clock").getByText("Held")).toBeTruthy();
    expect(card("Clock").getByText("Example output").closest("details")?.open).toBe(false);
  });

  test("shows loading, not empty, before the first answers", async () => {
    await show("loading");
    expect(card("Waiting for you").getByText("Loading…")).toBeTruthy();
    expect(screen.queryByText("Nothing waiting for you")).toBeNull();
  });
});

test("Home polls fleet and clock every 30 s and shares the other polls", async () => {
  vi.useFakeTimers();
  try {
    const client = fixtureClient("populated");
    const fleet = vi.fn(client.fleet);
    const clock = vi.fn(client.clock);
    const pulls = vi.fn(client.pulls);
    const work = vi.fn(client.work);
    const usage = vi.fn(client.usage);
    const limits = vi.fn(client.limits);
    render(
      <AppScreen
        client={{ ...client, fleet, clock, pulls, work, usage, limits }}
        view="home"
        localNow={0}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    const polls = [fleet, clock, pulls, work, usage, limits];
    expect(polls.map((poll) => poll.mock.calls.length)).toEqual([3, 3, 3, 3, 1, 2]);
  } finally {
    vi.useRealTimers();
  }
});

test.each(["todo-list", "todo-empty"] as const)(
  "with %s every card keeps its column",
  async (state) => {
    render(<AppScreen client={fixtureClient(state)} view="home" localNow={0} />);
    await screen.findByText("Claude Code · Weekly");
    await screen.findByText("Last tick");
    const titles = (cards: Iterable<Element>) =>
      [...cards].map((card) => card.querySelector("h2 > span")?.textContent);
    expect(titles(document.querySelectorAll(".ui-grid > .ui-card"))).toEqual([
      "Waiting for you",
      "Clock",
    ]);
    expect(titles(document.querySelectorAll(".ui-column > .ui-card"))).toEqual([
      "Fleet",
      "Subscriptions",
      "Pull requests",
      "Standards",
    ]);
  },
);
