import { useEffect, useMemo, useState } from "react";
import { AppScreen, type View, viewOf } from "../App";
import { fixtureClient } from "./fixtures";

type State = Parameters<typeof fixtureClient>[0];

// The poller clamps elapsed time to zero, leaving fixture server time fixed.
const previewNow = 0;

function ScreenInstance({ view, state }: { view: View; state: State }) {
  const client = useMemo(() => fixtureClient(state), [state]);
  const [currentView, setCurrentView] = useState(view);
  useEffect(() => {
    const hash = view === "fleet" ? "" : `#${view === "prs" ? "prs" : "clock"}`;
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}${hash}`,
    );
    const onHash = () => setCurrentView(viewOf(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [view]);
  return <AppScreen client={client} view={currentView} localNow={previewNow} />;
}

export function Screen({ view, state }: { view: View; state: State }) {
  return <ScreenInstance key={`${view}-${state}`} view={view} state={state} />;
}
