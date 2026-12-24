import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from "react";

export function Clamp({ lines = 2, children }: { lines?: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || open) return;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  });
  return (
    <div className="ui-clamp">
      <div
        ref={box}
        className="ui-clamp-text"
        data-open={open || undefined}
        style={{ "--lines": lines } as CSSProperties}
      >
        {children}
      </div>
      {cut ? (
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
