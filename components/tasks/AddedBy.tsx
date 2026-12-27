import type { TaskSharing } from "@/lib/schemas";
import { cn } from "@/lib/utils";

/** Who added a task in a shared project. Nothing on the owner's own tasks: those are most of them. */
export function AddedBy({
  shared,
  className,
}: {
  shared?: TaskSharing;
  className?: string;
}) {
  const who = shared?.mine ? "You" : shared?.by;
  if (!who) return null;
  return (
    <span
      title={`Created by ${who === "You" ? "you" : who}`}
      className={cn(
        "max-w-[120px] shrink-0 truncate font-mono text-[10px] text-faint",
        className,
      )}
    >
      {who}
    </span>
  );
}
