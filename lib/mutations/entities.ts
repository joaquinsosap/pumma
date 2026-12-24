/**
 * Where an entity is actually created, changed or removed.
 *
 * Three callers now write to the same rows: the UI's server actions, the
 * assistant's changeset apply, and the MCP server. They cannot each own a copy
 * of the invariants, because the invariants are not obvious and they are not
 * local. Creating a project also mints its flagship tag. Filing a task under
 * one moves its project tag and adds that flagship. Every entity carries a
 * life tag, and `lifeArea` is derived from the tags rather than set. A goal's
 * category mirrors its life area. A meeting's repeat rule has to be filled in
 * from a partial. Miss one and nothing throws: the row is simply subtly wrong,
 * in a way that shows up later as a project that will not count its tasks.
 *
 * This file was lifted out of lib/actions/changeset.ts unchanged. It is
 * deliberately not a "use server" module and knows nothing about sessions,
 * redirects or revalidation: it takes a userId and does the work. Each caller
 * supplies its own authorization and its own cache invalidation, which is the
 * part that genuinely differs between a form post and a JSON-RPC call.
 *
 * `resolve` exists for the assistant, whose changesets can reference a row
 * created earlier in the same batch by a temporary refId. Callers working with
 * ids that already exist pass `resolveExisting`.
 */
import { statusLockOf } from "@/lib/jira/status-lock-server";
import {
  deleteAgendaItem,
  insertAgendaItem,
  listAgenda,
  updateAgendaItem,
} from "@/lib/db/agenda";
import type { Subtask } from "@/lib/schemas";
import {
  dayIn,
  inOrder,
  setDates,
  statusChange,
  type AskedDates,
} from "@/lib/task-dates";
import { isoDateTime } from "@/lib/validation";
import type {
  ChangeEntity,
  CreateOp,
  OpFields,
  UpdateOp,
} from "@/lib/ai/changeset-schema";
import {
  listGoals,
  insertGoal,
  updateGoal,
  deleteGoal,
  nextGoalOrder,
} from "@/lib/db/goals";
import {
  insertProject,
  updateProject,
  deleteProject,
} from "@/lib/db/projects";
import {
  listHabits,
  insertHabit,
  updateHabit,
  deleteHabit,
} from "@/lib/db/habits";
import { listNotes } from "@/lib/db/notes";
import {
  deleteTag,
  detachTagFromProject,
  insertTag,
  listTags as listOwnTags,
} from "@/lib/db/tags";
import {
  deleteNote,
  deleteTask,
  ensureTags,
  getProject,
  getTask,
  insertNote,
  insertTask,
  listProjects,
  listTags,
  updateNote,
  updateTask,
} from "@/lib/sharing/access";
import { ownTagIds } from "@/lib/sharing/rules";
import { pickProjectColor } from "@/lib/project-colors";
import {
  deriveLifeAreaFromTags,
  goalCategoryForLifeArea,
  isLifeTag,
  setLifeTags,
} from "@/lib/life-area-sync";
import {
  lifeSideOfProject,
  projectIdFromTags,
  projectTagSlug,
  uniqueTagName,
  withProjectTags,
  withSingleProjectTag,
  withTagChange,
} from "@/lib/project-tags";

export const HABIT_COLOR = "oklch(0.6 0.13 155)";

/**
 * The resolver for callers whose ids are already real, which is everyone
 * except the assistant's multi-op changesets.
 */
export const resolveExisting = (
  _entity: ChangeEntity,
  ref?: string | null,
): string | null => ref ?? null;

export type Ctx = {
  td: string;
  tags: Awaited<ReturnType<typeof listTags>>;
  resolve: (entity: ChangeEntity, ref?: string | null) => string | null;
  touchedProjects: Set<string>;
};

/** Absent, null or blank all mean "not set / unchanged". */
const val = (v: string | null | undefined): string | null => (v ? v : null);

