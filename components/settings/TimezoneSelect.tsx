"use client";

import { useEffect, useMemo, useState } from "react";
import { buildTimezoneOptions, getDefaultTimezone, listTimezoneOptions } from "@/lib/timezone";

type Props = {
  value: string;
  onChange: (timeZone: string) => void;
};

export function TimezoneSelect({ value, onChange }: Props) {
  // Intl can spell the same offset differently on the server and in WebKit
  // (GMT+0 vs GMT). Add local offsets only after the first render.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const current = value || (mounted ? getDefaultTimezone() : "UTC");
  const options = useMemo(
    () =>
      mounted
        ? buildTimezoneOptions(current)
        : listTimezoneOptions(current).map((zone) => ({ value: zone, label: zone })),
    [current, mounted],
  );

  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      <select
        aria-label="Timezone"
        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
        value={current}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      <p className="text-[12px] text-faint">
        Today, due dates, habits, calendar, and the top bar all use this
        timezone.
      </p>
    </div>
  );
}
