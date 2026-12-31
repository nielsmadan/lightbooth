// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import type { ModelProfile, ModelsSnapshot } from "../../src/shared/api";
import { taskDollars } from "../../src/web/amounts";
import { Models } from "../../src/web/Models";
import { beatenText, modelTable, webUrl } from "../../src/web/modelsData";
import { type ModelsState, modelsFor } from "../../src/web/stories/modelsFixtures";

const TIME = "2026-01-01T12:00:00Z";
const NOW = Date.parse(TIME);

afterEach(cleanup);

const show = (state: ModelsState) =>
  render(<Models models={modelsFor(state, TIME, NOW / 1000)} now={NOW} />);

const showSnapshot = (over: Partial<ModelsSnapshot>) => {
  const response = modelsFor("populated", TIME, NOW / 1000);
  if (response.off || !response.models.ok) throw new Error("expected ok fixture");
  const data = { ...response.models.data, ...over };
  render(<Models models={{ ...response, models: { ...response.models, data } }} now={NOW} />);
};

const profile = (over: Partial<ModelProfile> = {}): ModelProfile => ({
  profile: "example-low",
  level: "low",
  provider: "alpha",
  model: "example-model-1",
  effort: "medium",
  score: 41.5,
  costPerTaskUsd: 0.12,
  beatenBy: null,
  ...over,
});

const cell = (level: string, provider: string): HTMLElement => {
  const table = screen.getByRole("table");
  const column = within(table)
    .getAllByRole("columnheader")
    .findIndex((header) => header.textContent === provider);
  const row = within(table).getByRole("rowheader", { name: level }).closest("tr");
  const found = row?.children[column];
  if (!(found instanceof HTMLElement)) throw new Error(`no cell ${level} / ${provider}`);
  return found;
};

const facts = (box: HTMLElement) =>
  [...box.querySelectorAll("dl > div")].map((row) =>
    [...row.children].map((part) => part.textContent).join(": "),
  );

describe("modelTable", () => {
  test("puts the provider that serves the most levels first, others by first appearance", () => {
    const table = modelTable([
      profile({ level: "tiny", provider: "gamma", profile: "one" }),
      profile({ level: "tiny", provider: "gamma", profile: "two" }),
      profile({ level: "low", provider: "beta" }),
      profile({ level: "low", provider: "alpha" }),
      profile({ level: "mid", provider: "alpha" }),
    ]);
    expect(table.providers).toEqual(["alpha", "gamma", "beta"]);
  });

  test("orders levels by first appearance and leaves out profiles on no level", () => {
    const table = modelTable([
      profile({ level: "zeta", provider: "gamma" }),
      profile({ level: null, provider: null }),
      profile({ level: "low", provider: "alpha" }),
      profile({ level: "zeta", provider: "alpha", profile: "one" }),
      profile({ level: "zeta", provider: "alpha", profile: "two" }),
    ]);
    expect(table.providers).toEqual(["alpha", "gamma"]);
    expect(
      table.rows.map((row) => [row.level, ...row.cells.map((c) => c.profiles.length)]),
    ).toEqual([
      ["zeta", 2, 1],
      ["low", 1, 0],
    ]);
  });
});

describe("beatenText", () => {
  test("names the model and both differences", () => {
    const better = { model: "example-model-2", effort: "low", score: 44, costPerTaskUsd: 0.09 };
    expect(beatenText(profile(), better)).toBe(
      "Beaten by example-model-2 at low effort: score 44 (2.5 higher), cost $0.09 ($0.03 less)",
    );
  });

  test("gives no difference for a missing value and says when one is the same", () => {
    const better = { model: "example-model-2", effort: null, score: null, costPerTaskUsd: 0.12 };
    expect(beatenText(profile(), better)).toBe(
      "Beaten by example-model-2: score no value, cost $0.12 (the same)",
    );
  });
});

test.each([
  [0, "$0"],
  [0.00004, "<$0.0001"],
  [0.0042, "$0.0042"],
  [0.5, "$0.50"],
  [2.756, "$2.76"],
])("a task cost of %s reads %s", (value, text) => {
  expect(taskDollars(value)).toBe(text);
});

test("only web addresses become links", () => {
  expect(webUrl("https://example.com/")).toBe("https://example.com/");
  expect(webUrl("javascript:alert(1)")).toBeNull();
});

describe("Models view", () => {
  test("shows a real 0, a missing value and an empty cell differently", () => {
    show("populated");
    expect(facts(cell("tiny", "gamma"))).toEqual([
      "Effort: no value",
      "Score: 12",
      "Cost per task: $0",
    ]);
    expect(facts(cell("mid", "gamma"))).toEqual([
      "Effort: high",
      "Score: no value",
      "Cost per task: no value",
    ]);
    expect(cell("tiny", "alpha").textContent).toBe("No model");
  });

  test("shows both models of one cell and marks the beaten one in words", () => {
    show("populated");
    const names = [...cell("mid", "alpha").querySelectorAll(".ui-models-name")];
    expect(names.map((name) => name.textContent)).toEqual(["example-middle-1", "example-middle-2"]);
    expect(cell("low", "beta").textContent).toContain(
      "Beaten by example-swift-2 at low effort: score 26.5 (6.5 higher), cost $0.07 ($0.04 less)",
    );
  });

  test("names the source with its link, the date and what the cost is", () => {
    show("populated");
    expect(screen.getByRole("link", { name: "Example Index" }).getAttribute("href")).toBe(
      "https://example.com/",
    );
    expect(screen.getByText(/^Date of the values: .* · 5 h ago$/)).toBeTruthy();
    expect(screen.getByText(/API price of one benchmark task/)).toBeTruthy();
  });

  test("shows the problem beside old values and their date", () => {
    show("old");
    expect(screen.getByText(/The last fetch failed/)).toBeTruthy();
    expect(screen.getByText(/^Date of the values: .* · 9 d ago$/)).toBeTruthy();
    expect(facts(cell("low", "alpha"))).toContain("Score: 21.5");
  });

  test.each([
    ["no-key", /No key for the source is configured/],
    ["unread", /Nothing has been fetched from the source yet/],
  ] as const)("%s says so and still shows the table without values", (state, text) => {
    show(state);
    expect(screen.getByText(text)).toBeTruthy();
    expect(facts(cell("high", "alpha"))).toEqual([
      "Effort: high",
      "Score: no value",
      "Cost per task: no value",
    ]);
    expect(screen.getByText("Date of the values: no value", { exact: false })).toBeTruthy();
  });

  test("an unknown status is named beside the table and is no error", () => {
    show("unknown-status");
    expect(screen.getByText(/does not know: example-status/)).toBeTruthy();
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a missing source and version read as no value", () => {
    showSnapshot({ source: null, indexVersion: null });
    expect(screen.getByText(/Source: no value · Index version: no value/)).toBeTruthy();
  });

  test.each([
    ["no-profiles", "No model is set for any level."],
    ["off", /Models view is off\. Set \[models\] enabled = true/],
    ["source-error", "slimemold models --json"],
  ] as const)("%s explains itself", (state, text) => {
    show(state);
    expect(screen.getByText(text)).toBeTruthy();
  });
});
