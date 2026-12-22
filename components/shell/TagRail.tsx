import { tagCounts } from "@/lib/metrics";
import { sortTags, type TagSort } from "@/lib/collection-sort";
import type { ShellTask, ShellNote, Tag } from "@/lib/schemas";
import { TagRailClient } from "./TagRailClient";

type Props = {
  tags: Tag[];
  tasks: ShellTask[];
  notes: ShellNote[];
  /** Chosen in Settings; the rail follows so both lists read the same way. */
  sort?: TagSort;
};

export function TagRail({ tags, tasks, notes, sort = "custom" }: Props) {
  const counts = tagCounts(tasks, notes);
  // A joined project's other tags are its owner's: they show on its tasks, not among one's own.
  const own = tags.filter((t) => !t.shared);
  const items = sortTags(own, sort, counts).map((tag) => ({
    ...tag,
    count: counts.get(tag.id) ?? 0,
  }));

  return <TagRailClient tags={items} />;
}
