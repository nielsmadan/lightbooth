import { useEffect, useMemo, useState } from "react";
import { AppScreen, projectOf, type View, viewOf } from "../App";
import { fixtureClient, type LimitsState, type PaceState } from "./fixtures";
import type { ModelsState } from "./modelsFixtures";
import type { StandardsState } from "./standardsFixtures";
import type { UsageState } from "./usageFixtures";

type State = Parameters<typeof fixtureClient>[0];

// The poller clamps elapsed time to zero, leaving fixture server time fixed.
const previewNow = 0;

interface ScreenProps {
  view: View;
  project?: string | null;
  state: State;
  limits?: LimitsState;
  usage?: UsageState;
  standards?: StandardsState;
  standardsKinds?: readonly string[];
  pace?: PaceState;
  models?: ModelsState;
}

function ScreenInstance({
  view,
  project = null,
  state,
  limits,
  usage,
  standards,
  standardsKinds,
  pace,
  models,
}: ScreenProps) {
  const client = useMemo(
    () => fixtureClient(state, limits, usage, standards, pace, models),
    [state, limits, usage, standards, pace, models],
  );
  const [route, setRoute] = useState({ view, project });
  useEffect(() => {
    const hash =
      view === "projects" && project ? `#projects/${encodeURIComponent(project)}` : `#${view}`;
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}${hash}`,
    );
    const onHash = () =>
      setRoute({ view: viewOf(window.location.hash), project: projectOf(window.location.hash) });
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [view, project]);
  return (
    <AppScreen
      client={client}
      view={route.view}
      project={route.project}
      localNow={previewNow}
      standardsKinds={standardsKinds}
    />
  );
}

export function Screen(props: ScreenProps) {
  return (
    <ScreenInstance
      key={`${props.view}-${props.project ?? ""}-${props.state}-${props.limits}-${props.usage}-${props.standards}-${props.standardsKinds?.join(",") ?? ""}-${props.pace}-${props.models}`}
      {...props}
    />
  );
}
