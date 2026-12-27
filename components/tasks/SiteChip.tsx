"use client";

import { ArrowUpRight } from "@/components/icons";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { LinkChip } from "@/components/tasks/LinkChip";
import type { Task } from "@/lib/schemas";
import { siteOf } from "@/lib/share/link";
import { sharedWhen } from "@/lib/share/words";

/** The site of something shared from a phone, as a chip that opens it. Nothing for a row with no link, or with one that should not be opened. */
export function SiteChip({
  url,
  nested,
  className,
}: {
  url: string | null | undefined;
  nested?: boolean;
  className?: string;
}) {
  const site = siteOf(url);
  if (!url || !site) return null;
  return (
    <LinkChip url={url} label={`Open on ${site}`} nested={nested} className={className}>
      <span className="truncate">{site}</span>
      <ArrowUpRight aria-hidden className="h-2.5 w-2.5 shrink-0 text-muted" strokeWidth={2.4} />
    </LinkChip>
  );
}

/** Where a shared thing came from: its site, and when it was shared from which phone. */
export function SharedFrom({
  item,
}: {
  item: Pick<Task, "sourceUrl" | "sourceAt" | "sourceFrom">;
}) {
  const timezone = useTimezone();
  if (!item.sourceAt) return null;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <SiteChip url={item.sourceUrl} />
      <span className="font-mono text-[11px] text-faint">
        {sharedWhen(item.sourceAt, item.sourceFrom, timezone)}
      </span>
    </span>
  );
}
