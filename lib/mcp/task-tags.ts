// Pure rules for changing the tags of a task that exists: which tags the names mean, and what a tag change may not do.
//
// Adds and removals rather than a whole new list, so a tag the caller never
// read stays on. A project's own tag files a task, so one that would move the
// task is refused here: moving is asked for by projectId, never by a tag.
import { hasLifeTag, isLifeTag } from "@/lib/life-area-sync";
import { isReservedTagName } from "@/lib/omni-reserved";
import { withTagChange } from "@/lib/project-tags";
import { tagRefusal } from "@/lib/sharing/rules";
import type { Tag, Task } from "@/lib/schemas";

export type TagNames = { add: string[]; remove: string[] };

export type TagChange = {
  /** Ids of tags that exist and go on. */
  add: string[];
  /** Names nobody has yet, made when the change is written. */
  create: string[];
  /** Ids that come off. */
  remove: string[];
  /** Names asked off that the task doesn't wear. */
  notOnTask: string[];
};

type Plan =
  | { ok: true; change: TagChange }
  /** `tag` is the name as it was sent; the words around it quote nobody. */
  | { ok: false; error: string; tag: string };

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The tag by this name: as written first, since two can differ by capitals alone. */
const named = (tags: Tag[], name: string) =>
  tags.find((t) => t.name === name) ?? tags.find((t) => same(t.name, name));

const FILES_ELSEWHERE =
  "One of those tags files a task into another project, so adding it would move the task. To move it there, send that project's projectId instead.";
const KEEPS_IT_FILED =
  "One of those tags is what files the task in its project, so it stays on. To move the task, send another project's projectId.";
const NEEDS_A_SIDE =
  "A task is personal, work or both, so its last side can't come off. To switch sides, send lifeArea.";
const BOTH_WAYS =
  "One tag is in both addTags and removeTags. Capitals don't make a different tag; renaming one is done in PUMMA.";
const RESERVED =
  "One of those names is a word PUMMA reads as something else, like a day or a priority, so it can't be a tag.";

export function planTagChange(
  names: TagNames,
  /** Its tags once any move in the same call is made. */
  task: Pick<Task, "tagIds" | "shared">,
  /** The project it is in after the call. */
  projectId: string | null,
  tags: Tag[],
  /** The call also sets lifeArea, which puts a side on. */
  setsSide: boolean,
): Plan {
  const worn = tags.filter((t) => task.tagIds.includes(t.id));
  const change: TagChange = { add: [], create: [], remove: [], notOnTask: [] };
  const no = (error: string, tag: string): Plan => ({ ok: false, error, tag });

  for (const name of names.remove) {
    const tag = named(worn, name);
    if (!tag) {
      change.notOnTask.push(name);
      continue;
    }
    const refused = tagRefusal(task, tag);
    if (refused) return no(refused, name);
    if (!change.remove.includes(tag.id)) change.remove.push(tag.id);
  }

  for (const name of names.add) {
    const tag = named(tags, name);
    if (tag && change.remove.includes(tag.id)) return no(BOTH_WAYS, name);
    if (tag && task.tagIds.includes(tag.id)) continue;
    const refused = tagRefusal(task, tag ?? { name });
    if (refused) return no(refused, name);
    if (!tag) {
      if (isReservedTagName(name)) return no(RESERVED, name);
      if (!change.create.some((n) => same(n, name))) change.create.push(name);
      continue;
    }
    if (tag.projectId && tag.projectId !== projectId) {
      return no(FILES_ELSEWHERE, name);
    }
    if (!change.add.includes(tag.id)) change.add.push(tag.id);
  }

  const after = withTagChange(task.tagIds, change.add, change.remove);
  const filing = worn.filter((t) => projectId && t.projectId === projectId);
  const unfiled = filing.find(
    (t) =>
      change.remove.includes(t.id) &&
      // In somebody else's project its own tag never comes off, so saying it did would be wrong.
      ((task.shared?.owner && t.isProjectPrimary) ||
        !tags.some((o) => o.projectId === projectId && after.includes(o.id))),
  );
  const asSent = (tag: Tag) =>
    names.remove.find((n) => same(n, tag.name)) ?? tag.name;
  if (unfiled) return no(KEEPS_IT_FILED, asSent(unfiled));

  if (!setsSide && hasLifeTag(task.tagIds, tags) && !hasLifeTag(after, tags)) {
    const side = worn.find((t) => isLifeTag(t.name))!;
    return no(NEEDS_A_SIDE, asSent(side));
  }
  return { ok: true, change };
}

export const changesTags = (c: TagChange): boolean =>
  c.add.length + c.create.length + c.remove.length > 0;
