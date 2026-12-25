import { useLayoutEffect, useRef } from "react";
import type { WaitingActionName } from "../shared/api";
import { Clamp, Disclosure, Icon } from "./ui";
import type { ActionState } from "./waitingControls";

const LOOKS = {
  snooze: { icon: "snooze", label: "Not now" },
  unsnooze: { icon: "undo", label: "Undo" },
} as const;

export function WaitingAction({
  action,
  name,
  state,
  onPress,
}: {
  action: WaitingActionName;
  name: string;
  state: ActionState | null;
  onPress: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const button = ref.current;
    return () => {
      if (button !== null && document.activeElement === button) {
        document.querySelector("main")?.focus({ preventScroll: true });
      }
    };
  }, []);
  const { icon, label } = LOOKS[action];
  const idle = state === null || state.kind === "problem";
  const text = idle ? label : state.text;
  return (
    <button
      ref={ref}
      type="button"
      className="ui-action"
      aria-label={`${text}: ${name}`}
      aria-disabled={!idle || undefined}
      title={state?.kind === "done" ? state.title : undefined}
      onClick={idle ? onPress : undefined}
    >
      <Icon name={state?.kind === "done" ? "check" : icon} size={14} />
      {text}
    </button>
  );
}

export function ActionProblem({ state }: { state: ActionState | null }) {
  if (state?.kind !== "problem") return null;
  return (
    <div className="ui-note" data-tone="warn">
      <strong>{state.text}</strong>
      {state.detail === null ? null : (
        <Disclosure summary="Details">
          <Clamp>{state.detail}</Clamp>
        </Disclosure>
      )}
    </div>
  );
}
