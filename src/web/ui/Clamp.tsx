import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from "react";

interface ClampProps {
  lines?: number;
  wrap?: (text: ReactNode) => ReactNode;
  children: ReactNode;
}

export function Clamp({ lines = 2, wrap = (text) => text, children }: ClampProps) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState<string | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || open) return;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1 ? el.textContent : null);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  });
  return (
    <div className="ui-clamp">
      {wrap(
        <div
          ref={box}
          className="ui-clamp-text"
          data-open={open || undefined}
          title={cut ?? undefined}
          style={{ "--lines": lines } as CSSProperties}
        >
          {children}
        </div>,
      )}
      {cut !== null ? (
        <button
          type="button"
          className="ui-clamp-toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Show less" : "Show more"}
        </button>
      ) : null}
    </div>
  );
}
