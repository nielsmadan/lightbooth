// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import * as ClockStories from "../../src/web/stories/Clock.stories";
import * as FleetStories from "../../src/web/stories/Fleet.stories";
import * as PullsStories from "../../src/web/stories/Pulls.stories";
import { Screen } from "../../src/web/stories/Screen";
import * as UsageStories from "../../src/web/stories/Usage.stories";

afterEach(cleanup);

describe.each([
  ["fleet", "Example group message", "No other live sessions.", "Example partial data"],
  ["clock", "example-job", "No jobs.", "Coverage gap: inventory partial"],
  ["prs", "Example pull request 1", "No pull requests.", "repository coverage may be incomplete"],
] as const)("%s stories", (view, populated, empty, partial) => {
  const stories = view === "fleet" ? FleetStories : view === "clock" ? ClockStories : PullsStories;
  const show = (
    name: "Populated" | "Empty" | "Loading" | "SourceError" | "Partial" | "LongContent",
  ) => render(<Screen {...stories.default.args} {...stories[name].args} />);
  test("populated", async () => {
    show("Populated");
    expect((await screen.findAllByText(populated, { exact: false })).length).toBeGreaterThan(0);
  });
  test("empty", async () => {
    show("Empty");
    expect((await screen.findAllByText(empty, { exact: false })).length).toBeGreaterThan(0);
  });
  test("loading", async () => {
    show("Loading");
    await act(async () => {});
    expect(screen.getAllByText("Loading...").length).toBeGreaterThan(0);
  });
  test("source error", async () => {
    show("SourceError");
    expect(
      (await screen.findAllByText("Example source unavailable", { exact: false })).length,
    ).toBeGreaterThan(0);
  });
  test("partial", async () => {
    show("Partial");
    expect((await screen.findAllByText(partial, { exact: false })).length).toBeGreaterThan(0);
    expect((await screen.findAllByText(populated, { exact: false })).length).toBeGreaterThan(0);
  });
  test("long", async () => {
    show("LongContent");
    const marker =
      view === "fleet"
        ? "Example long task 29"
        : view === "clock"
          ? "40 actions"
          : "Example pull request 100";
    if (view === "clock") {
      const triggers = within(await screen.findByRole("region", { name: "Recent triggers" }));
      fireEvent.click(await triggers.findByRole("button", { name: "Show 30 more" }));
      expect((await screen.findAllByText("schedule", { exact: false })).length).toBe(40);
    } else if (view === "prs") {
      fireEvent.click(await screen.findByText("Merged (90)"));
      expect(await screen.findByRole("link", { name: /Example pull request 100/ })).toBeTruthy();
    } else {
      if (view === "fleet") {
        fireEvent.click(await screen.findByRole("button", { name: /^Show \d+ more$/ }));
      }
      expect(await screen.findByText(marker, { exact: false })).toBeTruthy();
    }
  });
});

describe("usage stories", () => {
  test.each([
    [UsageStories.Populated, "Spores (implementation)"],
    [UsageStories.PartialCost, "tokens have no price."],
    [UsageStories.GroupsMissing, "Group split not available yet."],
    [UsageStories.NoCost, "Cost: no prices yet"],
    [UsageStories.Loading, "Loading..."],
    [UsageStories.SourceError, "Example source unavailable"],
    [UsageStories.PartialCoverage, "Format not readable yet"],
    [UsageStories.OneDay, "Tokens on the last day"],
    [UsageStories.NoFigures, "No figures for this period."],
    [UsageStories.ThirtyDays, "Tokens in 7 days"],
    [UsageStories.MissedDay, "Hatched days have no report or no figures."],
    [UsageStories.Stale, "Yesterday is not in the report yet. The newest day is Dec 29."],
    [UsageStories.Missing, "Slime Mold has no saved token report for the last 30 days."],
    [UsageStories.Paused, "Token reports are paused in Slime Mold."],
    [UsageStories.Unconfigured, "Token reports are not set up in Slime Mold."],
    [UsageStories.Unreadable, "Slime Mold cannot read its token report"],
    [UsageStories.Off, "Token usage is off"],
    [UsageStories.LimitsStale, "Stale"],
    [UsageStories.LimitsExpired, /expired, reset 3 h ago/],
    [UsageStories.LimitsUnknown, "Used share not known"],
    [UsageStories.LimitsNoData, "No data: Claude Code, Antigravity, Codex"],
    [UsageStories.LimitsSourceError, "Ringleader data unavailable"],
    [UsageStories.LimitsOff, "Limits are off"],
    [UsageStories.PaceStates, "set to slow by hand until"],
    [UsageStories.PaceWorkFailed, "93%"],
  ] as const)("renders %s", async (story, expected) => {
    render(<Screen {...UsageStories.default.args} {...story.args} />);
    expect((await screen.findAllByText(expected, { exact: false })).length).toBeGreaterThan(0);
  });
});