export async function applyCreate(
  userId: string,
  op: CreateOp,
  ctx: Ctx,
  // A task's checklist and ticket link, for callers beyond the assistant's schema; part of the one insert.
  extras?: { subtasks?: Subtask[]; ticketUrl?: string | null },
): Promise<{ id: string; title: string } | null> {
  const { td, tags, resolve } = ctx;
  const f = op.fields;
  const area = (val(f.lifeArea) ?? "personal") as "personal" | "work";

  switch (op.entity) {
    case "goal": {
      const tagIds = setLifeTags([], area, tags);
      const goals = await listGoals(userId);
      const category = goalCategoryForLifeArea(area);
      const g = await insertGoal({
        userId,
        title: val(f.title) ?? "Untitled goal",
        category,
        metricLabel: "",
        progress: 0,
        targetDate: val(f.date),
        trackTagIds: [],
        tagIds,
        lifeArea: deriveLifeAreaFromTags(tagIds, tags),
        order: nextGoalOrder(goals, category),
        createdAt: td,
      });
      return { id: g.id, title: g.title };
    }
    case "project": {
      // Personal and Work are their side and get no tag of their own, as when made by hand.
      const side = lifeSideOfProject(val(f.title) ?? "");
      const tagIds = setLifeTags([], side ?? area, tags);
      const projects = await listProjects(userId);
      const p = await insertProject({
        userId,
        title: val(f.title) ?? "Untitled project",
        description: f.description ?? "",
        color: pickProjectColor(projects),
        progress: 0,
        label: "0/0",
        goalId: resolve("goal", val(f.goalId)),
        tagIds,
        lifeArea: deriveLifeAreaFromTags(tagIds, tags),
        createdAt: td,
        start: dayIn(datesIn(f).start),
        due: dayIn(datesIn(f).due),
      });
      // Same rule as creating by hand: every other project gets a flagship tag.
      if (!side) {
        await insertTag(
          userId,
          uniqueTagName(
            projectTagSlug(p.title),
            tags.map((t) => t.name),
          ),
          { projectId: p.id, isProjectPrimary: true, color: p.color },
        );
      }
      ctx.touchedProjects.add(p.id);
      return { id: p.id, title: p.title };
    }
    case "habit": {
      const tagIds = setLifeTags([], area, tags);
      const goalIds = (f.goalIds ?? [])
        .map((r) => resolve("goal", r))
        .filter((id): id is string => id !== null);
      const h = await insertHabit({
        userId,
        name: val(f.title) ?? "Untitled habit",
        color: HABIT_COLOR,
        frequency: { type: val(f.frequency) ?? "daily", target: 1 },
        order: 999,
        archived: f.archived ?? false,
        goalIds,
        goalTargetStreak: null,
        tagIds,
        lifeArea: deriveLifeAreaFromTags(tagIds, tags),
        createdAt: td,
      });
      return { id: h.id, title: h.name };
    }
    case "task": {
      const named = await ensureTags(userId, f.tagNames ?? []);
      // The task carries its life tag and, when filed, the project's flagship, so the tag-driven model holds for AI-created rows too.
      const fresh = await listTags(userId);
      let projectId = resolve("project", val(f.projectId));
      if (!projectId) {
        // With no project named, a project's tag files the task there, as typing that tag in the bar does.
        const tagged = projectIdFromTags(named, fresh);
        // A tag can outlive its project, so only a project that still exists takes the task.
        if (tagged && (await getProject(userId, tagged))) projectId = tagged;
      }
      let tagIds = setLifeTags(named, area, fresh);
      if (projectId) {
        tagIds = withProjectTags(
          withSingleProjectTag(tagIds, projectId, fresh),
          await getProject(userId, projectId),
          fresh,
        );
        ctx.touchedProjects.add(projectId);
      }
      const t = await insertTask({
        userId,
        title: val(f.title) ?? "Untitled task",
        description: f.description ?? "",
        subtasks: extras?.subtasks ?? [],
        ticketUrl: extras?.ticketUrl ?? null,
        tagIds,
        priority: (val(f.priority) ?? "med") as "low" | "med" | "high",
        status: "todo",
        due: val(f.date),
        ...inOrder(
          { start: null, end: null, ...datesIn(f) },
          "start",
        ),
        projectId,
        goalId: null,
        lifeArea: deriveLifeAreaFromTags(tagIds, fresh),
        order: -Date.now(),
        createdAt: td,
        completedAt: null,
      });
      // A project this person can only look at takes nothing from them.
      return t && { id: t.id, title: t.title };
    }
    case "meeting": {
      // The repeat rule is filled in rather than passed through: the model
      // sends only what the user said, and the schema underneath wants every
      // key. `date` is the series start when it repeats, which is why a
      // meeting with a rule and no date still gets today rather than null.
      const repeat = f.repeat
        ? {
            freq: f.repeat.freq,
            interval: f.repeat.interval ?? 1,
            byWeekday: f.repeat.byWeekday ?? [],
            until: val(f.repeat.until),
            count: f.repeat.count ?? null,
          }
        : null;
      const m = await insertAgendaItem({
        userId,
        time: val(f.time) ?? "09:00",
        title: val(f.title) ?? "Untitled meeting",
        sub: "",
        color: area === "work" ? "var(--projects)" : "var(--calendar)",
        lifeArea: area,
        date: val(f.date) ?? td,
        kind: "meeting",
        durationMins: f.durationMins ?? 30,
        notes: f.description ?? "",
        recurrence: repeat,
        exceptions: [],
      });
      return { id: m.id, title: m.title };
    }
    case "note": {
      const named = await ensureTags(userId, f.tagNames ?? []);
      const fresh = await listTags(userId);
      const tagIds = setLifeTags(ownTagIds(named, fresh), area, fresh);
      const n = await insertNote({
        userId,
        title: val(f.title) ?? "Untitled note",
        // Scaffolding: an empty body is the normal case, not a failure.
        body: f.description ?? "",
        tagIds,
        pinned: false,
        lifeArea: deriveLifeAreaFromTags(tagIds, fresh),
        createdAt: td,
        updatedAt: td,
      });
      return { id: n.id, title: n.title };
    }
  }
}

