// Which groups of the task list are folded. Pure: the view keeps the set on the device.

export type FoldGroup = { id?: string; items: { id: string }[] };

/** What was kept, or nothing folded when it is missing or unreadable. */
export function readFolded(raw: string | null): Set<string> {
  try {
    const stored: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(stored)) return new Set();
    return new Set(stored.filter((id): id is string => typeof id === "string"));
  } catch {
    return new Set();
  }
}

export function toggleFold(folded: Set<string>, id: string): Set<string> {
  const next = new Set(folded);
  if (!next.delete(id)) next.add(id);
  return next;
}

export function allFolded(folded: Set<string>, groups: FoldGroup[]): boolean {
  return groups.length > 0 && groups.every((g) => g.id && folded.has(g.id));
}

/** Folds every group on screen, or opens them once all are folded. Groups not on screen stay as they were. */
export function foldOrOpenAll(
  folded: Set<string>,
  groups: FoldGroup[],
): Set<string> {
  const next = new Set(folded);
  const open = allFolded(folded, groups);
  for (const { id } of groups) {
    if (!id) continue;
    if (open) next.delete(id);
    else next.add(id);
  }
  return next;
}

/** Opens the group a task sits in. By tag it can sit in several: one open is enough. The same set back means nothing to do. */
export function openForTask(
  folded: Set<string>,
  groups: FoldGroup[],
  taskId: string,
): Set<string> {
  const holding = groups.filter((g) => g.items.some((t) => t.id === taskId));
  if (!holding.length || holding.some((g) => !g.id || !folded.has(g.id)))
    return folded;
  const next = new Set(folded);
  next.delete(holding[0].id!);
  return next;
}

/** The tasks whose rows are on screen, top to bottom. */
export function rowsShown(
  folded: Set<string>,
  groups: FoldGroup[],
): string[] {
  return groups
    .filter((g) => !g.id || !folded.has(g.id))
    .flatMap((g) => g.items.map((t) => t.id));
}
