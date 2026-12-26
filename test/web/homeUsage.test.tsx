// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { AppScreen } from "../../src/web/App";
import { fixtureClient } from "../../src/web/stories/fixtures";

afterEach(cleanup);

test("dates the last day when the saved report could not be read again", async () => {
  const client = fixtureClient("populated");
  const usage = await client.usage(new AbortController().signal);
  if (usage.off || !usage.report.ok) throw new Error("expected a report");
  const stale = { source: "slimemold" as const, command: "example-read", message: "timed out" };
  const answer = { ...usage, report: { ...usage.report, stale } };
  render(<AppScreen client={{ ...client, usage: async () => answer }} view="home" localNow={0} />);
  expect(await screen.findByText(/^Dec 31: .* · may be out of date$/)).toBeTruthy();
});
