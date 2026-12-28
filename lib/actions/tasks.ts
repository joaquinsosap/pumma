"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult, EntityLifeArea } from "@/lib/types";
import { requireUserId } from "@/lib/auth/session";
import {
  parseOmni,
  defaultDue,
  parseNoteCapture,
  autoTaskTitle,
} from "@/lib/parse";
import { ensureTags } from "@/lib/db/tags";
import { listProjects as listOwnProjects } from "@/lib/db/projects";
import { looseRefusal } from "@/lib/project-needed-server";
import {
  changeSubtask,
  deleteNote,
  deleteTask as removeTask,
  deleteTasks,
  getProject,
  getTask,
  getTasksByIds,
  insertNote,
  insertTask,
  insertTasks,
  listProjects,
  listTags,
  updateTask,
  updateTasks,
} from "@/lib/sharing/access";
import {
  addRefusal,
  GONE,
  movedInto,
  moveRefusal,
  othersIn,
  ownTagIds,
  readIn,
  tagRefusal,
  taskRefusal,
  VIEW_ONLY,
} from "@/lib/sharing/rules";
import { insertHabit } from "@/lib/db/habits";
import { insertGoal, listGoals, nextGoalOrder } from "@/lib/db/goals";
import { getSettings } from "@/lib/db/settings";
import { userToday } from "@/lib/timezone-server";
import type { Project, Subtask, Tag, Task } from "@/lib/schemas";
import {
  syncGoalsForProject,
  syncGoalsForProjects,
} from "@/lib/goal-sync-server";
import {
  deriveLifeAreaFromTags,
  withLifeTags,
  withProjectLifeTags,
  setLifeTags,
  hasLifeTag,
  isLifeTag,
  goalCategoryForLifeArea,
} from "@/lib/life-area-sync";
import {
  lifeProjectFromTyped,
  lifeSideOfProject,
  withProjectTags,
  withSingleProjectTag,
  splitTagsByProject,
  projectAfterRetag,
  projectIdFromTags,
} from "@/lib/project-tags";
import { entityId, isoDate, isoDateTime, noteBody, refusal, shortText, title as titleField } from "@/lib/validation";
import {
  dayIn,
  hourIn,
  movedTo as movedToDay,
  onDay,
  planOf,
  setDate,
  statusChange,
  type DatesPatch,
} from "@/lib/task-dates";
import { TICKET_URL_MAX, cleanTicketUrl } from "@/lib/ticket-link";
import { keptLink } from "@/lib/share/link";
import { ticketUrlFromInput } from "@/lib/jira/connection-server";
import { statusLockOf } from "@/lib/jira/status-lock-server";
import { mergeText, wasSeen } from "@/lib/merge-text";
import { MAX_SUBTASKS, type SubtaskChange } from "@/lib/subtask-changes";

const omniSchema = z.object({
  text: z.string().min(1),
  type: z.enum(["task", "habit", "goal", "note"]),
  projectId: z.string().nullable().optional(),
  /** Null is no day, said on purpose. Left out, the setting decides. */
  due: z.string().nullable().optional(),
  priority: z.enum(["low", "med", "high"]).optional(),
  goalCategory: z.enum(["personal", "work"]).optional(),
  // The view, not a collapsed area: capturing in Both must be able to attach
  // both life tags, which "personal" | "work" can't express.
  lifeView: z.enum(["personal", "work", "both"]).optional(),
  tagIds: z.array(z.string()).optional(),
});

/**
 * Why a capture can't go where its tags file it: into a project of somebody
 * else's that this person can only look at. Asked before anything is made, so
 * a capture for two projects lands in both or in neither.
 */
async function captureRefusal(
  userId: string,
  tagIds: string[],
  projectId: string | null | undefined,
  tags: Tag[],
): Promise<string | null> {
  const named = splitTagsByProject(tagIds, tags).flatMap(
    (bucket) => bucket.projectId ?? [],
  );
  for (const id of named.length ? named : [projectId]) {
    const refused = id ? addRefusal(await getProject(userId, id)) : null;
    if (refused) return refused;
  }
  return null;
}

/** ", Ana and Leo will see it": who else opens the projects something just went into. Empty when nobody does. A label of one's own doesn't go into somebody else's project, and that is said too. */
function seenBy(
  projects: (Project | null)[],
  askedTagIds: string[],
  tags: Tag[],
): string {
  const others = [...new Set(projects.flatMap((p) => othersIn(p) ?? []))];
  if (!others.length) return "";
  const joined = projects.some((p) => p?.sharing && p.sharing.role !== "owner");
  // A tag made by this capture is in no list yet, and is always a label.
  const labels = askedTagIds.some((id) => {
    const tag = tags.find((t) => t.id === id);
    return !tag?.projectId && !isLifeTag(tag?.name ?? "");
  });
  const without = joined && labels ? " without your own tags" : "";
  return `, ${others.join(" and ")} will see it${without}`;
}

export async function createFromOmni(
  input: z.infer<typeof omniSchema>,
): Promise<
  ActionResult<{
    id: string;
    /** Every task the capture made: one per project its tags named. */
    ids?: string[];
    label: string;
    lifeArea: EntityLifeArea;
  }>