/** The dates an op names. What a model wrote that is not a date counts as not said. */
function datesIn(f: OpFields): AskedDates {
  const read = (date?: string | null) =>
    date && isoDateTime.safeParse(date).success ? date.slice(0, 16) : undefined;
  return Object.fromEntries(
    Object.entries({
      start: read(f.startDate),
      end: read(f.endDate),
      due: val(f.date) ?? undefined,
    }).filter(([, date]) => date !== undefined),
  );
}

/** Applies an update and returns the patch that reverses it, or null. */
export async function applyUpdate(
  userId: string,
  op: UpdateOp,
  // Takes `td` now, because completing a task stamps the date it was
  // completed, and "today" is the caller's day rather than the server's.
  ctx: Ctx,
  // Tags to put on and take off a task, by id and already checked, for callers beyond the assistant's schema.
  // Dates the same way, where null takes one off.
  extras?: {
    retag?: { add: string[]; remove: string[] };
    dates?: AskedDates;
  },
): Promise<Record<string, unknown> | null> {
  const { tags, resolve } = ctx;
  const f = op.fields;
  const patch: Record<string, unknown> = {};
  const before: Record<string, unknown> = {};

  const applyLife = (
    currentTagIds: string[],
    current: { lifeArea: string; tagIds: string[] },
  ) => {
    const area = val(f.lifeArea);
    if (!area) return;
    const tagIds = setLifeTags(
      currentTagIds,
      area as "personal" | "work",
      tags,
    );
    patch.tagIds = tagIds;
    patch.lifeArea = deriveLifeAreaFromTags(tagIds, tags);
    if (before.tagIds === undefined) before.tagIds = current.tagIds;
    before.lifeArea = current.lifeArea;
  };

  switch (op.entity) {
    case "goal": {
      const current = (await listGoals(userId)).find((g) => g.id === op.id);
      if (!current) return null;
      if (val(f.title)) {
        patch.title = f.title;
        before.title = current.title;
      }
      if (val(f.date)) {
        patch.targetDate = f.date;
        before.targetDate = current.targetDate;
      }
      applyLife(current.tagIds, current);
      if (patch.lifeArea) {
        patch.category = goalCategoryForLifeArea(
          patch.lifeArea as "personal" | "work" | "both",
        );
        before.category = current.category;
      }
      return (await updateGoal(userId, op.id, patch)) ? before : null;
    }
    case "project": {
      const current = (await listProjects(userId)).find((p) => p.id === op.id);
      if (!current) return null;
      if (val(f.title)) {
        patch.title = f.title;
        before.title = current.title;
      }
      if (val(f.description)) {
        patch.description = f.description;
        before.description = current.description;
      }
      if (val(f.goalId)) {
        patch.goalId = resolve("goal", f.goalId);
        before.goalId = current.goalId;
      }
      const { start, due } = { ...datesIn(f), ...extras?.dates };
      if (start !== undefined) {
        patch.start = dayIn(start);
        before.start = current.start ?? null;
      }
      if (due !== undefined) {
        patch.due = dayIn(due);
        before.due = current.due ?? null;
      }
      applyLife(current.tagIds, current);
      ctx.touchedProjects.add(op.id);
      return (await updateProject(userId, op.id, patch)) ? before : null;
    }
    case "habit": {
      const current = (await listHabits(userId)).find((h) => h.id === op.id);
      if (!current) return null;
      if (val(f.title)) {
        patch.name = f.title;
        before.name = current.name;
      }
      if (val(f.frequency)) {
        patch.frequency = { type: f.frequency, target: 1 };
        before.frequency = current.frequency;
      }
      if (f.goalIds?.length) {
        patch.goalIds = f.goalIds
          .map((r) => resolve("goal", r))
          .filter(Boolean);
        before.goalIds = current.goalIds;
      }
      if (f.archived !== undefined) {
        patch.archived = f.archived;
        before.archived = current.archived;
      }
      applyLife(current.tagIds, current);
      return (await updateHabit(userId, op.id, patch)) ? before : null;
    }
    case "task": {
      const current = await getTask(userId, op.id);
      if (!current) return null;
      if (val(f.title)) {
        patch.title = f.title;
        before.title = current.title;
      }
      if (val(f.description)) {
        patch.description = f.description;
        before.description = current.description;
      }
      if (val(f.priority)) {
        patch.priority = f.priority;
        before.priority = current.priority;
      }
      // Somebody else's ticket: its status follows Jira. Callers say so first; this is the last guard.
      if (val(f.status) && !(await statusLockOf(userId, current))) {
        // `completedAt` moves with the status, the same way toggling a task by
        // hand does. Left alone, a task could read as done with no completion
        // date, or carry a stale one after being reopened, and every surface
        // that counts finished work would disagree with the board.
        const moved = statusChange(current, f.status!, ctx.td);
        Object.assign(patch, moved);
        for (const key of Object.keys(moved) as (keyof typeof moved)[]) {
          before[key] = current[key] ?? null;
        }
        // Finishing a task changes its project's progress, and a goal above it.
        if (current.projectId) ctx.touchedProjects.add(current.projectId);
      }
      const dates = setDates(
        { ...current, ...patch },
        { ...datesIn(f), ...extras?.dates },
      );
      Object.assign(patch, dates);
      for (const key of Object.keys(dates) as (keyof typeof dates)[]) {
        // What was kept the old way goes back that way: `days` was never not there.
        before[key] = current[key] ?? (key === "days" ? 1 : null);
      }
      // Restating the project it is already in moves nothing, so tags taken off stay off.
      if (val(f.projectId) && resolve("project", f.projectId) !== current.projectId) {
        const projectId = resolve("project", f.projectId);
        const tagIds = withProjectTags(
          withSingleProjectTag(current.tagIds, projectId, tags),
          projectId ? await getProject(userId, projectId) : null,
          tags,
        );
        patch.projectId = projectId;
        patch.tagIds = tagIds;
        before.projectId = current.projectId;
        before.tagIds = current.tagIds;
        if (current.projectId) ctx.touchedProjects.add(current.projectId);
        if (projectId) ctx.touchedProjects.add(projectId);
      }
      if (extras?.retag) {
        const { add, remove } = extras.retag;
        const tagIds = withTagChange(
          (patch.tagIds as string[]) ?? current.tagIds,
          add,
          remove,
        );
        patch.tagIds = tagIds;
        before.tagIds = current.tagIds;
        // Only a life tag moves the side: a task without one keeps the side it is on.
        const moved = [...add, ...remove];
        if (tags.some((t) => moved.includes(t.id) && isLifeTag(t.name))) {
          patch.lifeArea = deriveLifeAreaFromTags(tagIds, tags);
          before.lifeArea = current.lifeArea;
        }
        // A goal above can follow a tag.
        if (current.projectId) ctx.touchedProjects.add(current.projectId);
      }
      applyLife((patch.tagIds as string[]) ?? current.tagIds, current);
      return (await updateTask(userId, op.id, patch)) ? before : null;
    }
    case "note": {
      const current = (await listNotes(userId)).find((n) => n.id === op.id);
      if (!current) return null;
      if (val(f.title)) {
        patch.title = f.title;
        before.title = current.title;
      }
      if (val(f.description)) {
        patch.body = f.description;
        before.body = current.body;
      }
      applyLife(current.tagIds, current);
      return (await updateNote(userId, op.id, patch)) ? before : null;
    }
    case "meeting": {
      const current = (await listAgenda(userId)).find((a) => a.id === op.id);
      if (!current) return null;
      const before: Record<string, unknown> = {};
      const set = <K extends string>(key: K, next: unknown, prev: unknown) => {
        if (next === undefined || next === null) return;
        patch[key] = next;
        before[key] = prev;
      };
      set("title", val(f.title), current.title);
      set("time", val(f.time), current.time);
      set("date", val(f.date), current.date);
      set("durationMins", f.durationMins, current.durationMins);
      set("notes", f.description, current.notes);
      set("lifeArea", val(f.lifeArea), current.lifeArea);
      if (f.repeat !== undefined) {
        patch.recurrence = f.repeat
          ? {
              freq: f.repeat.freq,
              interval: f.repeat.interval ?? 1,
              byWeekday: f.repeat.byWeekday ?? [],
              until: val(f.repeat.until),
              count: f.repeat.count ?? null,
            }
          : null;
        before.recurrence = current.recurrence;
      }
      return (await updateAgendaItem(userId, op.id, patch)) ? before : null;
    }
  }
}

