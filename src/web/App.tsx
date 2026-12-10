import { useEffect, useMemo, useState } from "react";
import { Alive } from "./Alive";
import { createClient, describeError } from "./api";
import { Recent } from "./Recent";
import { Tokens } from "./Tokens";
import { ago, serverNow } from "./time";
import { type PollState, usePoll } from "./usePoll";

const FLEET_MS = 10_000;
const RECENT_MS = 30_000;
const USAGE_MS = 300_000;
const TICK_MS = 5000;

function nowOf<T extends { serverTime: string }>(state: PollState<T>, localNow: number): number {
  return state.data && state.receivedAt !== null
    ? serverNow(state.data.serverTime, state.receivedAt, localNow)
    : localNow;
}

function Banner({ errors, localNow }: { errors: PollState<unknown>[]; localNow: number }) {
  const failed = errors.find((s) => s.error);
  if (!failed) return null;
  const { receivedAt } = failed;
  return (
    <div className="banner">
      <span role="alert">{describeError(failed.error)}</span>
      {receivedAt !== null
        ? ` (showing data from ${ago(new Date(receivedAt).toISOString(), localNow)})`
        : ""}
    </div>
  );
}

export function App({ baseUrl = "" }: { baseUrl?: string }) {
  const client = useMemo(() => createClient(baseUrl), [baseUrl]);
  const fleet = usePoll(client.fleet, FLEET_MS);
  const recent = usePoll(client.recent, RECENT_MS);
  const usage = usePoll(client.usage, USAGE_MS);
  const [localNow, setLocalNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = () => {
      if (!document.hidden) setLocalNow(Date.now());
    };
    const id = setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  return (
    <div className="page">
      <header className="top">
        <h1>Lightbooth</h1>
      </header>
      <Banner errors={[fleet, recent, usage]} localNow={localNow} />
      <main className="layout">
        {fleet.data ? (
          <Alive fleet={fleet.data} now={nowOf(fleet, localNow)} />
        ) : (
          <Loading name="Alive" area="alive" />
        )}
        {recent.data ? (
          <Recent recent={recent.data} now={nowOf(recent, localNow)} />
        ) : (
          <Loading name="Recently" area="recent" />
        )}
        {usage.data ? (
          <Tokens usage={usage.data} now={nowOf(usage, localNow)} />
        ) : (
          <Loading name="Tokens" area="tokens" />
        )}
      </main>
    </div>
  );
}

function Loading({ name, area }: { name: string; area: string }) {
  return (
    <section className={area} aria-labelledby={`${area}-h`}>
      <h2 id={`${area}-h`}>{name}</h2>
      <p className="muted">Loading...</p>
    </section>
  );
}
