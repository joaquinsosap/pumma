"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUserId } from "@/lib/auth/session";
import {
  answerRefusal,
  coveredBy,
  standing,
  withAnswer,
  withoutAnswer,
} from "@/lib/daily-review/answer";
import { applyRows, type Applied } from "@/lib/daily-review/apply-server";
import { isReviewable } from "@/lib/daily-review/day";
import { knownFiling } from "@/lib/daily-review/filing";
import { smallIn, togetherOf } from "@/lib/daily-review/known";
import { smallTitle } from "@/lib/daily-review/said";
import { settled } from "@/lib/daily-review/settle";
import { reviewIsOn } from "@/lib/daily-review/switch";
import { PROJECT_GONE, dueBy, dueRow } from "@/lib/daily-review/view";
import { changeReview } from "@/lib/db/daily-reviews";
import { statusLockOf } from "@/lib/jira/status-lock-server";
import type { Task } from "@/lib/schemas";
import {
  REVIEW_PICKS,
  reviewRowSchema,
  type ReviewRow,
} from "@/lib/schemas/daily-review";
import { getTasksByIds, listProjects, listTags } from "@/lib/sharing/access";
import { GONE, addRefusal, taskRefusal } from "@/lib/sharing/rules";
import { userToday } from "@/lib/timezone-server";
import type { ActionResult } from "@/lib/types";
import {
  entityId,
  isoDate,
  refusal,
  title as titleField,
} from "@/lib/validation";

// The answers in yesterday's review. Everything but applyReview is a draft: it
// changes the review and no task, whatever is sent.

const ROW_GONE = "This one is no longer in the review.";
/** Rows one day holds, whoever put them there. */
const MAX_ROWS = 400;

const rowId = z
  .string()
  .regex(/^(w:[0-9a-f-]{8,64}|[tm]:[0-9a-f]{24})$/, "Invalid id");
const dueTo = z.union([z.literal("today"), isoDate]).nullable();
const addPick = z.enum(["add_done", "add_open"]);
/** Which row of which day, and the name of this change: see `stamp` on the row. */
const place = { date: isoDate, id: rowId, stamp: entityId };
const work = {
  title: titleField,
  projectId: entityId.nullable(),
  tagIds: z.array(entityId).max(50),
};

type Open = { userId: string; today: string; timeZone: string };

/** Who is asking and what day it is for them, once the day they name can be reviewed. */
async function openDay(date: string): Promise<Open | string> {
  const userId = await requireUserId();
  const { today, timeZone } = await userToday();
  if (!reviewIsOn()) return "The review is switched off.";
  if (!isReviewable(date, today)) return "That day can't be reviewed.";
  return { userId, today, timeZone };
}

type Around = {
  task: Task | null;
  /** Why Jira holds the task's status. */
  lock: string | null;
  rows: ReviewRow[];
};

/** What to make of a row: the row, a line that says why not, or null to take it out. */
type Change = (row: ReviewRow, around: Around) => ReviewRow | string | null;

/**
 * Change rows as they are stored now, each with its task as it is now, in one
 * save. A refused one stops none of the others: what comes back is why, a line
 * for each. `start` is the row to begin from when the day has none by that id.
 */
async function changeRows(
  { userId, timeZone }: Open,
  date: string,
  ids: string[],
  change: Change,
  start: (id: string) => ReviewRow | null = () => null,
): Promise<string[]> {
  const rowIn = (rows: ReviewRow[], id: string) =>
    rows.find((r) => r.id === id) ?? start(id);

  for (let attempt = 0; attempt < 3; attempt++) {
    const read = await changeReview(userId, date, timeZone, () => null);
    const before = ids.map((id) => rowIn(read?.rows ?? [], id));
    const taskIds = before
      .flatMap((r) => (r ? [r.taskId, r.opId] : []))
      .filter((x) => x !== null);
    const tasks = await getTasksByIds(userId, taskIds);
    const found = new Map(tasks.map((t) => [t.id, t]));
    const locks = new Map(
      await Promise.all(
        tasks.map(async (t) => [t.id, await statusLockOf(userId, t)] as const),
      ),
    );

    const end = { refused: [] as string[], relinked: false };
    await changeReview(userId, date, timeZone, (review) => {
      end.refused = [];
      end.relinked = false;
      let { rows } = review;
      ids.forEach((id, n) => {
        const was = before[n];
        const row = was && rowIn(rows, id);
        if (!row) return void end.refused.push(ROW_GONE);
        // Another tab put another task on it since: that one is read instead.
        if (row.taskId !== was.taskId) return void (end.relinked = true);
        const at = rows.findIndex((r) => r.id === id);
        const task = (row.taskId && found.get(row.taskId)) || null;
        const lock = (task && locks.get(task.id)) ?? null;
        const now = standing(
          settled(row, found, new Date().toISOString()),
          task,
        );
        const next =
          busy(now) ??
          (at < 0 && rows.length >= MAX_ROWS ? "This day is full." : null) ??
          change(now, { task, lock, rows });
        if (typeof next === "string") return void end.refused.push(next);
        if (at >= 0) rows = rows.toSpliced(at, 1, ...(next ? [next] : []));
        else if (next) rows = [...rows, next];
      });
      return end.relinked || rows === review.rows ? null : { ...review, rows };
    });
    if (end.relinked) continue;
    if (end.refused.length < ids.length) revalidatePath("/", "layout");
    return end.refused;
  }
  return ids.map(() => "This one kept changing. Try again.");
}

