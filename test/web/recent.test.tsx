// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { ChatMessage, RecentResponse } from "../../src/shared/api";
import { Recent, wholeRowsHeight } from "../../src/web/Recent";

const NOW = Date.parse("2026-01-01T12:00:00Z");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("a full feed is as high as the last messages that fit whole", () => {
  expect(wholeRowsHeight([0, 100, 200, 300], 400, 250)).toBe(200);
  expect(wholeRowsHeight([0, 100, 200, 300], 400, 300)).toBe(300);
});

test("a feed that fits, or whose last message alone is too high, keeps its height", () => {
  expect(wholeRowsHeight([0, 100], 200, 250)).toBeNull();
  expect(wholeRowsHeight([0, 100], 500, 250)).toBeNull();
});

const message = (seq: number): ChatMessage => ({
  id: `m${seq}`,
  seq,
  sender: "alpha",
  body: `message ${seq}`,
  createdAt: "2026-01-01T11:00:00Z",
  parentId: null,
  bodyTruncated: false,
});

const recent = (...seqs: number[]): RecentResponse => ({
  serverTime: "2026-01-01T12:00:00Z",
  clockWakes: null,
  group: {
    ok: true,
    data: { id: "g1", name: "crew", members: ["alpha"], messages: seqs.map(message) },
    fetchedAt: "2026-01-01T12:00:00Z",
    warnings: [],
    stale: null,
  },
});

function showFeed() {
  // Like the browser, report once after observing starts; the list keeps its height throughout.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(readonly report: () => void) {}
      observe() {
        this.report();
      }
      disconnect() {}
    },
  );
  const { container, rerender } = render(<Recent recent={recent(1, 2)} now={NOW} />);
  const feed = container.querySelector(".ui-scroll") as HTMLElement;
  Object.defineProperties(feed, { scrollHeight: { value: 900 }, clientHeight: { value: 300 } });
  const scrollTo = (top: number) => {
    feed.scrollTop = top;
    fireEvent.scroll(feed);
  };
  return { feed, scrollTo, arrive: () => rerender(<Recent recent={recent(2, 3)} now={NOW} />) };
}

test("the feed goes to a new message that leaves its height as it was", () => {
  const { feed, arrive } = showFeed();
  feed.scrollTop = 500;
  arrive();
  expect(feed.scrollTop).toBe(900);
});

test("the feed stays where the reader scrolled up to", () => {
  const { feed, scrollTo, arrive } = showFeed();
  scrollTo(600);
  scrollTo(200);
  arrive();
  expect(feed.scrollTop).toBe(200);
});
