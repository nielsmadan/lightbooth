// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import type { Sourced } from "../../src/shared/api";
import { Part } from "../../src/web/Part";

afterEach(cleanup);

const NOW = Date.parse("2026-01-01T12:00:00Z");

const ok = (data: string): Extract<Sourced<string>, { ok: true }> => ({
  ok: true,
  data,
  fetchedAt: "2026-01-01T11:59:00Z",
  warnings: [],
  stale: null,
});

const renderPart = (part: Sourced<string>) =>
  render(
    <Part part={part} now={NOW}>
      {(data) => <span>data: {data}</span>}
    </Part>,
  );

describe("Part", () => {
  test("renders its children with the data of an ok part", () => {
    renderPart(ok("hello"));
    expect(screen.getByText("data: hello")).toBeTruthy();
  });

  test("renders the failing command and message for an error part", () => {
    renderPart({
      ok: false,
      error: { source: "bellhop", command: "bellhop agents", message: "boom" },
      fetchedAt: "2026-01-01T12:00:00Z",
      warnings: [],
    });
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("Bellhop data unavailable")).toBeTruthy();
    expect(within(alert).getByText("bellhop agents")).toBeTruthy();
    expect(within(alert).getByText("boom")).toBeTruthy();
  });

  test("renders the stale note above the last data", () => {
    renderPart({
      ...ok("hello"),
      stale: { source: "callboard", command: "callboard history", message: "timed out" },
    });
    expect(screen.getByText("Callboard data stale since 1 min ago")).toBeTruthy();
    expect(screen.getByText("callboard history")).toBeTruthy();
    expect(screen.getByText("timed out")).toBeTruthy();
    expect(screen.getByText("data: hello")).toBeTruthy();
  });

  test("renders warnings in order for ok and error parts", () => {
    renderPart({ ...ok("hello"), warnings: ["first", "second"] });
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "first",
      "second",
    ]);
    cleanup();
    renderPart({
      ok: false,
      error: { source: "ringleader", command: "rl usage", message: "boom" },
      fetchedAt: "2026-01-01T12:00:00Z",
      warnings: ["partial home"],
    });
    expect(screen.getByRole("listitem").textContent).toBe("partial home");
  });
});
