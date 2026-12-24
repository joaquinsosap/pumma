"use server";

// The saves of a project's own page: what a drag there changes, in one write.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUserId } from "@/lib/auth/session";
import { updateProject } from "@/lib/db/projects";
import { updateMember } from "@/lib/db/sharing";
import { syncGoalsForProject } from "@/lib/goal-sync-server";
import { statusLockOf } from "@/lib/jira/status-lock-server";
import { deriveLifeAreaFromTags } from "@/lib/life-area-sync";
import {
  boxTagIds,
  labelsOf,
  relabel,
  TO_SORT,
  withLabels,
} from "@/lib/project-map";
import { AFTER_MAX, DAYS_MAX } from "@/lib/project-timeline";
import {
  CATEGORIES_MAX,
  CATEGORY_NAME_MAX,
  NOT_YOURS_TO_SORT,
} from "@/lib/project-categories";
import type { Task, TaskDoc } from "@/lib/schemas";
import {
  inOrder,
  planOf,
  planPatch,
  statusChange,
  type DatesPatch,
} from "@/lib/task-dates";
import {
  ensureTags,
  getProject,
  getTasksByIds,
  listTags,
  updateTasks,
} from "@/lib/sharing/access";
import { GONE, taskRefusal } from "@/lib/sharing/rules";
import { userToday } from "@/lib/timezone-server";
import type { ActionResult } from "@/lib/types";
import {
  cssColor,
  entityId,
  isoDate,
  isoDateTime,
  tagName,
} from "@/lib/validation";

const day = isoDateTime.refine((date) => Number.isFinite(Date.parse(date)));

const cardSchema = z.object({
  id: entityId,
  order: z.number().finite().optional(),
  status: z.enum(["todo", "doing", "done"]).optional(),
  priority: z.enum(["low", "med", "high"]).optional(),
  /** Only with "done", from an undo: the day it had been finished. Today otherwise. */
  completedAt: isoDate.nullable().optional(),
  /** The whole value, with its hour when it has one. */
  due: day.nullable().optional(),
  start: day.nullable().optional(),
  end: day.nullable().optional(),
  /** From a page opened before there were two dates: how many days it takes, `due` the last. */
  days: z.number().int().min(1).max(DAYS_MAX).optional(),
  after: z.array(entityId).max(AFTER_MAX).optional(),
  /** Its tags that make boxes, all of them, the one it stands in first. */
  labels: z.array(entityId).max(50).optional(),
});

const saveCardsSchema = z.object({
  projectId: entityId,
  cards: z.array(cardSchema).min(1).max(500),
  /** A tag to make and put these cards in. */
  newTag: tagName.optional(),
});

export type CardPatch = z.infer<typeof cardSchema>;

export type SavedCards = {
  saved: number;
  /** Cards left as they were, and why. */
  refused: number;
  why: string | null;
  /** The tag that was made. */
  tagId?: string;
};

/** The planned days as they are kept, whichever way the page said them. */
function plannedDays(
  task: Task,
  said: Pick<CardPatch, "start" | "end" | "due" | "days">,
): DatesPatch {
  if (said.start !== undefined || said.end !== undefined) {
    const { start, end } = { ...planOf(task), ...said };
    return planPatch(
      task,
      inOrder({ start: start ?? null, end: end ?? null }, "start"),
    );
  }
  if (said.days === undefined || !(task.start || task.end)) return {};
  const old = { due: said.due ?? task.due, days: said.days };
  return old.due
    ? { ...planOf({ ...old, days: Math.max(2, old.days) }), days: 1 }
    : {};
}

/**
 * Save cards moved on a project's page. One gesture is one call and one write,
 * and an undo is the same call with what they had before. A card this person
 * may not change stays as it is, and the rest still goes through.
 */
