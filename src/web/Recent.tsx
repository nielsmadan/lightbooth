import { useLayoutEffect, useMemo, useRef } from "react";
import type { ChatMessage, ClockWake, RecentResponse } from "../shared/api";
import { Part } from "./Part";
import { ago, clockTime } from "./time";

function Wakes({ wakes }: { wakes: ClockWake[] }) {
  if (wakes.length === 0) return <p className="muted">No clock wakes.</p>;
  const bySteward = new Map<string, ClockWake[]>();
  for (const w of wakes) {
    const group = bySteward.get(w.steward) ?? [];
    group.push(w);
    bySteward.set(w.steward, group);
  }
  return (
    <>
      {[...bySteward].map(([name, group]) => (
        <div key={name} className="wakes">
          <h4>{name}</h4>
          <ul>
            {group.map((w) => (
              <li key={w.messageId}>
                <time dateTime={w.at}>{clockTime(w.at)}</time> <span>{w.body}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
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
      className="feed"
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight <= AT_BOTTOM_PX;
      }}
    >
      <ul className="messages">
        {messages.map((m) => (
          <li key={m.id}>
            <div>
              <strong>{m.sender}</strong> <span className="muted">{ago(m.createdAt, now)}</span>
            </div>
            <div className="body">
              {m.body}
              {m.bodyTruncated ? <span className="muted"> (truncated)</span> : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function GroupFeed({ group, now }: { group: ChatMessage[]; now: number }) {
  const messages = useMemo(() => [...group].sort((a, b) => a.seq - b.seq), [group]);
  if (messages.length === 0) return <p className="muted">No messages.</p>;
  return <Feed messages={messages} now={now} />;
}

export function Recent({ recent, now }: { recent: RecentResponse; now: number }) {
  return (
    <section className="recent" aria-labelledby="recent-h">
      <h2 id="recent-h">Recently</h2>
      {recent.clockWakes ? (
        <>
          <h3>Clock wakes</h3>
          <Part part={recent.clockWakes} now={now}>
            {(wakes) => <Wakes wakes={wakes} />}
          </Part>
        </>
      ) : null}
      <h3>Group messages</h3>
      <Part part={recent.group} now={now}>
        {(group) => <GroupFeed group={group.messages} now={now} />}
      </Part>
    </section>
  );
}
