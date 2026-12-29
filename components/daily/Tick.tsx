"use client";

import { useOptimistic, useTransition } from "react";
import { Check } from "@/components/icons";

/** A box to tick that shows its new state while the save runs. */
export function Tick({
  value,
  label,
  onChange,
  lock,
}: {
  value: boolean;
  label: string;
  onChange: (done: boolean) => Promise<void>;
  lock?: string | null;
}) {
  const [pending, start] = useTransition();
  const [checked, set] = useOptimistic(value);
  return (
    <button
      type="button"
      className="paper-check"
      aria-label={label}
      aria-pressed={checked}
      title={lock ?? label}
      disabled={pending || !!lock}
      onClick={() =>
        start(async () => {
          set(!value);
          await onChange(!value);
        })
      }
    >
      <span>{checked && <Check className="size-3 animate-pumma-pop" />}</span>
    </button>
  );
}
