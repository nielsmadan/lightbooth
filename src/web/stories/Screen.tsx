import { useEffect, useMemo, useState } from "react";
import { AppScreen, type View, viewOf } from "../App";
import { fixtureClient, type LimitsState } from "./fixtures";

type State = Parameters<typeof fixtureClient>[0];

// The poller clamps elapsed time to zero, leaving fixture server time fixed.
const previewNow = 0;

interface ScreenProps {
  view: View;
  state: State;
  limits?: LimitsState;
}

function ScreenInstance({ view, state, limits }: ScreenProps) {
  const client = useMemo(() => fixtureClient(state, limits), [state, limits]);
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
  return <AppScreen client={client} view={currentView} localNow={previewNow} />;
}

export function Screen(props: ScreenProps) {
  return <ScreenInstance key={`${props.view}-${props.state}-${props.limits}`} {...props} />;
}