async function changeRow(
  open: Open,
  date: string,
  id: string,
  change: Change,
  start: ReviewRow | null = null,
): Promise<ActionResult> {
  const [error] = await changeRows(open, date, [id], change, () => start);
  return error === undefined ? { ok: true } : { ok: false, error };
}

const answersSchema = z.object({
  date: isoDate,
  rows: z
    .array(
      z.object({
        id: rowId,
        stamp: entityId,
        pick: z.enum(REVIEW_PICKS).nullable(),
        to: dueTo,
        ticks: z.array(z.string().min(1).max(64)).max(200),
      }),
    )
    .min(1)
    .max(MAX_ROWS),
});

/** Answer rows, or take an answer back with no pick. Each is held to what that row can have now. */
export async function answerReviewRows(
  input: z.infer<typeof answersSchema>,
): Promise<ActionResult> {
  const parsed = answersSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: refusal(parsed.error) };
  const { date, rows } = parsed.data;
  const open = await openDay(date);
  if (typeof open === "string") return { ok: false, error: open };
  const answers = new Map(rows.map(({ id, ...answer }) => [id, answer]));
  const adds = ({ pick }: Pick<ReviewRow, "pick">) =>
    addPick.safeParse(pick).success;
  const projects = rows.some(adds) ? await listProjects(open.userId) : [];

  const refused = await changeRows(
    open,
    date,
    [...answers.keys()],
    (row, { task, lock }) => {
      const { stamp, ...answer } = answers.get(row.id)!;
      const no = answerRefusal(row, answer, task, open.today, lock);
      if (no) return no;
      if (adds(answer) && row.projectId) {
        const project = projects.find((p) => p.id === row.projectId);
        if (!project) return PROJECT_GONE;
        const full = addRefusal(project);
        if (full) return full;
      }
      if (row.kind === "due") {
        if (!answer.pick) return null;
        // Only what was due by that day is asked about in its review.
        if (!task || !dueBy(task, date)) return ROW_GONE;
      }
      // Skipping what they added themselves takes it out.
      if (answer.pick === "skip" && row.id.startsWith("m:")) return null;
      return withAnswer(row, answer, task, stamp);
    },
    dueStart,
  );
  if (!refused.length) return { ok: true };
  const [error] = refused;
  return {
    ok: false,
    error:
      answers.size === 1
        ? error
        : `${refused.length} of ${answers.size} could not be answered. ${error}`,
  };
}

/** A task that was due has no row until somebody answers it. */
const dueStart = (id: string) =>
  id.startsWith("t:") ? dueRow(id.slice(2)) : null;

const workSchema = z.object({
  ...place,
  ...work,
  /** Left out to keep the answer the row has. */
  pick: addPick.optional(),
  to: dueTo.optional(),
});

/**
 * The person's own words for a piece of work with no task yet: an edit of a
 * suggestion, a wrong match that is a new task after all, or something they add
 * themselves, whose id ("m:") the page makes so sending it twice adds it once.
 */
export async function writeReviewWork(
  input: z.infer<typeof workSchema>,
): Promise<ActionResult> {
  const parsed = workSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: refusal(parsed.error) };
  const { date, id, stamp, title, projectId, tagIds, pick, to } = parsed.data;
  if (id.startsWith("t:")) return { ok: false, error: "Invalid input" };
  const open = await openDay(date);
  if (typeof open === "string") return { ok: false, error: open };
  if (to && to !== "today" && to < open.today) {
    return { ok: false, error: "Pick today or a later date." };
  }

  const [projects, tags] = await Promise.all([
    listProjects(open.userId),
    listTags(open.userId),
  ]);
  const project = projects.find((p) => p.id === projectId) ?? null;
  if (projectId && !project) {
    return { ok: false, error: "That project no longer exists" };
  }
  const full = addRefusal(project);
  if (full) return { ok: false, error: full };
  const filed = knownFiling({ projectId, tagIds }, { projects, tags });

  const written = (row: ReviewRow): ReviewRow => {
    const kept = row.kind === "new" && row.pick?.startsWith("add_");
    const next = pick ?? (kept ? row.pick : null);
    const day = to === undefined ? row.to : to;
    return {
      ...withoutAnswer(row),
      kind: "new",
      taskId: null,
      title,
      ...filed,
      edited: true,
      changed: false,
      stamp,
      pick: next,
      to: next === "add_open" ? day : null,
    };
  };

  const own = id.startsWith("m:");
  return changeRow(
    open,
    date,
    id,
    written,
    own ? reviewRowSchema.parse({ id, kind: "new" }) : null,
  );
}

