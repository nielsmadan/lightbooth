// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { fullTime, futureText } from "../../src/web/time";
import { When } from "../../src/web/When";

const NOW = Date.parse("2026-01-10T12:00:00Z");
afterEach(cleanup);

test.each([
  ["2026-01-10T09:00:00Z", undefined, /^read 3 h ago$/],
  ["2025-12-12T12:00:00Z", undefined, /^read \D*12\D*$/],
  ["2026-01-10T15:00:00Z", futureText, /^read in 3 h · /],
])("%s carries the full local time as its tooltip", (at, format, text) => {
  render(<When before="read " at={at} now={NOW} format={format} />);
  const time = screen.getByText(text);
  expect(time.title).toBe(fullTime(Date.parse(at)));
  expect(time.getAttribute("datetime")).toBe(new Date(at).toISOString());
});

test("an unknown time says so in the words of its place", () => {
  const { container } = render(<When before="last success " at={null} now={NOW} unknown="never" />);
  expect(container.textContent).toBe("last success never");
});
