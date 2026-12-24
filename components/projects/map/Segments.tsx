"use client";

import { useLayoutEffect, useRef, useState } from "react";

/** A few words side by side, one of them chosen or none, with a tab that slides under it. */
export function Segments<T extends string | number>({
  label,
  options,
  value,
  onChange,
  className = "",
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  /** Empty for none of them. */
  value: T | "";
  onChange: (value: T) => void;
  className?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const on = el.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!on) setThumb(null);
      else if (on.offsetWidth)
        setThumb({ x: on.offsetLeft, w: on.offsetWidth });
    };
    measure();
    // Its words change width when the page's letters come in.
    const sized = new ResizeObserver(measure);
    sized.observe(el);
    return () => sized.disconnect();
  }, [value]);

  return (
    <div
      ref={root}
      role="group"
      aria-label={label}
      className={`seg ${className}`}
    >
      {thumb && (
        <div
          className="thumb"
          style={{ width: thumb.w, transform: `translateX(${thumb.x}px)` }}
        />
      )}
      {options.map(([key, name]) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === value}
          onClick={() => key !== value && onChange(key)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
