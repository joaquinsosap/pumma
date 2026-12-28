"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult, EntityLifeArea } from "@/lib/types";
import type { Tag } from "@/lib/schemas";
import { userToday } from "@/lib/timezone-server";
import { requireUserId } from "@/lib/auth/session";
import { getNote, listNotes } from "@/lib/db/notes";
import { deleteTag, restoreTags, updateTag } from "@/lib/db/tags";
import {
  getProject,
  getTask,
  listProjects,
  listTags,
  listTasks,
  updateNote,
  updateTask,
  updateTasks,
} from "@/lib/sharing/access";
import { looseRefusal } from "@/lib/project-needed-server";
import { setJoinedSide } from "@/lib/sharing/people-server";
import {
  GONE,
  movedInto,
  moveRefusal,
  othersIn,
  tagRefusal,
} from "@/lib/sharing/rules";
import { getSettings, updateSettings } from "@/lib/db/settings";
import { tagSchema, type TagDoc } from "@/lib/schemas";
import { cssColor, entityId, tagName } from "@/lib/validation";
import { releaseOrphans, tagDeleteBlock } from "@/lib/tag-protection";
import {
  deriveLifeAreaFromTags,
  isLifeTag,
  hasLifeTag,
  withProjectLifeTags,
  goalCategoryForLifeArea,
} from "@/lib/life-area-sync";
import { updateProject } from "@/lib/db/projects";
import { listHabits, updateHabit } from "@/lib/db/habits";
import { listGoals, nextGoalOrder, updateGoal } from "@/lib/db/goals";
import { setProjectLifeArea } from "@/lib/project-life-server";
import {
  projectAfterRetag,
  withProjectTags,
  withSingleProjectTag,
} from "@/lib/project-tags";
import { syncGoalsForProject } from "@/lib/goal-sync-server";

export type TaggableEntity = "task" | "note" | "habit" | "goal" | "project";

/** `said`: who can see a task the tag just moved into a shared project. */
type TagFlip = { applied: boolean; said?: string };

const toggleSchema = z.object({
  entity: z.enum(["task", "note", "habit", "goal", "project"]),
  entityId,
  tagId: entityId,
  apply: z.boolean().optional(),
});

/**
 * Flip one tag on one thing. The rules live here and nowhere else.
 *
 * Split out of the action so the bulk path can reuse every one of them —
 * life tags that refuse to be the last one off, project tags that file a
 * task and drag its life area along, goal categories that follow. A second
 * implementation for "the same thing, four times" would drift from this one
 * within a month.
 *
 * Deliberately does NOT revalidate: a caller doing forty of these should pay
 * for one revalidation, not forty.
 */