> {
  const parsed = omniSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };

  const {
    text,
    type,
    projectId,
    due: dueOverride,
    priority: priorityOverride,
    goalCategory,
    lifeView,
    tagIds: pickedTagIds,
  } = parsed.data;
  const userId = await requireUserId();
  const settings = await getSettings(userId);
  const tags = await listTags(userId);
  const { timeZone, today: td } = await userToday();
  const p = parseOmni(
    text,
    tags,
    undefined,
    { dateOrder: settings?.dateOrder },
    timeZone,
  );
  // A stale client can send ids of tags/projects deleted since its last render —
  // silently drop dead links instead of persisting dangling references.
  const validPickedTagIds = (pickedTagIds ?? []).filter((id) =>
    tags.some((t) => t.id === id),
  );
  if (type === "task") {
    const refused = await captureRefusal(
      userId,
      [...validPickedTagIds, ...p.tagIds],
      projectId,
      tags,
    );
    if (refused) return { ok: false, error: refused };
    const named =
      projectIdFromTags([...validPickedTagIds, ...p.tagIds], tags) ??
      (projectId ? (await getProject(userId, projectId))?.id : null) ??
      lifeProjectFromTyped(p.tagIds, tags, await listOwnProjects(userId))?.id;
    const loose = named ? null : await looseRefusal(userId, settings);
    if (loose) return { ok: false, error: loose };
  }
  const newTagIds = await ensureTags(userId, p.newTagNames);
  const view = lifeView ?? "personal";
  // Every item leaves here carrying a life tag — that's the only thing the
  // personal/work split reads from.
  const askedTagIds = [
    ...new Set([...validPickedTagIds, ...p.tagIds, ...newTagIds]),
  ];
  const tagIds = withLifeTags(
    // A joined project's other tags go on its tasks only.
    type === "task" ? askedTagIds : ownTagIds(askedTagIds, tags),
    view,
    tags,
  );
  const title = p.title || text.trim();

  if (type === "task") {
    const due =
      p.due ??
      (dueOverride === undefined
        ? // Days of work were typed and no due date: it has none.
          p.start || p.end
          ? null
          : defaultDue(null, settings?.defaultDueToday ?? true, td)
        : dueOverride);
    const named = autoTaskTitle(title, p.description);

    // Tags from two projects mean two pieces of work. Rather than pick a
    // winner, the capture becomes one task per project, each carrying only
    // that project's tags — see docs/tags-and-projects.md.
    const buckets = splitTagsByProject(tagIds, tags);
    const scoped = projectId ? await getProject(userId, projectId) : null;
    // "#personal" or "#work" typed files into the Personal or Work project,
    // like a project tag; the life tag the view adds on its own never does.
    const typedLife = p.tagIds.some((id) =>
      isLifeTag(tags.find((t) => t.id === id)?.name ?? ""),
    );
    // Only this person's own: somebody else's project called Work is not where "#work" goes.
    const lifeProject =
      typedLife && buckets.length === 1 && !buckets[0].projectId
        ? lifeProjectFromTyped(p.tagIds, tags, await listOwnProjects(userId))
        : null;

    const created: Task[] = [];
    const targets: (Project | null)[] = [];
    for (const bucket of buckets) {
      // An untagged capture still files into the project you're looking at.
      const target = bucket.projectId
        ? await getProject(userId, bucket.projectId)
        : (lifeProject ?? scoped);
      // A task in a project wears the project's own tag, whichever of its tags was typed.
      const bucketTags = withProjectLifeTags(
        withProjectTags(
          bucket.projectId
            ? bucket.tagIds
            : withSingleProjectTag(bucket.tagIds, target?.id ?? null, tags),
          target,
          tags,
        ),
        // A project named Personal or Work is that side, whatever its stored side says.
        (target && lifeSideOfProject(target.title)) ?? target?.lifeArea,
        tags,
      );
      const task = await insertTask({
        userId,
        title: named.title,
        description: named.description,
        tagIds: bucketTags,
        // A "!high" in the text is the more specific instruction, so it wins
        // over whatever the picker is showing — the picker hides itself then.
        priority: p.hasPriorityToken
          ? p.priority
          : (priorityOverride ?? p.priority),
        status: "todo",
        due,
        start: p.start,
        end: p.end,
        projectId: target?.id ?? null,
        goalId: null,
        lifeArea: deriveLifeAreaFromTags(bucketTags, tags),
        order: -Date.now(),
        createdAt: td,
        completedAt: null,
      });
      if (!task) continue;
      created.push(task);
      targets.push(target);
    }
    // Closed to them between the check above and here.
    if (!created.length) return { ok: false, error: VIEW_ONLY };

    // Every project that took a task, however it was filed, so its progress and goal move.
    const filed = new Set(
      created.map((t) => t.projectId).filter((id): id is string => Boolean(id)),
    );
    for (const id of filed) await syncGoalsForProject(userId, id);

    revalidatePath("/", "layout");
    const label =
      (created.length > 1
        ? `Task added to ${created.length} projects`
        : "Task added") + seenBy(targets, askedTagIds, tags);
    return {
      ok: true,
      data: {
        id: created[0].id,
        ids: created.map((t) => t.id),
        label,
        lifeArea: created[0].lifeArea,
      },
      // Undo removes every copy the capture made, not just the first.
      undo: {
        type: "create",
        entity: "task",
        snapshot: created.map((t) => t.id).join(","),
      },
    };
  }

  if (type === "note") {
    const noteParsed = parseNoteCapture(text, tags, undefined, timeZone);
    const noteTagIds = withLifeTags(
      ownTagIds(
        [...validPickedTagIds, ...noteParsed.tagIds, ...newTagIds],
        tags,
      ),
      view,
      tags,
    );
    const note = await insertNote({
      userId,
      title: noteParsed.title,
      body: noteParsed.body,
      tagIds: noteTagIds,
      pinned: false,
      lifeArea: deriveLifeAreaFromTags(noteTagIds, tags),
      createdAt: td,
      updatedAt: td,
    });
    revalidatePath("/", "layout");
    const read = readIn(noteTagIds, tags, await listProjects(userId));
    return {
      ok: true,
      data: {
        id: note.id,
        label: `Note saved${seenBy(read, [], tags)}`,
        lifeArea: note.lifeArea,
      },
      undo: { type: "create", entity: "note", snapshot: note.id },
    };
  }

  if (type === "habit") {
    const habit = await insertHabit({
      userId,
      name: title,
      color: "oklch(0.6 0.13 155)",
      frequency: { type: "daily", target: 1 },
      order: 999,
      archived: false,
      goalIds: [],
      goalTargetStreak: null,
      tagIds,
      lifeArea: deriveLifeAreaFromTags(tagIds, tags),
      createdAt: td,
    });
    revalidatePath("/", "layout");
    return {
      ok: true,
      data: { id: habit.id, label: "Habit created", lifeArea: habit.lifeArea },
      undo: { type: "create", entity: "habit", snapshot: habit.id },
    };
  }

  // The life area you captured from says which side of life a goal is on —
  // but only as a default. Typing "#work" while in the Personal view is the
  // more specific instruction and wins, which is why this looks for a life tag
  // that was actually asked for rather than one the view supplied.
  //
  // (This used to be "the column you captured from". Goals shows both columns
  // at once, so clicking one to aim the capture bar was state you could set
  // and never see; the life view supplies the default now.)
  const askedForLife = hasLifeTag(
    [...validPickedTagIds, ...p.tagIds, ...newTagIds],
    tags,
  );
  const goalTagIds =
    goalCategory && !askedForLife
      ? setLifeTags(tagIds, goalCategory, tags)
      : tagIds;
  const goalLife = deriveLifeAreaFromTags(goalTagIds, tags);
  const category = goalCategoryForLifeArea(goalLife);
  const existingGoals = await listGoals(userId);
  const goal = await insertGoal({
    userId,
    title,
    category,
    metricLabel: "",
    progress: 0,
    // A goal has a day, never an hour: "by friday 5pm" is due Friday.
    targetDate: (p.due ?? p.end ?? p.start)?.slice(0, 10) ?? null,
    trackTagIds: [],
    tagIds: goalTagIds,
    lifeArea: goalLife,
    order: nextGoalOrder(existingGoals, category),
    createdAt: td,
  });
  revalidatePath("/", "layout");
  return {
    ok: true,
    data: { id: goal.id, label: "Goal set", lifeArea: goal.lifeArea },
    undo: { type: "create", entity: "goal", snapshot: goal.id },
  };
}

