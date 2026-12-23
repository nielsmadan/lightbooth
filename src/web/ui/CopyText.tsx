import { useEffect, useRef, useState } from "react";

const LABELS = { idle: "Copy", copied: "Copied", failed: "Copy failed" } as const;
const RESET_MS = 3000;

export function CopyText({ text }: { text: string }) {
  const [state, setState] = useState<keyof typeof LABELS>("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    clearTimeout(timer.current);
    setState("idle");
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
    timer.current = setTimeout(() => setState("idle"), RESET_MS);
  };
  return (
    <span>
      <code className="ui-mono">{text}</code>{" "}
      <button type="button" className="ui-copy" aria-label={`Copy ${text}`} onClick={copy}>
        {LABELS[state]}
      </button>
      <span className="ui-hidden" role="status">
        {state === "idle" ? "" : LABELS[state]}
      </span>
    </span>
  );
}
