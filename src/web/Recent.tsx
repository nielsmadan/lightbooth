import { useLayoutEffect, useMemo, useRef } from "react";
import type { ChatMessage, ClockWake, RecentResponse } from "../shared/api";
import { MessageText } from "./MessageText";
import { Part } from "./Part";
import { Card, Clamp, EmptyState, Row, RowList } from "./ui";
import { When } from "./When";

function Wakes({ wakes, now }: { wakes: ClockWake[]; now: number }) {
  if (wakes.length === 0) return <EmptyState tick={false}>No clock wakes.</EmptyState>;
  const stewards = [...new Set(wakes.map((wake) => wake.steward))];
  return (
    <RowList limit={6}>
      {stewards.flatMap((name) =>
        wakes
          .filter((wake) => wake.steward === name)
          .map((wake) => (
            <Row
              key={wake.messageId}
              icon="wake"
              title={name}
              age={<When at={wake.at} now={now} />}
              extra={
                <Clamp lines={3}>
                  <MessageText text={wake.body} />
                </Clamp>
              }
            />
          )),
      )}
    </RowList>
  );
}

const AT_BOTTOM_PX = 24;

// The height that shows only whole rows at the end of the list, or null when all of it fits.
export function wholeRowsHeight(tops: number[], total: number, room: number): number | null {
  if (total <= room) return null;
  const first = tops.find((top) => total - top <= room);
  return first === undefined ? null : Math.floor(total - first);
}

function showNewest(box: HTMLElement) {
  box.style.maxHeight = "";
  const start = box.getBoundingClientRect().top - box.scrollTop;
  const tops = [...box.querySelectorAll("li")].map(
    (row) => row.getBoundingClientRect().top - start,
  );
  const height = wholeRowsHeight(tops, box.scrollHeight, box.clientHeight);
  if (height !== null) box.style.maxHeight = `${height}px`;
  box.scrollTop = box.scrollHeight;
}

function Feed({ messages, now }: { messages: ChatMessage[]; now: number }) {
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const lastTop = useRef(0);

  // An observer reports once when it starts, which covers messages that leave the height as it was.
  // biome-ignore lint/correctness/useExhaustiveDependencies: observe again when messages change
  useLayoutEffect(() => {
    const el = box.current;
    const list = el?.firstElementChild;
    if (!el || !list || typeof ResizeObserver === "undefined") return;
    const show = () => {
      if (pinned.current && !el.querySelector("[data-open]")) showNewest(el);
    };
    const resized = new ResizeObserver(show);
    resized.observe(list);
    window.addEventListener("resize", show);
    return () => {
      resized.disconnect();
      window.removeEventListener("resize", show);
    };
  }, [messages]);

  return (
    <div
      className="ui-scroll"
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        // Rows that grow also leave the bottom behind; only a move up is the reader's.
        if (el.scrollHeight - el.scrollTop - el.clientHeight <= AT_BOTTOM_PX) pinned.current = true;
        else if (el.scrollTop < lastTop.current) pinned.current = false;
        lastTop.current = el.scrollTop;
      }}
    >
      <RowList>
        {messages.map((message) => (
          <Row
            key={message.id}
            icon="message"
            title={message.sender}
            age={<When at={message.createdAt} now={now} />}
            extra={
              <Clamp lines={3}>
                <MessageText text={message.body} />
                {message.bodyTruncated ? <span> (truncated)</span> : null}
              </Clamp>
            }
          />
        ))}
      </RowList>
    </div>
  );
}

function GroupFeed({ group, now }: { group: ChatMessage[]; now: number }) {
  const messages = useMemo(() => [...group].sort((a, b) => a.seq - b.seq), [group]);
  if (messages.length === 0) return <EmptyState tick={false}>No messages.</EmptyState>;
  return <Feed messages={messages} now={now} />;
}

export function Recent({ recent, now }: { recent: RecentResponse; now: number }) {
  return (
    <>
      {recent.clockWakes ? (
        <Card title="Clock wakes" icon="wake" domain="clock">
          <Part part={recent.clockWakes} now={now}>
            {(wakes) => <Wakes wakes={wakes} now={now} />}
          </Part>
        </Card>
      ) : null}
      {recent.group ? (
        <Card title="Group messages" icon="message" domain="fleet">
          <Part part={recent.group} now={now}>
            {(group) => <GroupFeed group={group.messages} now={now} />}
          </Part>
        </Card>
      ) : null}
    </>
  );
}
