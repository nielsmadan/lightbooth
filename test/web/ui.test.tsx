// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AppScreen, viewOf } from "../../src/web/App";
import { fixtureClient } from "../../src/web/stories/fixtures";
import {
  AppBar,
  Card,
  Clamp,
  Disclosure,
  Freshness,
  Pill,
  Row,
  RowList,
  SourceError,
  Stat,
} from "../../src/web/ui";
import { applyTheme, readTheme } from "../../src/web/ui/theme";

const NOW = Date.parse("2026-01-01T12:00:00Z");

beforeEach(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  applyTheme("system");
});

const showApp = () =>
  render(<AppScreen client={fixtureClient("populated")} view="status" localNow={0} />);

describe("row list", () => {
  const list = (rows: number) => (
    <RowList limit={2}>
      {Array.from({ length: rows }, (_, index) => `row ${index + 1}`).map((title) => (
        <Row key={title} title={title} />
      ))}
    </RowList>
  );
  const titles = () =>
    [...document.querySelectorAll(".ui-row-title")].map((title) => title.textContent);

  test("holds rows over the limit back until asked, and says how many", () => {
    render(list(5));
    expect(titles()).toEqual(["row 1", "row 2"]);
    fireEvent.click(screen.getByRole("button", { name: "Show 3 more" }));
    expect(titles()).toEqual(["row 1", "row 2", "row 3", "row 4", "row 5"]);
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(titles()).toEqual(["row 1", "row 2"]);
  });

  test("shows a list at the limit whole, without a button", () => {
    render(list(2));
    expect(titles()).toEqual(["row 1", "row 2"]);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("long text", () => {
  const overflowing = (cut: boolean) => {
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      get: () => (cut ? 90 : 36),
    });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      get: () => 36,
    });
  };
  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
    Reflect.deleteProperty(HTMLElement.prototype, "clientHeight");
  });

  test("in a row title keeps the link apart from the button and is whole in the tooltip", () => {
    overflowing(true);
    render(<Row title="Example long title" href="https://example.com/item" />);
    const link = screen.getByRole("link", { name: "Example long title" });
    expect(link.querySelector("svg")).toBeTruthy();
    expect(screen.getByTitle("Example long title").style.getPropertyValue("--lines")).toBe("3");
    const more = screen.getByRole("button", { name: "Show more" });
    expect(link.contains(more)).toBe(false);
    fireEvent.click(more);
    expect(screen.getByTitle("Example long title").dataset.open).toBe("true");
  });

  test("in the title of an expandable row opens without opening the row", () => {
    overflowing(true);
    render(<Row title="Example long title" details="body" />);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(screen.getByText("body").closest("details")?.open).toBe(false);
  });

  test("that is cut off opens and closes on request", () => {
    overflowing(true);
    render(<Clamp>Example long reason</Clamp>);
    const text = screen.getByText("Example long reason");
    expect(text.dataset.open).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Show more", expanded: false }));
    expect(text.dataset.open).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Show less", expanded: true }));
    expect(text.dataset.open).toBeUndefined();
  });

  test("that fits has no button", () => {
    overflowing(false);
    render(<Clamp>Example short reason</Clamp>);
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("in a row that expands does not fold or unfold the row", () => {
    overflowing(true);
    render(<Row title="Example row" extra="Example long reason" details="Example details" />);
    fireEvent.click(screen.getAllByRole("button", { name: "Show more" })[1] as HTMLElement);
    expect(screen.getByText("Example details").closest("details")?.open).toBe(false);
  });
});

test("a pill shows its state with an icon as well as a colour", () => {
  render(
    <>
      <Pill tone="bad">Failing</Pill>
      <Pill tone="warn" icon="running">
        Running
      </Pill>
      <Pill>Quiet</Pill>
    </>,
  );
  const icon = (text: string) => screen.getByText(text).querySelector("svg")?.dataset.icon;
  expect(["Failing", "Running", "Quiet"].map(icon)).toEqual(["x", "running", undefined]);
});