/** Why a row can't be changed any more. */
function busy(row: ReviewRow): string | null {
  if (row.state === "saved") return "This one is already saved.";
  if (row.state === "saving") return "This one is being saved right now.";
  return null;
}

const gatherSchema = z.object({
  ...place,
  id: z.string().regex(/^m:[0-9a-f]{24}$/, "Invalid id"),
});

/** Puts the day's errands on one line that adds them as a single finished task. A draft like any answer: Remove gives them back. */
export async function gatherSmall(
  input: z.infer<typeof gatherSchema>,
): Promise<ActionResult> {
  const parsed = gatherSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const { date, id, stamp } = parsed.data;
  const open = await openDay(date);
  if (typeof open === "string") return { ok: false, error: open };
  const projects = await listProjects(open.userId);
  return changeRow(
    open,
    date,
    id,
    (row, { rows }) => {
      // Sent twice, the second one finds them on this line already.
      if (row.gathers.length) return row;
      const small = smallIn(rows);
      if (!small.length) return "There are no small things left here.";
      const { gathers, projectId } = togetherOf(small);
      const project = projects.find((p) => p.id === projectId);
      return {
        ...row,
        title: smallTitle(date),
        gathers,
        projectId: project && !addRefusal(project) ? project.id : null,
        edited: true,
        pick: "add_done",
        stamp,
      };
    },
    reviewRowSchema.parse({ id, kind: "new" }),
  );
}

const linkSchema = z.object({ ...place, taskId: entityId });

/** Put the right task on a piece of work: the match was wrong, or it had none. `joined` when that task has a line already, which speaks for this one too. */
export async function linkReviewRow(
  input: z.infer<typeof linkSchema>,
): Promise<ActionResult<{ joined: boolean }>> {
  const parsed = linkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const { date, id, stamp, taskId } = parsed.data;
  if (id.startsWith("t:")) return { ok: false, error: "Invalid input" };
  const open = await openDay(date);
  if (typeof open === "string") return { ok: false, error: open };

  const [target] = await getTasksByIds(open.userId, [taskId]);
  if (!target) return { ok: false, error: GONE };
  const refused = taskRefusal(target, "edit");
  if (refused) return { ok: false, error: refused };
  let joined = false;
  const res = await changeRow(open, date, id, (row, { rows }) => {
    const linked: ReviewRow = {
      ...withoutAnswer(row),
      kind: "match",
      taskId,
      edited: true,
      changed: false,
      likelyTicks: [],
      stamp,
    };
    const next = rows.map((r) => (r.id === id ? linked : r));
    joined = coveredBy(linked, next) !== undefined;
    return linked;
  });
  return res.ok ? { ok: true, data: { joined } } : res;
}

const applySchema = z.object({
  date: isoDate,
  /** The day "today" meant on the page. */
  today: isoDate,
  /** Where a new task without a project shows up. */
  life: z.enum(["personal", "work", "both"]),
  /** Exactly the answers the preview showed. */
  rows: z
    .array(z.object({ id: rowId, stamp: entityId }))
    .min(1)
    .max(MAX_ROWS),
});

/** Make the picked changes, once each. The only thing here that touches a task. */
export async function applyReview(
  input: z.infer<typeof applySchema>,
): Promise<ActionResult<Applied>> {
  const parsed = applySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const { date, today, life, rows } = parsed.data;
  const open = await openDay(date);
  if (typeof open === "string") return { ok: false, error: open };
  if (today !== open.today) {
    // "Today" on that page was another day, and the preview named it.
    revalidatePath("/", "layout");
    return {
      ok: false,
      error: "A new day began since you opened this. Check it, then apply.",
    };
  }
  const data = await applyRows(
    { userId: open.userId, date, today, timezone: open.timeZone, life },
    rows,
  );
  revalidatePath("/", "layout");
  return { ok: true, data };
}
