import { useEffect, useMemo, useState } from "react";
import { AppScreen, type View, viewOf } from "../App";
import { fixtureClient, type LimitsState } from "./fixtures";
import type { StandardsState } from "./standardsFixtures";
import type { UsageState } from "./usageFixtures";

type State = Parameters<typeof fixtureClient>[0];

// The poller clamps elapsed time to zero, leaving fixture server time fixed.
const previewNow = 0;

interface ScreenProps {
  view: View;
  state: State;
  limits?: LimitsState;
  usage?: UsageState;
  standards?: StandardsState;
  standardsKinds?: readonly string[];
}

function ScreenInstance({ view, state, limits, usage, standards, standardsKinds }: ScreenProps) {
  const client = useMemo(
    () => fixtureClient(state, limits, usage, standards),
    [state, limits, usage, standards],
  );
  const [currentView, setCurrentView] = useState(view);
  useEffect(() => {
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}#${view}`,
    );
    const onHash = () => setCurrentView(viewOf(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [view]);
  return (
    <AppScreen
      client={client}
      view={currentView}
      localNow={previewNow}
      standardsKinds={standardsKinds}
    />
  );
}

export function Screen(props: ScreenProps) {
  return (
    <ScreenInstance
      key={`${props.view}-${props.state}-${props.limits}-${props.usage}-${props.standards}-${props.standardsKinds?.join(",") ?? ""}`}
      {...props}
    />
  );
}