export async function saveCardsAction(
  input: z.infer<typeof saveCardsSchema>,
): Promise<ActionResult<SavedCards>> {
  const parsed = saveCardsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const { projectId, cards, newTag } = parsed.data;

  const userId = await requireUserId();
  const [project, tags, rows, { today }] = await Promise.all([
    getProject(userId, projectId),
    listTags(userId),
    getTasksByIds(userId, [
      ...new Set(cards.flatMap((c) => [c.id, ...(c.after ?? [])])),
    ]),
    userToday(),
  ]);
  if (!project) return { ok: false, error: "Project not found" };
  const boxes = boxTagIds(tags, project);
  const here = new Set(
    rows.filter((t) => t.projectId === projectId).map((t) => t.id),
  );

  let tagId: string | undefined;
  if (newTag) {
    if (project.sharing && project.sharing.role !== "owner") {
      return {
        ok: false,
        error: "Only the project's owner can add a tag to it.",
      };
    }
    const name = newTag.toLowerCase();
    const taken = tags.find((t) => t.name.toLowerCase() === name);
    if (taken && !boxes.has(taken.id)) {
      return {
        ok: false,
        error: `"${taken.name}" already files things somewhere else`,
      };
    }
    [tagId] = await ensureTags(userId, [name]);
    boxes.add(tagId);
  }

  const known = tagId ? await listTags(userId) : tags;
  const patches: { id: string; patch: Partial<TaskDoc> }[] = [];
  let refused = 0;
  let why: string | null = null;
  let counts = false;

  for (const { id, labels, status, completedAt, after, ...plain } of cards) {
    const task = here.has(id) ? rows.find((t) => t.id === id) : undefined;
    const moves = task && status !== undefined && status !== task.status;
    const no = !task
      ? GONE
      : (taskRefusal(task, "edit") ??
        (moves
          ? (taskRefusal(task, "tick") ?? (await statusLockOf(userId, task)))
          : null));
    if (!task || no) {
      refused += 1;
      why ??= no;
      continue;
    }
    const patch: Partial<TaskDoc> = { ...plain };
    Object.assign(patch, plannedDays(task, plain));
    // An arrow only ever joins two tasks of this project.
    if (after) {
      patch.after = [...new Set(after)].filter((o) => o !== id && here.has(o));
    }
    if (moves) {
      Object.assign(patch, {
        ...statusChange(task, status, today, completedAt ?? today),
        // An undo says what the dates were.
        ...plain,
        ...plannedDays(task, plain),
      });
      counts = true;
    }
    if (labels || tagId) {
      const asked = labels ?? labelsOf(task.tagIds, boxes);
      const next = withLabels(
        task.tagIds,
        tagId ? relabel(asked, tagId) : asked,
        boxes,
      );
      if (next !== task.tagIds) {
        patch.tagIds = next;
        patch.lifeArea = deriveLifeAreaFromTags(next, known);
        counts = true;
      }
    }
    if (Object.keys(patch).length) patches.push({ id, patch });
  }
  if (refused === cards.length) return { ok: false, error: why ?? GONE };

  const saved = await updateTasks(userId, patches);
  // A goal can follow a project's progress or a tag. A day or a place moves neither.
  if (counts) await syncGoalsForProject(userId, projectId);
  revalidatePath("/", "layout");
  return { ok: true, data: { saved, refused, why, tagId } };
}

const layoutSchema = z.object({
  projectId: entityId,
  order: z.array(entityId.or(z.literal(TO_SORT))).max(300),
  folded: z
    .array(
      z
        .string()
        .max(40)
        .regex(/^(tag|step|prio):\w*$/),
    )
    .max(300),
});

/**
 * How this person arranged a project's page: the boxes in their order, and the
 * folded ones. In somebody else's project it is kept on their own row for it.
 */
export async function setProjectLayoutAction(
  input: z.infer<typeof layoutSchema>,
): Promise<ActionResult> {
  const parsed = layoutSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const { projectId, order, folded } = parsed.data;

  const userId = await requireUserId();
  const [project, tags] = await Promise.all([
    getProject(userId, projectId),
    listTags(userId),
  ]);
  if (!project) return { ok: false, error: "Project not found" };

  // Tags deleted since stay out, so the list never grows with ids of nothing.
  const boxes = boxTagIds(tags, project).add(TO_SORT);
  const layout = {
    order: [...new Set(order)].filter((id) => boxes.has(id)),
    folded: [...new Set(folded)].filter(
      (key) => !key.startsWith("tag:") || boxes.has(key.slice(4)),
    ),
  };
  if (project.sharing && project.sharing.role !== "owner") {
    await updateMember(userId, projectId, { layout });
  } else {
    // Folding a box is no edit: "last edited" keeps its day.
    const { updatedAt } = project;
    await updateProject(userId, projectId, { layout, updatedAt });
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

const categoriesSchema = z.object({
  projectId: entityId,
  categories: z
    .array(
      z.object({
        id: entityId,
        name: z.string().trim().min(1).max(CATEGORY_NAME_MAX),
        color: cssColor,
        x: z.number().min(0).max(1),
        y: z.number().min(0).max(1),
        tagIds: z.array(entityId).max(300),
      }),
    )
    .max(CATEGORIES_MAX)
    // Everything on the page goes by these.
    .refine((all) => new Set(all.map((c) => c.id)).size === all.length),
});

/**
 * What a project's tags are sorted into, all of it at once: one gesture can
 * change several circles, and an undo is the same call with what there was.
 */
export async function setProjectCategoriesAction(
  input: z.infer<typeof categoriesSchema>,
): Promise<ActionResult> {
  const parsed = categoriesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const { projectId } = parsed.data;

  const userId = await requireUserId();
  const [project, tags] = await Promise.all([
    getProject(userId, projectId),
    listTags(userId),
  ]);
  if (!project) return { ok: false, error: "Project not found" };
  if (project.sharing && project.sharing.role !== "owner") {
    return { ok: false, error: NOT_YOURS_TO_SORT };
  }

  const boxes = boxTagIds(tags, project);
  const categories = parsed.data.categories.map((category) => ({
    ...category,
    tagIds: [...new Set(category.tagIds)].filter((id) => boxes.has(id)),
  }));
  // Sorting is no edit of the project: "last edited" keeps its day.
  const { updatedAt } = project;
  await updateProject(userId, projectId, { categories, updatedAt });
  revalidatePath("/", "layout");
  return { ok: true };
}
