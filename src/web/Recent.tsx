import { useLayoutEffect, useMemo, useRef } from "react";
import type { ChatMessage, ClockWake, RecentResponse } from "../shared/api";
import { MessageText } from "./MessageText";
import { Part } from "./Part";
import { ago, clockTime } from "./time";
import { Card, EmptyState, Row, RowList } from "./ui";

function Wakes({ wakes }: { wakes: ClockWake[] }) {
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
              title={name}
              age={clockTime(wake.at)}
              extra={<MessageText text={wake.body} />}
            />
          )),
      )}
    </RowList>
  );
}

const AT_BOTTOM_PX = 24;

function Feed({ messages, now }: { messages: ChatMessage[]; now: number }) {
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-pin to the bottom when messages change
  useLayoutEffect(() => {
    const el = box.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  return (
    <div
      className="ui-scroll"
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight <= AT_BOTTOM_PX;
      }}
    >
      <RowList>
        {messages.map((message) => (
          <Row
            key={message.id}
            title={message.sender}
            age={ago(message.createdAt, now)}
            extra={
              <>
                <MessageText text={message.body} />
                {message.bodyTruncated ? <span> (truncated)</span> : null}
              </>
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
        <Card title="Clock wakes">
          <Part part={recent.clockWakes} now={now}>
            {(wakes) => <Wakes wakes={wakes} />}
          </Part>
        </Card>
      ) : null}
      <Card title="Group messages">
        <Part part={recent.group} now={now}>
          {(group) => <GroupFeed group={group.messages} now={now} />}
        </Part>
      </Card>
    </>
  );
}