describe("app shell", () => {
  test("lists the tabs in order and marks the current one", async () => {
    showApp();
    const links = await screen.findAllByRole("link", {
      name: /^(Todo|Status|PRs|Fleet|Clock|Usage)( |$)/,
    });
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "#todo",
      "#status",
      "#prs",
      "#fleet",
      "#clock",
      "#usage",
    ]);
    expect(links.map((link) => link.getAttribute("aria-current"))).toEqual([
      null,
      "page",
      null,
      null,
      null,
      null,
    ]);
  });

  test("routes each tab's hash and falls back to Home", () => {
    expect(["#fleet", "#prs", "", "#example"].map(viewOf)).toEqual([
      "fleet",
      "prs",
      "home",
      "home",
    ]);
  });

  test("shows the current view's freshness once its data arrives", async () => {
    showApp();
    expect(await within(screen.getByRole("banner")).findByText("updated 0s ago")).toBeTruthy();
  });

  test("drops the previous view's freshness until the next view has data", async () => {
    const client = fixtureClient("populated");
    const { rerender } = render(<AppScreen client={client} view="status" localNow={0} />);
    await within(screen.getByRole("banner")).findByText(/^updated/);
    client.pulls = () => new Promise(() => {});
    rerender(<AppScreen client={client} view="prs" localNow={0} />);
    expect(within(screen.getByRole("banner")).queryByText(/^updated/)).toBeNull();
  });

  test("cycles the theme, applies it and remembers it", async () => {
    showApp();
    fireEvent.click(screen.getByRole("button", { name: "Theme: system. Switch to light" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    fireEvent.click(screen.getByRole("button", { name: "Theme: light. Switch to dark" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(readTheme()).toBe("dark");
    fireEvent.click(screen.getByRole("button", { name: "Theme: dark. Switch to system" }));
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    await within(screen.getByRole("banner")).findByText(/^updated/);
  });

  test("still switches the theme when storage is blocked", async () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    showApp();
    fireEvent.click(screen.getByRole("button", { name: "Theme: system. Switch to light" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    await within(screen.getByRole("banner")).findByText(/^updated/);
  });
});

test("a tab shows what waits, nothing for zero and a dash when unknown", () => {
  render(
    <AppBar
      tabs={[
        { id: "todo", label: "Todo", count: 3 },
        { id: "prs", label: "PRs", count: 0 },
        { id: "status", label: "Status", count: null },
      ]}
      current="todo"
      theme="system"
      onTheme={() => {}}
    />,
  );
  expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual([
    "Todo3 waiting for you",
    "PRs",
    "Status— unknown",
  ]);
});

test("freshness turns to a warning after twice the poll interval", () => {
  const { rerender } = render(
    <Freshness receivedAt={NOW - 60_000} intervalMs={30_000} now={NOW} />,
  );
  expect(
    screen.getByText("updated 1 min ago").closest<HTMLElement>(".ui-freshness")?.dataset.tone,
  ).toBeUndefined();
  rerender(<Freshness receivedAt={NOW - 61_000} intervalMs={30_000} now={NOW} />);
  expect(
    screen.getByText("updated 1 min ago").closest<HTMLElement>(".ui-freshness")?.dataset.tone,
  ).toBe("warn");
});

test("an unknown stat or count reads as unknown and zero stays zero", () => {
  render(
    <>
      <Stat value={null} label="Blocked" unknownHint="Tasks unreadable" />
      <Stat value={0} label="Waiting" />
      <Card title="Tasks" icon="task" count={null}>
        body
      </Card>
    </>,
  );
  expect(screen.getByTitle("Tasks unreadable").textContent).toBe("—Tasks unreadable");
  expect(screen.getByText("Waiting").previousElementSibling?.textContent).toBe("0");
  expect(screen.getByRole("heading", { name: "Tasks —" })).toBeTruthy();
});

test("a source error folds the raw message", () => {
  render(<SourceError source="Slime Mold" command="example-read" message="exit 1" />);
  expect(screen.getByRole("alert").textContent).toContain("Slime Mold data unavailable");
  const details = screen.getByText("exit 1").closest("details");
  expect(details?.open).toBe(false);
  fireEvent.click(screen.getByText("Error details"));
  expect(details?.open).toBe(true);
});

test("a locked disclosure stays open", async () => {
  render(
    <Disclosure summary="Repositories" locked>
      body
    </Disclosure>,
  );
  const details = screen.getByText("body").closest("details");
  fireEvent.click(screen.getByText("Repositories"));
  await vi.waitFor(() => expect(details?.open).toBe(true));
});

test("a row skips empty meta and opens outside links in a new tab", () => {
  const { container } = render(
    <ul>
      <Row title="Outside" href="https://example.com/a" meta={["one", null, "", false, "two"]} />
      <Row title="Inside" href="#prs" />
    </ul>,
  );
  expect(
    [...container.querySelectorAll(".ui-row-meta > span")].map((item) => item.textContent),
  ).toEqual(["one", "two"]);
  expect(screen.getByRole("link", { name: "Outside" }).getAttribute("target")).toBe("_blank");
  expect(screen.getByRole("link", { name: "Inside" }).getAttribute("target")).toBeNull();
});

test("the current tab is scrolled back into view when a badge moves it", () => {
  const scrolled: (string | null)[] = [];
  Element.prototype.scrollIntoView = function scrollIntoView() {
    scrolled.push(this.textContent);
  };
  const bar = (count?: number) => (
    <AppBar
      tabs={[
        { id: "todo", label: "Todo", count },
        { id: "usage", label: "Usage" },
      ]}
      current="usage"
      theme="system"
      onTheme={() => undefined}
    />
  );
  try {
    const { rerender } = render(bar());
    rerender(bar(3));
    expect(scrolled).toEqual(["Usage", "Usage"]);
  } finally {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  }
});

test("the tab strip marks the sides that hold more tabs", () => {
  const sizes = { scrollWidth: 500, clientWidth: 300 };
  for (const [name, size] of Object.entries(sizes)) {
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => size });
  }
  try {
    render(<AppBar tabs={[]} current="home" theme="system" onTheme={() => undefined} />);
    const tabs = screen.getByRole("navigation", { name: "Views" });
    const sides = () => [tabs.hasAttribute("data-more-start"), tabs.hasAttribute("data-more-end")];
    expect(sides()).toEqual([false, true]);
    tabs.scrollLeft = 100;
    fireEvent.scroll(tabs);
    expect(sides()).toEqual([true, true]);
    tabs.scrollLeft = 200;
    fireEvent.scroll(tabs);
    expect(sides()).toEqual([true, false]);
  } finally {
    for (const name of Object.keys(sizes)) Reflect.deleteProperty(HTMLElement.prototype, name);
  }
});

test("the current tab is scrolled back into view when the strip changes width", () => {
  const scrolled: (string | null)[] = [];
  const resizes: (() => void)[] = [];
  Element.prototype.scrollIntoView = function scrollIntoView() {
    scrolled.push(this.textContent);
  };
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(resized: () => void) {
        resizes.push(resized);
      }
      observe() {}
      disconnect() {}
    },
  );
  const bar = () => (
    <AppBar
      tabs={[{ id: "usage", label: "Usage" }]}
      current="usage"
      theme="system"
      onTheme={() => undefined}
    />
  );
  try {
    const { rerender } = render(bar());
    rerender(bar());
    scrolled.length = 0;
    for (const resize of resizes) resize();
    expect(scrolled).toEqual(["Usage"]);
  } finally {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  }
});