const addTaskSchema = z.object({
  text: z.string().min(1),
  due: z.string().nullable().optional(),
  priority: z.enum(["low", "med", "high"]).optional(),
  projectId: z.string().nullable().optional(),
  lifeView: z.enum(["personal", "work", "both"]).optional(),
});

export async function addTask(
  input: z.infer<typeof addTaskSchema>,
): Promise<ActionResult<Task>> {
  const parsed = addTaskSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };

  const userId = await requireUserId();
  const tags = await listTags(userId);
  const settings = await getSettings(userId);
  const { timeZone, today: td } = await userToday();
  const p = parseOmni(
    parsed.data.text,
    tags,
    undefined,
    { dateOrder: settings?.dateOrder },
    timeZone,
  );
  const refused = await captureRefusal(
    userId,
    p.tagIds,
    parsed.data.projectId,
    tags,
  );
  if (refused) return { ok: false, error: refused };
  const inProject =
    projectIdFromTags(p.tagIds, tags) ??
    (parsed.data.projectId
      ? (await getProject(userId, parsed.data.projectId))?.id
      : null);
  const loose = inProject ? null : await looseRefusal(userId, settings);
  if (loose) return { ok: false, error: loose };
  const newTagIds = await ensureTags(userId, p.newTagNames);
  const tagIds = withLifeTags(
    [...new Set([...p.tagIds, ...newTagIds])],
    parsed.data.lifeView ?? "personal",
    tags,
  );
  // A project tag in the text wins; otherwise the caller's project, if it
  // still exists (stale clients can point at a deleted one).
  const taggedProjectId = projectIdFromTags(tagIds, tags);
  const project = taggedProjectId
    ? await getProject(userId, taggedProjectId)
    : parsed.data.projectId
      ? await getProject(userId, parsed.data.projectId)
      : null;
  // Same rule as quick capture: a task filed under a project carries that
  // project's tag, whether the project came from the text or from the view.
  const finalTagIds = withProjectTags(tagIds, project, tags);
  const named = autoTaskTitle(p.title, p.description);
  const task = await insertTask({
    userId,
    title: named.title,
    description: named.description,
    tagIds: finalTagIds,
    // A "!high" in the text is the more specific instruction, so it wins over
    // whatever the picker is showing — the picker hides itself in that case.
    priority: p.hasPriorityToken
      ? p.priority
      : (parsed.data.priority ?? p.priority),
    status: "todo",
    // Respect "default due today" — this used to hardcode today, so turning
    // the setting off changed nothing.
    due:
      parsed.data.due ??
      (p.start || p.end
        ? p.due
        : defaultDue(p.due, settings?.defaultDueToday ?? true, td)),
    start: p.start,
    end: p.end,
    projectId: project?.id ?? null,
    goalId: null,
    lifeArea: deriveLifeAreaFromTags(finalTagIds, tags),
    order: -Date.now(),
    createdAt: td,
    completedAt: null,
  });
  if (!task) return { ok: false, error: VIEW_ONLY };
  revalidatePath("/", "layout");
  return {
    ok: true,
    data: task,
    undo: { type: "create", entity: "task", snapshot: task.id },
  };
}

/** Why this person can't change this task's status, or null: it is somebody else's to move, or its ticket is. */
async function statusRefusal(
  userId: string,
  task: Task,
): Promise<string | null> {
  return taskRefusal(task, "tick") ?? statusLockOf(userId, task);
}

