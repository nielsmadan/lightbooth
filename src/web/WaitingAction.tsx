import { type ReactNode, useId, useLayoutEffect, useRef } from "react";
import { MAX_ANSWER_BYTES, type WaitingActionName } from "../shared/api";
import type { WaitingEntry } from "./todo";
import { Clamp, Disclosure, Icon } from "./ui";
import type { ActionState, WaitingControls } from "./waitingControls";

const LOOKS = {
  snooze: { icon: "snooze", label: "Not now" },
  unsnooze: { icon: "undo", label: "Undo" },
} as const;

function useFocusReturn<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      if (element?.contains(document.activeElement)) {
        document.querySelector("main")?.focus({ preventScroll: true });
      }
    };
  }, []);
  return ref;
}

export function WaitingAction({
  action,
  name,
  state,
  onPress,
  disabled = false,
}: {
  disabled?: boolean;
  action: WaitingActionName;
  name: string;
  state: ActionState | null;
  onPress: () => void;
}) {
  const ref = useFocusReturn<HTMLButtonElement>();
  const { icon, label } = LOOKS[action];
  const idle = state === null || state.kind === "problem";
  const text = idle ? label : state.text;
  return (
    <button
      ref={ref}
      type="button"
      className="ui-action"
      aria-label={`${text}: ${name}`}
      aria-disabled={disabled || !idle || undefined}
      title={state?.kind === "done" ? state.title : undefined}
      onClick={idle && !disabled ? onPress : undefined}
    >
      <Icon name={state?.kind === "done" ? "check" : icon} size={14} />
      {text}
    </button>
  );
}

export function ConfirmationPanel({
  item,
  instructions,
  controls,
  notNow,
}: {
  item: WaitingEntry;
  instructions: string | null;
  controls: WaitingControls | null;
  notNow: ReactNode;
}) {
  const panel = useFocusReturn<HTMLDivElement>();
  const countId = useId();
  const state = controls?.stateOf("answer", item.key) ?? null;
  const snooze = controls?.stateOf("snooze", item.key) ?? null;
  const draft = controls?.confirmation(item);
  const bytes = new TextEncoder().encode(draft?.text ?? "").length;
  const tooLong = bytes > MAX_ANSWER_BYTES;
  const locked =
    state?.kind === "busy" ||
    state?.kind === "done" ||
    snooze?.kind === "busy" ||
    snooze?.kind === "done";
  const disabled = locked || tooLong;
  return (
    <div className="ui-confirm" ref={panel}>
      {instructions ? <div className="ui-confirm-detail">{instructions}</div> : null}
      {draft ? (
        <>
          <div>
            Confirm closes the task. Error hands it back to{" "}
            {item.askedBy || "whoever looks after it"}.
          </div>
          <label>
            Note (optional)<span className="ui-hidden"> for {item.title}</span>
            <textarea
              rows={3}
              aria-describedby={countId}
              aria-invalid={tooLong || undefined}
              value={draft.text}
              readOnly={locked}
              onChange={(event) => draft.change(event.target.value)}
            />
          </label>
          <div id={countId} className="ui-confirm-count" data-tone={tooLong ? "warn" : undefined}>
            {bytes} of {MAX_ANSWER_BYTES} bytes
            {tooLong ? ". Shorten your note to send it." : null}
          </div>
          <div className="ui-confirm-actions">
            <button
              type="button"
              className="ui-button"
              aria-label={`Confirm: ${item.title}`}
              aria-disabled={disabled || undefined}
              onClick={disabled ? undefined : () => draft.send("confirm")}
            >
              <Icon name="check" size={14} /> Confirm
            </button>
            <button
              type="button"
              className="ui-button"
              aria-label={`Error: ${item.title}`}
              aria-disabled={disabled || undefined}
              onClick={disabled ? undefined : () => draft.send("error")}
            >
              <Icon name="fail" size={14} /> Error
            </button>
            {notNow}
          </div>
          {state && state.kind !== "problem" ? <strong>{state.text}</strong> : null}
          <ActionProblem state={state} />
          <ActionProblem state={snooze} />
        </>
      ) : null}
    </div>
  );
}

export function RefreshAction({
  state,
  onPress,
}: {
  state: ActionState | null;
  onPress: () => void;
}) {
  const busy = state?.kind === "busy";
  const done = state?.kind === "done";
  const text = busy ? state.text : done ? "Refreshed" : "Refresh";
  return (
    <button
      type="button"
      className="ui-refresh"
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      onClick={busy ? undefined : onPress}
    >
      <span className="ui-refresh-body">
        <span className="ui-refresh-content">
          <Icon name={busy ? "running" : done ? "check" : "refresh"} size={14} />
          {text}
        </span>
        <span className="ui-refresh-content ui-refresh-sizer" aria-hidden="true">
          <Icon name="running" size={14} />
          Refreshing…
        </span>
      </span>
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