/**
 * After a project is deleted. Its own tags go with it, since a flagship pointing
 * at nothing can't be deleted by hand. Any other tag that had joined the project
 * is released back to being ordinary, since the user chose to create it.
 */
export async function releaseProjectTags(
  userId: string,
  projectId: string,
): Promise<void> {
  const projectTags = (await listOwnTags(userId)).filter(
    (t) => t.projectId === projectId,
  );
  for (const tag of projectTags) {
    if (tag.isProjectPrimary) {
      await deleteTag(userId, tag.id);
    } else {
      await detachTagFromProject(userId, tag.id);
    }
  }
}

export async function applyDelete(
  userId: string,
  entity: ChangeEntity,
  id: string,
  touchedProjects: Set<string>,
): Promise<void> {
  switch (entity) {
    case "goal":
      await deleteGoal(userId, id);
      return;
    case "project":
      // Not theirs to delete: the tag they file things into it with stays as well.
      if (!(await deleteProject(userId, id, { deleteTasks: true }))) return;
      await releaseProjectTags(userId, id);
      touchedProjects.delete(id);
      return;
    case "habit":
      await deleteHabit(userId, id);
      return;
    case "task": {
      const task = await getTask(userId, id);
      if (task?.projectId) touchedProjects.add(task.projectId);
      await deleteTask(userId, id);
      return;
    }
    case "meeting":
      await deleteAgendaItem(userId, id);
      return;
    case "note":
      await deleteNote(userId, id);
      return;
  }
}