export async function toggleTask(
  id: string,
  wantDone?: boolean,
): Promise<ActionResult> {
  const want = z.boolean().optional().safeParse(wantDone);
  if (!want.success) return { ok: false, error: "Invalid input" };
  const userId = await requireUserId();
  const task = await getTask(userId, id);
  if (!task) return { ok: false, error: "Not found" };
  const isDone = task.status === "done";
  const done = want.data ?? !isDone;
  // Somebody else's ticket: its status follows Jira and is not changed here.
  const lock = done !== isDone ? await statusRefusal(userId, task) : null;
  if (lock) return { ok: false, error: lock };
  // A click on an old screen says which way it wanted the task. Already there: keep the date, and send the real state.
  if (done !== isDone) {
    const { today: td } = await userToday();
    const saved = await updateTask(
      userId,
      id,
      statusChange(task, done ? "done" : "todo", td),
    );
    if (!saved) return { ok: false, error: GONE };
    if (task.projectId) await syncGoalsForProject(userId, task.projectId);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function renameTask(
  id: string,
  title: string,
): Promise<ActionResult> {
  const parsedTitle = titleField.safeParse(title);
  if (!parsedTitle.success) return { ok: false, error: "Invalid title" };
  const userId = await requireUserId();
  const task = await getTask(userId, id);
  if (!task) return { ok: false, error: "Not found" };
  const refused = taskRefusal(task, "edit");
  if (refused) return { ok: false, error: refused };
  if (!(await updateTask(userId, id, { title: parsedTitle.data }))) {
    return { ok: false, error: GONE };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteTaskAction(id: string): Promise<ActionResult> {
  const userId = await requireUserId();
  const task = await getTask(userId, id);
  if (!task) return { ok: false, error: "Not found" };
  const refused = taskRefusal(task, "remove");
  if (refused) return { ok: false, error: refused };
  if (!(await removeTask(userId, id))) return { ok: false, error: GONE };
  revalidatePath("/", "layout");
  return {
    ok: true,
    undo: { type: "delete", entity: "task", snapshot: task },
  };
}

export async function moveTaskStatus(
  id: string,
  status: "todo" | "doing" | "done",
): Promise<ActionResult> {
  // Runtime-guard the status: the TS union doesn't constrain the deserialized
  // action argument, so a crafted call could otherwise $set an arbitrary string.
  if (status !== "todo" && status !== "doing" && status !== "done") {
    return { ok: false, error: "Invalid status" };
  }
  const userId = await requireUserId();
  const task = await getTask(userId, id);
  if (!task) return { ok: false, error: "Not found" };
  const lock = task.status !== status ? await statusRefusal(userId, task) : null;
  if (lock) return { ok: false, error: lock };
  // A click on an old screen: already there keeps the date, and still repairs the goal above it.
  if (task.status !== status) {
    const { today: td } = await userToday();
    const saved = await updateTask(userId, id, statusChange(task, status, td));
    if (!saved) return { ok: false, error: GONE };
  }
  if (task.projectId) await syncGoalsForProject(userId, task.projectId);
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Move a card on the board: its column, and where it sits in that column.
 *
 * The position needs writing down or it isn't real. The board used to reorder
 * a column in local state only, so the arrangement survived exactly until the
 * next render from the server and then snapped back to whatever order the
 * query returned — a card dragged to the top of a column reappeared in the
 * middle, which looks identical to the drop having gone wrong.
 *
 * Both affected columns are renumbered from 0, rather than trying to squeeze
 * the moved card between two neighbours. `order` starts life as a creation
 * stamp, so the values in a column are far apart and arbitrary; renumbering
 * the ones the user just arranged makes the stored order mean what the board
 * shows, for those columns, from then on.
 */
export async function moveTaskOnBoard(input: {
  id: string;
  status: "todo" | "doing" | "done";
  /** The target column's task ids, in the order they now appear. */
  columnIds: string[];
  /** The column the card came from, if it changed. */
  fromColumnIds?: string[];
}): Promise<ActionResult> {
  const parsed = z
    .object({
      id: z.string().min(1).max(100),
      status: z.enum(["todo", "doing", "done"]),
      columnIds: z.array(z.string().min(1).max(100)).max(500),
      fromColumnIds: z.array(z.string().min(1).max(100)).max(500).optional(),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const { id, status, columnIds, fromColumnIds } = parsed.data;

  const userId = await requireUserId();
  const task = await getTask(userId, id);
  if (!task) return { ok: false, error: "Not found" };
  // Reordering within its column is fine; another column is not, for somebody else's ticket.
  const lock =
    task.status !== status
      ? await statusRefusal(userId, task)
      : taskRefusal(task, "edit");
  if (lock) return { ok: false, error: lock };

  if (task.status !== status) {
    const { today: td } = await userToday();
    const saved = await updateTask(userId, id, statusChange(task, status, td));
    if (!saved) return { ok: false, error: GONE };
  }

  // Renumber. Ids the client sent that no longer exist are skipped rather than
  // refused: a stale card in the list shouldn't cost the user the whole move.
  //
  // One read for every id in both columns (up to 500 + 500), then one write
  // for whichever of them actually moved — not a getTask/updateTask round
  // trip per id, which is what made dragging a card in a long column cost as
  // many round trips as the column had cards.
  const touchedIds = [...columnIds, ...(fromColumnIds ?? [])];
  const existingById = new Map(
    (await getTasksByIds(userId, touchedIds)).map((t) => [t.id, t]),
  );
  const orderUpdates: { id: string; patch: Parameters<typeof updateTask>[2] }[] =
    [];
  for (const ids of [columnIds, fromColumnIds ?? []]) {
    for (const [index, taskId] of ids.entries()) {
      const existing = existingById.get(taskId);
      if (!existing || existing.order === index) continue;
      orderUpdates.push({ id: taskId, patch: { order: index } });
    }
  }
  if (orderUpdates.length) await updateTasks(userId, orderUpdates);

  if (task.projectId) await syncGoalsForProject(userId, task.projectId);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function undoCreate(
  entity: string,
  id: string,
): Promise<ActionResult> {
  const userId = await requireUserId();
  // A capture tagged for several projects creates one task each, so undo has
  // to take them all back — the snapshot is a comma-joined list.
  const ids = String(id).split(",").filter(Boolean).slice(0, 50);
  if (entity === "task") {
    for (const one of ids) await removeTask(userId, one);
  } else if (entity === "note") {
    for (const one of ids) await deleteNote(userId, one);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function undoDeleteTask(snapshot: string): Promise<ActionResult> {
  const userId = await requireUserId();
  // Cap the payload before parsing — the snapshot is client-echoed, so bound it.
  if (typeof snapshot !== "string" || snapshot.length > 100_000) {
    return { ok: false, error: "Invalid snapshot" };
  }
  let task: Task;
  try {
    task = JSON.parse(snapshot);
    if (!task || typeof task !== "object") throw new Error("not an object");
  } catch {
    return { ok: false, error: "Invalid snapshot" };
  }
  // Linked entities may have been deleted since the snapshot was taken —
  // restore the task without the dead links.
  const [tags, goals] = await Promise.all([
    listTags(userId),
    listGoals(userId),
  ]);
  const project = task.projectId
    ? await getProject(userId, task.projectId)
    : null;
  const restored = await insertTask({
    ...task,
    _id: task.id,
    userId,
    projectId: project ? task.projectId : null,
    goalId: goals.some((g) => g.id === task.goalId) ? task.goalId : null,
    tagIds: (task.tagIds ?? []).filter((id) => tags.some((t) => t.id === id)),
    // The snapshot is echoed back by the browser, so its links are vetted again.
    ticketUrl: cleanTicketUrl(task.ticketUrl),
    sourceUrl: keptLink(task.sourceUrl),
  });
  if (!restored) return { ok: false, error: addRefusal(project) ?? GONE };
  revalidatePath("/", "layout");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Bulk edits
//
// One action rather than N calls from the client: N server actions would be
// N round trips, N revalidations and N chances to half-apply. These loop
// server-side and revalidate once, and they reuse exactly the rules the
// single-task paths use — a bulk move has to rewrite project tags and life
// tags the same way dragging one task does, or the two ways of doing the same
// thing would disagree.

const DATES = ["due", "start", "end"] as const;

const bulkUpdateSchema = z.object({
  ids: z.array(entityId).min(1).max(200),
  priority: z.enum(["low", "med", "high"]).optional(),
  status: z.enum(["todo", "doing", "done"]).optional(),
  /** null moves them out of every project. */
  projectId: entityId.nullable().optional(),
  /** null clears it. A day alone keeps the hour each task has. */
  due: isoDateTime.nullable().optional(),
  start: isoDateTime.nullable().optional(),
  end: isoDateTime.nullable().optional(),
  /** Puts them on this day, plan and all. See movedTo in lib/task-dates.ts. */
  day: isoDate.optional(),
  addTagIds: z.array(entityId).max(50).optional(),
  removeTagIds: z.array(entityId).max(50).optional(),
});

export type BulkTaskPatch = z.infer<typeof bulkUpdateSchema>;

export async function bulkUpdateTasks(input: BulkTaskPatch): Promise<
  ActionResult<{
    updated: number;
    leftToJira: number;
    /** Shared tasks this person may not change this way, left as they were, and why. */
    refused: number;
    why: string | null;
    /** Who can see the ones that went into a shared project. */
    said?: string;
  }>
> {
  const parsed = bulkUpdateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };

  const { ids, priority, status, projectId, day, addTagIds, removeTagIds } =
    parsed.data;
  const dates = DATES.filter((which) => parsed.data[which] !== undefined);
  const touchesSomething =
    priority !== undefined ||
    status !== undefined ||
    projectId !== undefined ||
    day !== undefined ||
    dates.length > 0 ||
    addTagIds?.length ||
    removeTagIds?.length;
  if (!touchesSomething) return { ok: false, error: "Nothing to update" };

  const userId = await requireUserId();
  const tags = await listTags(userId);

  // A stale client can name a project deleted since it last rendered. Refuse
  // rather than quietly dropping every selected task out of its project.
  const target =
    projectId !== undefined && projectId !== null
      ? await getProject(userId, projectId)
      : null;
  if (projectId && !target) {
    return { ok: false, error: "That project no longer exists" };
  }

  const { today: td } = await userToday();
  // Only tag ids that still exist — same guard updateTaskDetail applies.
  const add = (addTagIds ?? []).filter((id) => tags.some((t) => t.id === id));
  const remove = new Set(removeTagIds ?? []);

  // Both ends of every move need their goal progress recomputed, but a project
  // that appears fifty times only needs it once.
  const projectsToSync = new Set<string>();

  // One read for the whole selection (up to 200 ids), instead of a getTask
  // per id — that loop was the round trip that scaled with selection size.
  const tasksById = new Map(
    (await getTasksByIds(userId, ids)).map((t) => [t.id, t]),
  );
  const patches: { id: string; patch: Parameters<typeof updateTask>[2] }[] = [];
  // Tasks whose ticket is somebody else's keep the status Jira gives them; the rest of the batch still applies.
  let leftToJira = 0;
  let refused = 0;
  let why: string | null = null;
  // Read once, and only when one of them would be left without a project.
  let loose: Promise<string | null> | null = null;
  // Every task here goes to one project: the one picked, or the one a tag names.
  let movedTo: Project | null = null;
  const moved: Task[] = [];

  for (const id of ids) {
    const task = tasksById.get(id);
    if (!task) continue;

    const taggedWith = [...add, ...remove].flatMap(
      (tagId) => tags.find((t) => t.id === tagId) ?? [],
    );
    const no =
      taskRefusal(task, "edit") ??
      (status !== undefined && status !== task.status
        ? taskRefusal(task, "tick")
        : null) ??
      (projectId !== undefined ? moveRefusal(task, target) : null) ??
      taggedWith.map((tag) => tagRefusal(task, tag)).find(Boolean);
    if (no) {
      refused += 1;
      why ??= no;
      continue;
    }

    const patch: Parameters<typeof updateTask>[2] = {};
    if (priority !== undefined) patch.priority = priority;
    if (day) Object.assign(patch, movedToDay(task, day));
    for (const which of dates) {
      const now = { ...task, ...patch };
      const had = which === "due" ? now.due : planOf(now)[which];
      const date = parsed.data[which]!;
      Object.assign(
        patch,
        setDate(now, which, date?.length === 10 ? onDay(date, had) : date),
      );
    }
    const locked =
      status !== undefined && status !== task.status && (await statusLockOf(userId, task));
    if (locked) leftToJira += 1;
    else if (status !== undefined && status !== task.status) {
      Object.assign(patch, statusChange({ ...task, ...patch }, status, td));
    }

    const retagging = add.length > 0 || remove.size > 0;
    if (retagging || projectId !== undefined) {
      let tagIds = task.tagIds.filter((t) => !remove.has(t));
      for (const t of add) if (!tagIds.includes(t)) tagIds.push(t);

      // An explicit project wins; otherwise a project tag that came in with
      // `add` files the task, exactly as toggling that tag on its own would.
      const nextProjectId =
        projectId !== undefined ? projectId : projectAfterRetag(tagIds, task, tags);

      if (task.projectId && !nextProjectId) {
        loose ??= looseRefusal(userId);
        const stays = await loose;
        if (stays) {
          refused += 1;
          why ??= stays;
          continue;
        }
      }

      tagIds = withSingleProjectTag(tagIds, nextProjectId, tags);
      if (nextProjectId && nextProjectId !== task.projectId) {
        const dest =
          target && target.id === nextProjectId
            ? target
            : await getProject(userId, nextProjectId);
        const stays = moveRefusal(task, dest);
        if (stays) {
          refused += 1;
          why ??= stays;
          continue;
        }
        // The project decides the side of life now — a task in a work project
        // is work, whatever it used to carry.
        tagIds = withProjectTags(
          withProjectLifeTags(tagIds, dest?.lifeArea, tags),
          dest,
          tags,
        );
        movedTo = dest;
        moved.push(task);
      }

      patch.tagIds = tagIds;
      patch.lifeArea = deriveLifeAreaFromTags(tagIds, tags);
      patch.projectId = nextProjectId;

      if (task.projectId && task.projectId !== nextProjectId) {
        projectsToSync.add(task.projectId);
      }
      if (nextProjectId) projectsToSync.add(nextProjectId);
    } else if (task.projectId) {
      // Status and priority feed project progress too.
      projectsToSync.add(task.projectId);
    }

    // A status it already has leaves nothing to write.
    if (Object.keys(patch).length) patches.push({ id, patch });
  }

  const updated = await updateTasks(userId, patches);

  // One fetch of projects/habits/habitEntries/tasks shared across every
  // touched project, instead of that fetch repeated per project.
  await syncGoalsForProjects(userId, [...projectsToSync]);
  revalidatePath("/", "layout");
  return {
    ok: true,
    data: {
      updated,
      leftToJira,
      refused,
      why,
      said: movedInto(movedTo, moved, tags),
    },
  };
}

const bulkDeleteSchema = z.object({
  ids: z.array(entityId).min(1).max(200),
});

/**
 * Delete several tasks, handing back one snapshot blob so a single UNDO on the
 * toast brings the whole batch back.
 */
export async function bulkDeleteTasks(
  input: z.infer<typeof bulkDeleteSchema>,
): Promise<
  ActionResult<{ deleted: number; refused: number; why: string | null }>
> {
  const parsed = bulkDeleteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };

  const userId = await requireUserId();
  const projectsToSync = new Set<string>();

  // One read for the whole selection, one delete for the whole selection —
  // not a getTask + deleteOne round trip per id.
  const tasksById = new Map(
    (await getTasksByIds(userId, parsed.data.ids)).map((t) => [t.id, t]),
  );
  let snapshots: Task[] = [];
  let refused = 0;
  let why: string | null = null;
  for (const id of parsed.data.ids) {
    const task = tasksById.get(id);
    if (!task) continue;
    const no = taskRefusal(task, "remove");
    if (no) {
      refused += 1;
      why ??= no;
      continue;
    }
    snapshots.push(task);
    if (task.projectId) projectsToSync.add(task.projectId);
  }
  // Refused ones only: the rows never leave the screen, and the reason is said once.
  if (!snapshots.length && why) return { ok: false, error: why };
  if (snapshots.length) {
    const asked = snapshots.map((t) => t.id);
    const gone = await deleteTasks(userId, asked);
    // An undo brings back what went, so it never holds a task that is still there.
    if (gone < asked.length) {
      const left = new Set(
        (await getTasksByIds(userId, asked)).map((t) => t.id),
      );
      snapshots = snapshots.filter((t) => !left.has(t.id));
    }
  }

  await syncGoalsForProjects(userId, [...projectsToSync]);
  revalidatePath("/", "layout");
  return {
    ok: true,
    data: { deleted: snapshots.length, refused, why },
    undo: { type: "delete", entity: "task", snapshot: snapshots },
  };
}

/** Restore a batch taken by bulkDeleteTasks. */
export async function undoDeleteTasks(snapshot: string): Promise<ActionResult> {
  const userId = await requireUserId();
  // Client-echoed, so bound it before parsing. 200 tasks of prose fit well
  // inside this; anything larger is not a batch this UI produced.
  if (typeof snapshot !== "string" || snapshot.length > 2_000_000) {
    return { ok: false, error: "Invalid snapshot" };
  }
  let batch: Task[];
  try {
    const raw = JSON.parse(snapshot);
    if (!Array.isArray(raw)) throw new Error("not an array");
    batch = raw.slice(0, 200);
  } catch {
    return { ok: false, error: "Invalid snapshot" };
  }

  const [tags, goals] = await Promise.all([
    listTags(userId),
    listGoals(userId),
  ]);

  const valid = batch.filter(
    (task): task is Task => !!task && typeof task === "object" && !!task.id,
  );
  // One getProject per distinct project referenced (each already deduped by
  // React's per-request cache for repeats), fetched in parallel instead of
  // sequentially awaiting a getProject before every single insert.
  const projectIds = [
    ...new Set(
      valid
        .map((t) => t.projectId)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
  const fetchedProjects = await Promise.all(
    projectIds.map((id) => getProject(userId, id)),
  );
  const projectsById = new Map(
    fetchedProjects
      .filter((p): p is NonNullable<typeof p> => !!p)
      .map((p) => [p.id, p] as const),
  );

  const projectsToSync = new Set<string>();
  const docs = valid.map((task) => {
    // Linked entities may have gone since the snapshot was taken — restore
    // without the dead links rather than resurrecting a dangling reference.
    const project = task.projectId ? projectsById.get(task.projectId) : null;
    if (project) projectsToSync.add(project.id);
    return {
      ...task,
      _id: task.id,
      userId,
      projectId: project ? task.projectId : null,
      goalId: goals.some((g) => g.id === task.goalId) ? task.goalId : null,
      tagIds: (task.tagIds ?? []).filter((id) => tags.some((t) => t.id === id)),
      ticketUrl: cleanTicketUrl(task.ticketUrl),
      sourceUrl: keptLink(task.sourceUrl),
    };
  });

  // One insertMany for the whole batch instead of a getProject + insertTask
  // round trip per task.
  const restored = docs.length ? await insertTasks(docs) : [];
  if (docs.length && !restored.length) return { ok: false, error: GONE };

  await syncGoalsForProjects(userId, [...projectsToSync]);
  revalidatePath("/", "layout");
  return { ok: true };
}

/** A task after a move, and what to say about it when other people now see it. */
type MovedTask = Task & { said?: string };

const setTaskProjectSchema = z.object({
  id: entityId,
  projectId: entityId.nullable(),
});

/**
 * Move a task into a project, or out of every project with `null`.
 *
 * Shared by the drag-between-groups gesture and the picker in the detail
 * panel, so both go through the same ownership checks and the same goal
 * resync.
 */
export async function setTaskProject(
  input: z.infer<typeof setTaskProjectSchema>,
): Promise<ActionResult<MovedTask>> {
  const parsed = setTaskProjectSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };

  const userId = await requireUserId();
  const existing = await getTask(userId, parsed.data.id);
  if (!existing) return { ok: false, error: "Not found" };

  // A stale client can name a project that was deleted since it last rendered;
  // refuse rather than quietly dropping the task out of every project.
  const project = parsed.data.projectId
    ? await getProject(userId, parsed.data.projectId)
    : null;
  if (parsed.data.projectId && !project) {
    return { ok: false, error: "That project no longer exists" };
  }

  const nextProjectId = project ? parsed.data.projectId : null;
  if (nextProjectId === existing.projectId) return { ok: true, data: existing };
  const refused =
    moveRefusal(existing, project) ??
    (nextProjectId ? null : await looseRefusal(userId));
  if (refused) return { ok: false, error: refused };

  // Tags and projectId are two views of one fact, so moving by drag or by the
  // picker has to rewrite the tags the same way tagging would.
  const tags = await listTags(userId);
  let tagIds = withProjectTags(
    withSingleProjectTag(existing.tagIds, nextProjectId, tags),
    project,
    tags,
  );
  // The project decides the side of life now, replacing whatever the task had.
  tagIds = withProjectLifeTags(tagIds, project?.lifeArea, tags);

  const updated = await updateTask(userId, parsed.data.id, {
    projectId: nextProjectId,
    tagIds,
    lifeArea: deriveLifeAreaFromTags(tagIds, tags),
  });
  if (!updated) return { ok: false, error: GONE };

  // Goal progress rolls up per project, so both ends of the move resettle.
  if (existing.projectId) await syncGoalsForProject(userId, existing.projectId);
  if (nextProjectId) await syncGoalsForProject(userId, nextProjectId);

  revalidatePath("/", "layout");
  return {
    ok: true,
    data: { ...updated, said: movedInto(project, [existing], tags) },
  };
}

const hour = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const updateTaskDetailSchema = z.object({
  id: entityId,
  title: titleField.optional(),
  description: noteBody.optional(),
  tagIds: z.array(z.string()).max(50).optional(),
  priority: z.enum(["low", "med", "high"]).optional(),
  due: isoDateTime.nullable().optional(),
  // Only the part clicked, laid on what is stored now, so an old panel can't write back an old date or time.
  dueDate: isoDate.optional(),
  dueTime: hour.nullable().optional(),
  startDate: isoDate.nullable().optional(),
  startTime: hour.nullable().optional(),
  endDate: isoDate.nullable().optional(),
  endTime: hour.nullable().optional(),
  /** The day it was finished, of a task that is. */
  finishedDate: isoDate.optional(),
  /** Puts it on this day, plan and all. See movedTo in lib/task-dates.ts. */
  day: isoDate.optional(),
  // A pasted link to the task's ticket; null or blank takes it off.
  ticketUrl: z.string().max(TICKET_URL_MAX).nullable().optional(),
});

export async function updateTaskDetail(
  input: z.infer<typeof updateTaskDetailSchema>,
): Promise<ActionResult<Task>> {
  const parsed = updateTaskDetailSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: refusal(parsed.error) };

  const {
    id,
    day,
    due,
    dueDate,
    dueTime,
    startDate,
    startTime,
    endDate,
    endTime,
    finishedDate,
    ...patch
  } = parsed.data;
  if (Object.keys(parsed.data).length < 2)
    return { ok: false, error: "Nothing to update" };

  const userId = await requireUserId();

  // Only a link that can be opened safely is ever stored: it ends up in an
  // href. A bare ticket number becomes a link on the user's saved Jira.
  if (patch.ticketUrl !== undefined) {
    const ticket = await ticketUrlFromInput(userId, patch.ticketUrl);
    if (!ticket.ok) return { ok: false, error: ticket.error };
    patch.ticketUrl = ticket.url;
  }

  const existing = await getTask(userId, id);
  if (!existing) return { ok: false, error: "Not found" };
  const refused = taskRefusal(existing, "edit");
  if (refused) return { ok: false, error: refused };
  if (existing.shared?.owner && patch.ticketUrl !== undefined) {
    return {
      ok: false,
      error: `Only ${existing.shared.owner} can link this task to a ticket.`,
    };
  }

  // One date at a time, each laid on what the ones before it left.
  let datePatch: DatesPatch = day ? movedToDay(existing, day) : {};
  for (const [which, date, time] of [
    ["due", due === null ? null : dueDate, dueTime],
    ["start", startDate, startTime],
    ["end", endDate, endTime],
  ] as const) {
    if (date === undefined && time === undefined) continue;
    const now = { ...existing, ...datePatch };
    const had = which === "due" ? now.due : planOf(now)[which];
    const on = date === undefined ? dayIn(had) : date;
    if (!on && time) {
      const error = which === "due" ? "Set a due date first" : "Pick a day first";
      return { ok: false, error };
    }
    const at = time === undefined ? hourIn(had) : time;
    const next = on && (at ? `${on}T${at}` : on);
    datePatch = { ...datePatch, ...setDate(now, which, next) };
  }
  if (due) datePatch = { ...datePatch, ...setDate(existing, "due", due) };

  if (finishedDate) {
    const { today } = await userToday();
    if (existing.status !== "done") {
      return { ok: false, error: "It is not finished yet" };
    }
    if (finishedDate > today) {
      return { ok: false, error: "That day is still to come" };
    }
  }

  // Drop tag ids that no longer exist (deleted since the client last rendered).
  let tagPatch: { tagIds: string[]; lifeArea: Task["lifeArea"] } | undefined;
  if (patch.tagIds !== undefined) {
    const tags = await listTags(userId);
    const tagIds = patch.tagIds.filter((tid) => tags.some((t) => t.id === tid));
    tagPatch = {
      tagIds,
      lifeArea: deriveLifeAreaFromTags(tagIds, tags),
    };
  }

  const normalized = {
    ...patch,
    ...datePatch,
    ...(finishedDate ? { completedAt: finishedDate } : {}),
    ...(tagPatch ?? {}),
    // Another ticket, or none: whose it is is not known until it is read.
    ...(patch.ticketUrl !== undefined && patch.ticketUrl !== existing.ticketUrl
      ? { ticketMine: null }
      : {}),
  };

  const updated = await updateTask(userId, id, normalized);
  if (!updated) return { ok: false, error: GONE };

  if (existing.projectId) await syncGoalsForProject(userId, existing.projectId);

  // Whole-app on purpose. Scoping this to the routes that "obviously" show a
  // task is a trap: every page renders its own Topbar, and that reads
  // day-done counts off the task list — so editing a due date here changes
  // what /habits and /notes should be showing too. Narrowing it left those
  // stale, and a stale number is a worse bug than an extra fetch.
  revalidatePath("/", "layout");
  return { ok: true, data: updated };
}

const saveTaskWordsSchema = z
  .object({
    id: entityId,
    /** What the stored text may have been when these words were written, newest last. */
    over: z.array(noteBody).min(1).max(10),
  })
  .and(
    z.discriminatedUnion("field", [
      z.object({ field: z.literal("title"), value: titleField }),
      z.object({ field: z.literal("description"), value: noteBody }),
    ]),
  );

/**
 * A task's title or description, where other people write too. Written over what
 * its writer had seen, it is saved like any edit. When somebody else changed it
 * meanwhile, two descriptions go in together and a title is refused: neither
 * one ever replaces words its writer never saw.
 */
export async function saveTaskWords(
  input: z.infer<typeof saveTaskWordsSchema>,
): Promise<ActionResult<{ merged: boolean }>> {
  const parsed = saveTaskWordsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: refusal(parsed.error) };
  const { id, field, value, over } = parsed.data;
  const userId = await requireUserId();

  // Read again whenever another write got in between the read and the save.
  for (let attempt = 0; attempt < 5; attempt++) {
    const [task] = await getTasksByIds(userId, [id]);
    if (!task) return { ok: false, error: GONE };
    const refused = taskRefusal(task, "edit");
    if (refused) return { ok: false, error: refused };

    const stored = task[field];
    const merged = stored !== value && !wasSeen(stored, over);
    if (merged && field === "title") {
      // The page comes back with this answer, so the box shows the new name.
      revalidatePath("/", "layout");
      return {
        ok: false,
        error: `This was renamed to "${stored}" while you were typing. Yours is not saved.`,
      };
    }
    const text = merged ? mergeText(over[over.length - 1], stored, value) : value;
    if (!noteBody.safeParse(text).success) {
      return {
        ok: false,
        error:
          "Somebody else changed this while you were typing, and both texts together are too long. Copy yours before you close it.",
      };
    }
    const saved = await updateTask(
      userId,
      id,
      { [field]: text },
      { updatedAt: task.updatedAt },
    );
    if (saved) {
      revalidatePath("/", "layout");
      return { ok: true, data: { merged } };
    }
  }
  return {
    ok: false,
    error: "This task kept changing while saving. Your words are still here.",
  };
}

const subtaskId = z.string().min(1).max(64);
const subtaskTitle = shortText.min(1, "Required");
const changeTaskSubtaskSchema = z.object({
  id: entityId,
  change: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("add"), id: subtaskId, title: subtaskTitle }),
    z.object({ kind: z.literal("setDone"), id: subtaskId, done: z.boolean() }),
    z.object({ kind: z.literal("rename"), id: subtaskId, title: subtaskTitle }),
    z.object({ kind: z.literal("remove"), id: subtaskId }),
  ]),
});

/** One change to a task's checklist. One that no longer applies, because another tab or a chat got there first, is not an error. */
export async function changeTaskSubtask(input: {
  id: string;
  change: SubtaskChange;
}): Promise<ActionResult<Subtask[]>> {
  const parsed = changeTaskSubtaskSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const { id, change } = parsed.data;

  const userId = await requireUserId();
  const saved = await changeSubtask(userId, id, change);
  const task = saved ?? (await getTask(userId, id));
  if (!task) return { ok: false, error: "Not found" };
  const refused = saved ? null : taskRefusal(task, "edit");
  if (refused) return { ok: false, error: refused };
  // An add that isn't there didn't land, and a full list is the only reason it wouldn't.
  if (change.kind === "add" && !task.subtasks.some((s) => s.id === change.id)) {
    return { ok: false, error: `A task can hold ${MAX_SUBTASKS} subtasks.` };
  }

  revalidatePath("/", "layout");
  return { ok: true, data: task.subtasks };
}
