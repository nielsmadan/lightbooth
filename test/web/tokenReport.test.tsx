// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { Screen } from "../../src/web/stories/Screen";
import type { UsageState } from "../../src/web/stories/usageFixtures";

afterEach(cleanup);

const show = async (usage: UsageState) => {
  render(<Screen view="usage" state="populated" usage={usage} />);
  await waitFor(() => expect(screen.queryByText("Loading...")).toBeNull());
  return within(screen.getByRole("region", { name: "Daily tokens" }));
};
const card = (name: string) => within(screen.getByRole("region", { name }));
const statValue = (label: string) => screen.getByText(label).previousElementSibling?.textContent;

describe("daily tokens", () => {
  test("starts with seven days and follows the period control", async () => {
    const tokens = await show("month");
    expect(tokens.getByRole("button", { name: "7 days" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(tokens.getAllByRole("button", { name: / tokens$/ })).toHaveLength(7);
    fireEvent.click(tokens.getByRole("button", { name: "30 days" }));
    expect(tokens.getAllByRole("button", { name: / tokens$/ })).toHaveLength(30);
    expect(screen.getByText("Tokens in 30 days")).toBeTruthy();
  });

  test("shows one day as one bar and offers no longer period", async () => {
    const tokens = await show("one-day");
    expect(tokens.getByRole("img", { name: /^Dec 31: [\d,]+ tokens$/ })).toBeTruthy();
    expect(tokens.queryByRole("button", { name: "7 days" })).toBeNull();
  });

  test("reads out the day under the pointer and moves with the arrow keys", async () => {
    const tokens = await show("ok");
    const day = (name: RegExp) => tokens.getByRole("button", { name });
    fireEvent.pointerEnter(day(/^Dec 27:/));
    expect(tokens.getByText(/^Dec 27:/, { selector: "p" })).toBeTruthy();
    day(/^Dec 27:/).focus();
    fireEvent.keyDown(day(/^Dec 27:/), { key: "ArrowRight" });
    expect(document.activeElement).toBe(day(/^Dec 28:/));
  });

  test("shows a stale report with its figures and a Stale pill", async () => {
    const tokens = await show("stale");
    expect(tokens.getByText("Stale")).toBeTruthy();
    expect(statValue("Tokens on 6 counted days")).toMatch(/B/);
  });

  test.each(["missing", "paused", "unconfigured", "unreadable", "source-error"] as const)(
    "shows no figures when the report is %s",
    async (usage) => {
      const tokens = await show(usage);
      expect(
        tokens.getByText(/^(Missing|Paused|Not set up|Unreadable|Slime Mold data unavailable)$/),
      ).toBeTruthy();
      expect(statValue("Tokens")).toBe("—Not known");
      expect(screen.queryByRole("region", { name: "By agent" })).toBeNull();
    },
  );
});

test("shows no zeros when the period has no figures", async () => {
  const tokens = await show("no-figures");
  expect(tokens.getByText("No figures for this period.")).toBeTruthy();
  expect(statValue("Tokens on the last day")).toBe("—Not known");
  expect(screen.getByRole("region", { name: "By agent" }).textContent).toMatch(
    /By agent —No figures for this period\./,
  );
  expect(card("By model").getByText("No figures for this period.")).toBeTruthy();
  expect(tokens.queryByText("Cache read", { selector: "span" })).toBeNull();
});

test("names the unattributed rest and the unknown model", async () => {
  await show("ok");
  const rest = card("By agent").getByText("Not attributed").closest("li");
  expect(rest?.textContent).toContain("matches to no single agent");
  expect(card("By model").getByText("Unknown model")).toBeTruthy();
});

test("says per harness what was not counted and how many sessions were left out", async () => {
  await show("one-day");
  const rows = card("Coverage")
    .getAllByRole("listitem")
    .map((row) => row.textContent);
  expect(rows).toEqual([
    "AntigravitySome replies have no figures",
    "Claude CodeComplete2 sessions left out",
    "CodexFormat not readable yet15 sessions left out",
    "PiCompletesome sessions left out",
  ]);
  cleanup();
  await show("partial");
  expect(card("Coverage").getByText("up to 15 sessions a day left out")).toBeTruthy();
  expect(card("Coverage").getAllByText("7 of 7 days affected")).toHaveLength(2);
});
