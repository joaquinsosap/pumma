"use client";

import { Link2 } from "@/components/icons";
import { LinkChip } from "@/components/tasks/LinkChip";
import { useJiraStatusMap } from "@/components/tasks/JiraLinkProvider";
import { ticketDiffers } from "@/lib/jira/status-map";
import { stepSeenFor, type TaskColumn } from "@/lib/jira/status-sync";
import { ticketFromUrl } from "@/lib/ticket-link";

/**
 * A task's ticket, as a chip that opens it: "VST-1234" for a Jira link, the
 * site's name for any other.
 *
 * Draws nothing for a task with no link, and nothing for a stored value that
 * is not a safe address, so a caller never has to check before using it.
 *
 * Given the task's column and its ticket's status as last read, the chip wears
 * a small mark while the two disagree and Send to Jira on the task would move it.
 */
export function TicketChip({
  url,
  nested = false,
  className,
  column,
  seen,
  mine,
}: {
  url: string | null | undefined;
  nested?: boolean;
  className?: string;
  column?: TaskColumn;
  seen?: string | null;
  /** Whether the ticket was his when last read. Somebody else's follows Jira, so it is never marked. */
  mine?: boolean | null;
}) {
  const map = useJiraStatusMap();
  const ticket = ticketFromUrl(url);
  if (!ticket) return null;
  const jiraSays =
    map && column && ticket.key ? stepSeenFor(ticket.key, seen) : undefined;
  const differs = !!map && !!column && mine !== false && ticketDiffers(map, column, jiraSays);

  const inside = (
    <>
      {differs ? (
        <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-notes" />
      ) : (
        <Link2 aria-hidden className="h-2.5 w-2.5 shrink-0 text-muted" strokeWidth={2.4} />
      )}
      <span className="truncate">{ticket.label}</span>
    </>
  );
  const label = differs
    ? `Open ticket ${ticket.label}. Jira still has it as ${jiraSays}.`
    : `Open ticket ${ticket.label}`;

  return (
    <LinkChip url={ticket.url} label={label} nested={nested} className={className}>
      {inside}
    </LinkChip>
  );
}
