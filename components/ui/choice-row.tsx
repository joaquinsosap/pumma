"use client";

import { cn } from "@/lib/utils";

/** Pick one of two or three, side by side. */
export function ChoiceRow<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  /** Read out, not drawn: the heading above says it on screen. */
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1.5">
      {options.map(([key, text]) => {
        const on = key === value;
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => {
              if (!on) onChange(key);
            }}
            className={cn(
              "flex-1 rounded-[7px] border px-2 py-1.5 text-[12px] font-semibold transition-colors disabled:opacity-60",
              // Off keeps the theme's standard control face; on drops it for the accent.
              on
                ? "border-primary bg-primary/[0.12] text-primary"
                : "border-border bg-surface",
            )}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}