async function toggleOneEntityTag(
  userId: string,
  tags: Tag[],
  entity: TaggableEntity,
  id: string,
  tag: string,
  apply?: boolean,
): Promise<ActionResult<TagFlip>> {
  const tagRecord = tags.find((t) => t.id === tag);
  if (!tagRecord) return { ok: false, error: "Tag no longer exists" };
  const parsed = { data: { entity } };
  // A click on an old screen says which way it wanted the tag, so a tag that is already there stays.
  const alreadyThere = (current: string[]) =>
    apply !== undefined && apply === current.includes(tag);
  const unchanged = { ok: true as const, data: { applied: apply as boolean } };

  if (parsed.data.entity === "task") {
    const task = await getTask(userId, id);
    if (!task) return { ok: false, error: "Not found" };
    if (alreadyThere(task.tagIds)) return unchanged;
    const refused = tagRefusal(task, tagRecord);
    if (refused) return { ok: false, error: refused };
    const applied = !task.tagIds.includes(tag);
    let tagIds = applied
      ? [...task.tagIds, tag]
      : task.tagIds.filter((x) => x !== tag);

    // Everything belongs to a life area, so the last one can't come off —
    // switch to the other instead.
    if (!applied && isLifeTag(tagRecord.name) && !hasLifeTag(tagIds, tags)) {
      return {
        ok: false,
        error: `Pick ${tagRecord.name === "work" ? "personal" : "work"} first, everything belongs to one side or both`,
      };
    }

    // Project tags file the task. A task belongs to one project, so adding a
    // second project's tag replaces the first rather than stacking.
    const nextProjectId = projectAfterRetag(tagIds, task, tags);
    const loose =
      task.projectId && !nextProjectId ? await looseRefusal(userId) : null;
    if (loose) return { ok: false, error: loose };
    tagIds = withSingleProjectTag(tagIds, nextProjectId, tags);

    // Moving to a project adopts that project's side of life, replacing
    // whatever was there — a task in a work project is work, not both.
    const target = nextProjectId
      ? await getProject(userId, nextProjectId)
      : null;
    const stays = moveRefusal(task, target);
    if (stays) return { ok: false, error: stays };
    if (nextProjectId && nextProjectId !== task.projectId) {
      tagIds = withProjectLifeTags(
        withProjectTags(tagIds, target, tags),
        target?.lifeArea,
        tags,
      );
    }

    const lifeArea = deriveLifeAreaFromTags(tagIds, tags);
    const previousProjectId = task.projectId;
    const saved = await updateTask(userId, id, {
      tagIds,
      lifeArea,
      projectId: nextProjectId,
    });
    if (!saved) return { ok: false, error: GONE };

    // Project progress counts its tasks, and this just moved one.
    if (previousProjectId && previousProjectId !== nextProjectId) {
      await syncGoalsForProject(userId, previousProjectId);
    }
    if (nextProjectId && nextProjectId !== previousProjectId) {
      await syncGoalsForProject(userId, nextProjectId);
    }

    const said =
      nextProjectId !== previousProjectId
        ? movedInto(target, [task], tags)
        : undefined;
    return { ok: true, data: { applied, said } };
  }

  // A joined project's other tags are its owner's: they go on its tasks and nowhere else.
  if (tagRecord.shared) {
    return { ok: false, error: `#${tagRecord.name} is for shared tasks only` };
  }

  // Every other taggable thing follows the same shape: flip the tag, refuse to
  // strip the last life tag, and let lifeArea follow from what's left.
  type Flip =
    | { ok: false; error: string }
    | {
        ok: true;
        applied: boolean;
        tagIds: string[];
        lifeArea: EntityLifeArea;
      };

  const flip = (current: string[]): Flip => {
    const applied = !current.includes(tag);
    const next = applied ? [...current, tag] : current.filter((x) => x !== tag);
    if (!applied && isLifeTag(tagRecord.name) && !hasLifeTag(next, tags)) {
      return {
        ok: false,
        error: `Pick ${tagRecord.name === "work" ? "personal" : "work"} first, everything belongs to one side or both`,
      };
    }
    return {
      ok: true,
      applied,
      tagIds: next,
      lifeArea: deriveLifeAreaFromTags(next, tags),
    };
  };

  if (parsed.data.entity === "habit") {
    const habit = (await listHabits(userId)).find((h) => h.id === id);
    if (!habit) return { ok: false, error: "Not found" };
    if (alreadyThere(habit.tagIds)) return unchanged;
    const flipped = flip(habit.tagIds);
    if (!flipped.ok) return { ok: false, error: flipped.error };
    await updateHabit(userId, id, {
      tagIds: flipped.tagIds,
      lifeArea: flipped.lifeArea,
    });
    return { ok: true, data: { applied: flipped.applied } };
  }

  if (parsed.data.entity === "goal") {
    const goals = await listGoals(userId);
    const goal = goals.find((g) => g.id === id);
    if (!goal) return { ok: false, error: "Not found" };
    if (alreadyThere(goal.tagIds)) return unchanged;
    const flipped = flip(goal.tagIds);
    if (!flipped.ok) return { ok: false, error: flipped.error };
    // The Personal/Work column is the life tag under another name, so
    // it moves with it — and takes a fresh order so it lands at the end.
    const category = goalCategoryForLifeArea(flipped.lifeArea);
    await updateGoal(userId, id, {
      tagIds: flipped.tagIds,
      lifeArea: flipped.lifeArea,
      category,
      ...(category === goal.category
        ? {}
        : { order: nextGoalOrder(goals, category) }),
    });
    return { ok: true, data: { applied: flipped.applied } };
  }

  if (parsed.data.entity === "project") {
    const project = await getProject(userId, id);
    if (!project) return { ok: false, error: "Not found" };
    if (alreadyThere(project.tagIds)) return unchanged;
    const joined = project.sharing && project.sharing.role !== "owner";
    if (joined && !isLifeTag(tagRecord.name)) {
      return { ok: false, error: "Only the project's owner can tag it" };
    }
    const flipped = flip(project.tagIds);
    if (!flipped.ok) return { ok: false, error: flipped.error };
    if (joined) {
      // Which side it shows up on is this person's own; nobody else's view of it moves.
      await setJoinedSide(userId, id, flipped.lifeArea);
    } else if (isLifeTag(tagRecord.name)) {
      // Tasks are filed under the project, so they come along.
      await setProjectLifeArea(userId, project, flipped.lifeArea, tags);
    } else {
      await updateProject(userId, id, {
        tagIds: flipped.tagIds,
        lifeArea: flipped.lifeArea,
      });
    }
    return { ok: true, data: { applied: flipped.applied } };
  }

  const note = await getNote(userId, id);
  if (!note) return { ok: false, error: "Not found" };
  if (alreadyThere(note.tagIds)) return unchanged;
  const applied = !note.tagIds.includes(tag);
  const tagIds = applied
    ? [...note.tagIds, tag]
    : note.tagIds.filter((x) => x !== tag);

  if (!applied && isLifeTag(tagRecord.name) && !hasLifeTag(tagIds, tags)) {
    return {
      ok: false,
      error: `Pick ${tagRecord.name === "work" ? "personal" : "work"} first, everything belongs to one side or both`,
    };
  }
  const lifeArea = deriveLifeAreaFromTags(tagIds, tags);
  const { today: updatedAt } = await userToday();
  await updateNote(userId, id, { tagIds, lifeArea, updatedAt });
  return { ok: true, data: { applied } };
}

export async function toggleEntityTag(
  entity: TaggableEntity,
  targetId: string,
  tagId: string,
  apply?: boolean,
): Promise<ActionResult<TagFlip>> {
  const parsed = toggleSchema.safeParse({
    entity,
    entityId: targetId,
    tagId,
    apply,
  });
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const userId = await requireUserId();
  const tags = await listTags(userId);
  const res = await toggleOneEntityTag(
    userId,
    tags,
    parsed.data.entity,
    parsed.data.entityId,
    parsed.data.tagId,
    parsed.data.apply,
  );
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

const bulkTagSchema = z
  .object({
    entity: z.enum(["task", "note", "habit", "goal", "project"]),
    ids: z.array(entityId).min(1).max(200),
    tagId: entityId,
    apply: z.boolean(),
  })
  .strict();

/**
 * The same tag, across a selection.
 *
 * SET, not toggle. A mixed selection — some tagged, some not — is the normal
 * case, and toggling each row individually would take that mess and invert
 * it: the tagged ones lose the tag, the others gain it, and nothing ends up
 * in the state the click asked for. The caller says which way it wants them
 * ALL to end up, and rows already there are skipped rather than flipped.
 *
 * Failures are counted, not fatal. Stripping a life tag off something that
 * has no other one is refused per row (correctly), and one such row must not
 * abandon the other thirty-nine halfway through.
 */
export async function bulkToggleEntityTag(input: {
  entity: TaggableEntity;
  ids: string[];
  tagId: string;
  apply: boolean;
}): Promise<
  ActionResult<{
    changed: number;
    failed: number;
    error?: string;
    said?: string;
  }>
> {
  const parsed = bulkTagSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const { entity, ids, tagId, apply } = parsed.data;

  const userId = await requireUserId();
  const tags = await listTags(userId);
  const tag = tags.find((t) => t.id === tagId);
  if (!tag) return { ok: false, error: "Tag no longer exists" };

  const current = await currentTagIds(userId, entity, ids);

  let changed = 0;
  let failed = 0;
  let firstError: string | undefined;
  // What the tasks the tag took into a shared project wore before it.
  const moved: { tagIds: string[] }[] = [];
  for (const id of ids) {
    const has = current.get(id);
    // Unknown id (deleted since the client rendered) or already where the
    // caller wants it: nothing to do either way.
    if (!has || has.includes(tagId) === apply) continue;
    const res = await toggleOneEntityTag(userId, tags, entity, id, tagId);
    if (res.ok) {
      changed += 1;
      if (res.data?.said) moved.push({ tagIds: has });
    } else {
      failed += 1;
      firstError ??= res.error;
    }
  }

  const said =
    moved.length && tag.projectId
      ? movedInto(await getProject(userId, tag.projectId), moved, tags)
      : undefined;
  if (changed) revalidatePath("/", "layout");
  return { ok: true, data: { changed, failed, error: firstError, said } };
}

/** What each of these things is tagged with right now, in one read. */
async function currentTagIds(
  userId: string,
  entity: TaggableEntity,
  ids: string[],
): Promise<Map<string, string[]>> {
  const wanted = new Set(ids);
  const out = new Map<string, string[]>();
  const collect = (rows: { id: string; tagIds: string[] }[]) => {
    for (const row of rows) {
      if (wanted.has(row.id)) out.set(row.id, row.tagIds);
    }
  };

  if (entity === "task") collect(await listTasks(userId));
  else if (entity === "habit") collect(await listHabits(userId));
  else if (entity === "goal") collect(await listGoals(userId));
  else if (entity === "project") collect(await listProjects(userId));
  else collect(await listNotes(userId));
  return out;
}

const updateTagSchema = z
  .object({
    id: entityId,
    name: tagName.optional(),
    color: cssColor.optional(),
  })
  .strict();

export async function updateTagAction(input: {
  id: string;
  name?: string;
  color?: string;
}): Promise<ActionResult<Tag>> {
  const parsed = updateTagSchema.safeParse({
    ...input,
    ...(input.name !== undefined ? { name: input.name.toLowerCase() } : {}),
  });
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const { id, ...patch } = parsed.data;
  if (!Object.keys(patch).length)
    return { ok: false, error: "Nothing to update" };

  const userId = await requireUserId();
  const all = await listTags(userId);
  const existing = all.find((t) => t.id === id);
  if (existing?.shared) {
    return { ok: false, error: "Only the project's owner can change that tag" };
  }
  if (patch.name !== undefined) {
    // The derivation matches life tags by name, so a rename would silently
    // orphan every item carrying it. Recolouring is fine.
    if (existing && isLifeTag(existing.name)) {
      return {
        ok: false,
        error: `"${existing.name}" is a life tag and can't be renamed`,
      };
    }
    // One namespace for ordinary and project tags alike, so "#ai" is never
    // ambiguous about where it files things.
    const clash = all.find(
      (t) => t.id !== id && t.name.toLowerCase() === patch.name!.toLowerCase(),
    );
    if (clash) {
      return {
        ok: false,
        error: clash.projectId
          ? `"${patch.name}" is already a project tag`
          : `"${patch.name}" is already in use`,
      };
    }
  }
  const updated = await updateTag(userId, id, patch);
  if (!updated) {
    return {
      ok: false,
      error: patch.name ? "Name already in use" : "Not found",
    };
  }
  revalidatePath("/", "layout");
  return { ok: true, data: updated };
}

/** The same tags with one standing in for another, never twice. */
const swapped = (tagIds: string[], from: string, to: string) => [
  ...new Set(tagIds.map((x) => (x === from ? to : x))),
];

/**
 * Puts one tag in another's place on everything of this person that is not a
 * task: notes, habits, goals and the ones they follow, projects.
 */
async function carryOver(
  userId: string,
  from: string,
  to: string,
  notes: { id: string; tagIds: string[]; groupTagId?: string | null }[],
): Promise<void> {
  const swap = (tagIds: string[]) => swapped(tagIds, from, to);
  for (const note of notes) {
    if (note.tagIds.includes(from)) {
      await updateNote(userId, note.id, {
        tagIds: swap(note.tagIds),
        ...(note.groupTagId === from ? { groupTagId: to } : {}),
      });
    }
  }
  for (const habit of await listHabits(userId)) {
    if (habit.tagIds.includes(from)) {
      await updateHabit(userId, habit.id, { tagIds: swap(habit.tagIds) });
    }
  }
  for (const goal of await listGoals(userId)) {
    const follows = goal.trackTagIds.includes(from);
    if (goal.tagIds.includes(from) || follows) {
      await updateGoal(userId, goal.id, {
        tagIds: swap(goal.tagIds),
        ...(follows ? { trackTagIds: swap(goal.trackTagIds) } : {}),
      });
    }
  }
  for (const other of await listProjects(userId)) {
    // A joined one matches nothing here: it carries life tags only.
    if (other.tagIds.includes(from)) {
      await updateProject(userId, other.id, { tagIds: swap(other.tagIds) });
    }
  }
}

const joinTagsSchema = z.object({
  /** The tag that goes. */
  from: entityId,
  /** The one that takes its place. */
  into: entityId,
  confirm: z.boolean().optional(),
});

export type JoinedTags =
  | { status: "joined" }
  | {
      status: "needs-confirm";
      from: string;
      into: string;
      tasks: number;
      /** In how many places those tasks are: a tag is used everywhere, not on one page. */
      projects: number;
      notes: number;
      goals: number;
    };

/**
 * Make two tags one: everything under `from` goes under `into`, everywhere,
 * and `from` is deleted. It reaches past the page it is asked from and can't
 * be taken back, so it says how much it changes first and waits for a yes.
 *
 * Only between two tags of the same kind. Into a project's tag it would file
 * what the other one holds there, which is a move and not a join.
 */
export async function joinTagsAction(
  input: z.infer<typeof joinTagsSchema>,
): Promise<ActionResult<JoinedTags>> {
  const parsed = joinTagsSchema.safeParse(input);
  if (!parsed.success || parsed.data.from === parsed.data.into) {
    return { ok: false, error: "Invalid input" };
  }

  const userId = await requireUserId();
  const tags = await listTags(userId);
  const from = tags.find((t) => t.id === parsed.data.from);
  const into = tags.find((t) => t.id === parsed.data.into);
  if (!from || !into) return { ok: false, error: "Tag not found" };
  if (from.shared || into.shared) {
    return { ok: false, error: "Only the project's owner can join its tags" };
  }
  const blocked = tagDeleteBlock(from);
  if (blocked) return { ok: false, error: blocked };
  const kind = (t: Tag) => (t.isProjectPrimary ? t.id : (t.projectId ?? null));
  if (isLifeTag(into.name) || kind(from) !== kind(into)) {
    return {
      ok: false,
      error: `"${into.name}" files things somewhere else, so "${from.name}" can't join it`,
    };
  }

  const [tasks, notes, goals] = await Promise.all([
    listTasks(userId),
    listNotes(userId),
    listGoals(userId),
  ]);
  const holds = (row: { tagIds: string[] }) => row.tagIds.includes(from.id);
  const held = tasks.filter(holds);
  if (!parsed.data.confirm) {
    return {
      ok: true,
      data: {
        status: "needs-confirm",
        from: from.name,
        into: into.name,
        tasks: held.length,
        projects: new Set(held.map((t) => t.projectId)).size,
        notes: notes.filter((n) => holds(n) && !n.hidden).length,
        goals: goals.filter((g) => holds(g) || g.trackTagIds.includes(from.id))
          .length,
      },
    };
  }

  await updateTasks(
    userId,
    held.map((t) => ({
      id: t.id,
      patch: { tagIds: swapped(t.tagIds, from.id, into.id) },
    })),
  );
  await carryOver(userId, from.id, into.id, notes);
  // Last, once nothing points at it: a delete takes the tag off whatever still does.
  await deleteTag(userId, from.id);
  revalidatePath("/", "layout");
  return { ok: true, data: { status: "joined" } };
}

const renameProjectTagSchema = z.object({
  id: entityId,
  name: tagName,
  confirmMerge: z.boolean().optional(),
});

export type ProjectTagRename =
  | { status: "renamed"; filed: number }
  | {
      status: "needs-confirm";
      tagName: string;
      /** Unfiled tasks that the merge would pull into this project. */
      willFile: number;
      /** Tasks staying in another project, which just lose the label. */
      willUnlabel: number;
      /** Notes the others could read from then on, when this project shares them. */
      willShow: number;
      /** The other people in the project, who would see those tasks from then on. Null when nobody else is in it. */
      seenBy: string | null;
    };

/**
 * Rename a project's flagship tag, merging into an existing tag if the new
 * name is taken.
 *
 * An ordinary rename onto a used name is refused — two tags with one name make
 * "#ai" ambiguous. For a flagship there's a meaning worth honouring: renaming
 * "game-dev" to "art" says this project *is* the art work, so the existing
 * "art" tag is absorbed and what it holds comes along. That moves tasks, so it
 * only happens with `confirmMerge` after the caller has said how many.
 */
export async function renameProjectTagAction(
  input: z.infer<typeof renameProjectTagSchema>,
): Promise<ActionResult<ProjectTagRename>> {
  const parsed = renameProjectTagSchema.safeParse({
    ...input,
    name: input.name.toLowerCase(),
  });
  if (!parsed.success) return { ok: false, error: "Invalid name" };
  const { id, name, confirmMerge } = parsed.data;

  const userId = await requireUserId();
  const tags = await listTags(userId);
  const tag = tags.find((t) => t.id === id);
  if (!tag) return { ok: false, error: "Tag not found" };
  if (!tag.isProjectPrimary || !tag.projectId) {
    return { ok: false, error: "That isn't a project's own tag" };
  }
  if (isLifeTag(name)) {
    return { ok: false, error: `"${name}" is a life tag` };
  }
  if (name === tag.name.toLowerCase()) {
    return { ok: true, data: { status: "renamed", filed: 0 } };
  }

  const clash = tags.find((t) => t.id !== id && t.name.toLowerCase() === name);
  if (!clash) {
    const updated = await updateTag(userId, id, { name });
    if (!updated) return { ok: false, error: "Name already in use" };
    revalidatePath("/", "layout");
    return { ok: true, data: { status: "renamed", filed: 0 } };
  }

  // Two projects can't collapse into one by a rename — that would silently
  // move a whole project's worth of work.
  if (clash.projectId) {
    return { ok: false, error: `"${name}" belongs to another project` };
  }

  const project = await getProject(userId, tag.projectId);
  if (!project) return { ok: false, error: "Project not found" };
  // Merging would hand every task under that tag to somebody else's account.
  if (project.sharing && project.sharing.role !== "owner") {
    return { ok: false, error: `You already use "${name}" for something else` };
  }

  const tasks = await listTasks(userId);
  const holders = tasks.filter((t) => t.tagIds.includes(clash.id));
  const toFile = holders.filter((t) => !t.projectId);
  const elsewhere = holders.filter(
    (t) => t.projectId && t.projectId !== project.id,
  );

  const notes = await listNotes(userId);
  if (!confirmMerge) {
    const seenBy = othersIn(project);
    const shown = seenBy && project.sharing?.notesShared;
    return {
      ok: true,
      data: {
        status: "needs-confirm",
        tagName: clash.name,
        willFile: toFile.length,
        willUnlabel: elsewhere.length,
        willShow: shown
          ? notes.filter(
              (n) =>
                !n.hidden &&
                n.tagIds.includes(clash.id) &&
                !n.tagIds.includes(id),
            ).length
          : 0,
        seenBy,
      },
    };
  }

  const swap = (tagIds: string[]) => swapped(tagIds, clash.id, id);

  for (const task of holders) {
    if (!task.projectId) {
      const tagIds = withProjectLifeTags(
        withProjectTags(swap(task.tagIds), project, tags),
        project.lifeArea,
        tags,
      );
      await updateTask(userId, task.id, {
        projectId: project.id,
        tagIds,
        lifeArea: deriveLifeAreaFromTags(tagIds, tags),
      });
    } else if (task.projectId === project.id) {
      await updateTask(userId, task.id, { tagIds: swap(task.tagIds) });
    } else {
      // Filed elsewhere: it keeps its project and simply drops the label,
      // since that label now means "belongs to this other project".
      await updateTask(userId, task.id, {
        tagIds: task.tagIds.filter((x) => x !== clash.id),
      });
    }
  }

  // Everything else carrying the tag is projectless by nature, so it just
  // follows the rename.
  await carryOver(userId, clash.id, id, notes);

  await deleteTag(userId, clash.id);
  const renamed = await updateTag(userId, id, { name });
  if (!renamed) return { ok: false, error: "Could not rename" };

  if (toFile.length) await syncGoalsForProject(userId, project.id);
  revalidatePath("/", "layout");
  return { ok: true, data: { status: "renamed", filed: toFile.length } };
}

/** The tags as the delete rule reads them: one whose project is gone protects nothing. */
async function listDeletableTags(userId: string) {
  const [tags, projects] = await Promise.all([
    listTags(userId),
    listProjects(userId),
  ]);
  return releaseOrphans(
    tags.filter((t) => !t.shared),
    new Set(projects.map((p) => p.id)),
  );
}

export async function deleteTagAction(id: string): Promise<ActionResult> {
  const parsed = entityId.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid input" };

  const userId = await requireUserId();
  const tags = await listDeletableTags(userId);
  const tag = tags.find((t) => t.id === parsed.data);
  if (!tag) return { ok: false, error: "Not found" };
  // The same rule the settings list shows, so the button and the server can
  // never disagree about what is deletable.
  const blocked = tagDeleteBlock(tag);
  if (blocked) return { ok: false, error: blocked };

  // Detaches the tag from all tasks/notes, then removes it.
  await deleteTag(userId, parsed.data);
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * A tag is unused when nothing references it.
 *
 * Protected by the same rule as a manual delete, which also closes a hole:
 * this used to filter on `isDefault` and the life-tag name, so a project's own
 * tag with no tasks on it yet was eligible for the sweep — the auto-cleaner
 * could delete the one tag a project is required to keep.
 */
async function findUnusedTags(userId: string) {
  const [tags, tasks, notes, goals] = await Promise.all([
    listDeletableTags(userId),
    listTasks(userId),
    listNotes(userId),
    listGoals(userId),
  ]);
  const used = new Set<string>();
  for (const t of tasks) for (const id of t.tagIds) used.add(id);
  for (const n of notes) for (const id of n.tagIds) used.add(id);
  // A tag a goal follows is in use before any task carries it.
  for (const g of goals) for (const id of g.trackTagIds) used.add(id);
  // So is a tag put in a notes folder: the folder is where its notes will go.
  for (const t of tags) if (t.folder) used.add(t.id);
  // A project's own tag is never swept, even a deletable twin: the undo would bring it back unattached.
  return tags.filter(
    (t) => !tagDeleteBlock(t) && !t.isProjectPrimary && !used.has(t.id),
  );
}

/** Rebuild the storable doc from a DTO so an undo can restore it verbatim. */
function toTagDoc(tag: Tag, userId: string): TagDoc {
  return {
    _id: tag.id,
    userId,
    name: tag.name,
    color: tag.color,
    isDefault: tag.isDefault,
    projectId: null,
    isProjectPrimary: false,
    order: tag.order,
    folder: tag.folder ?? null,
    createdAt: tag.createdAt,
  };
}

/**
 * Delete every tag nothing is using. Returns the removed tags as the undo
 * snapshot so the toast can put them back exactly as they were.
 */
export async function cleanUnusedTagsAction(): Promise<
  ActionResult<{ removed: number; names: string[] }>
> {
  const userId = await requireUserId();
  const unused = await findUnusedTags(userId);
  if (!unused.length) {
    return { ok: true, data: { removed: 0, names: [] } };
  }

  const snapshot = unused.map((t) => toTagDoc(t, userId));
  for (const tag of unused) await deleteTag(userId, tag.id);

  revalidatePath("/", "layout");
  return {
    ok: true,
    data: { removed: unused.length, names: unused.map((t) => t.name) },
    undo: { type: "delete", entity: "tag", snapshot },
  };
}

/** Undo a cleanup — restores the exact tags (same ids, colors, order). */
export async function restoreTagsAction(
  snapshot: unknown,
): Promise<ActionResult<{ restored: number }>> {
  const userId = await requireUserId();
  if (!Array.isArray(snapshot)) return { ok: false, error: "Invalid snapshot" };
  // The browser hands the snapshot back, so it is a swept tag again: this
  // account's, in no project, and only when it has a tag's shape.
  const docs = snapshot.flatMap((d) => {
    const doc = tagSchema.safeParse({
      ...Object(d),
      userId,
      projectId: null,
      isProjectPrimary: false,
    });
    return doc.success ? doc.data : [];
  });
  const restored = await restoreTags(userId, docs);
  revalidatePath("/", "layout");
  return { ok: true, data: { restored } };
}

/**
 * The opt-in sweep. Runs at most once a day per account and only removes tags
 * that have been unused AND untouched for the configured number of days — the
 * age check keeps a tag you just made from vanishing before you use it.
 */
export async function maybeAutoCleanTagsAction(): Promise<
  ActionResult<{ removed: number }>
> {
  const userId = await requireUserId();
  const settings = await getSettings(userId);
  if (!settings?.tagAutoClean) return { ok: true, data: { removed: 0 } };

  const now = Date.now();
  const last = settings.tagsCleanedAt ? Date.parse(settings.tagsCleanedAt) : 0;
  if (Number.isFinite(last) && now - last < 24 * 60 * 60 * 1000) {
    return { ok: true, data: { removed: 0 } };
  }

  const cutoffMs =
    now - (settings.tagAutoCleanDays ?? 30) * 24 * 60 * 60 * 1000;
  const unused = (await findUnusedTags(userId)).filter((t) => {
    const created = Date.parse(t.createdAt);
    return Number.isFinite(created) ? created < cutoffMs : false;
  });

  for (const tag of unused) await deleteTag(userId, tag.id);
  await updateSettings(userId, { tagsCleanedAt: new Date(now).toISOString() });

  if (unused.length) revalidatePath("/", "layout");
  return { ok: true, data: { removed: unused.length } };
}

/**
 * Persist a hand-arranged tag order: the array is the arrangement.
 *
 * Only ids the account owns can move (updateTag is per-user), and ids that
 * are missing from the list simply keep their old numbers — a stale client
 * that never heard about a new tag cannot delete its position.
 *
 * Also flips tagSort to "custom", because dragging IS choosing that sort:
 * arranging a list and then watching it snap back to alphabetical would make
 * the drag a lie.
 */
export async function reorderTagsAction(ids: string[]): Promise<ActionResult> {
  const parsed = z.array(entityId).min(1).max(500).safeParse(ids);
  if (!parsed.success) return { ok: false, error: "Invalid input" };

  const userId = await requireUserId();
  for (const [index, id] of parsed.data.entries()) {
    await updateTag(userId, id, { order: index });
  }
  // Custom AND forwards: this order was written by the user's hand, and a
  // standing "reversed" would render the drop anywhere but where it landed.
  const current = await getSettings(userId);
  await updateSettings(userId, {
    tagSort: "custom",
    sortReversed: (current?.sortReversed ?? []).filter((k) => k !== "tag"),
  });
  revalidatePath("/", "layout");
  return { ok: true };
}
