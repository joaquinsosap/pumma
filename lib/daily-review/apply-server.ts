import "server-only";

import { changeReview } from "@/lib/db/daily-reviews";
import { landing, movedOn, withoutAnswer, writes } from "@/lib/daily-review/answer";
import { fileNewTask } from "@/lib/daily-review/filing";
import { startPlan } from "@/lib/daily-review/plan";
import { settled } from "@/lib/daily-review/settle";
import { oid } from "@/lib/date";
import { syncGoalsForProjects } from "@/lib/goal-sync-server";
import { statusLockOf } from "@/lib/jira/status-lock-server";
import type { Task, TaskDoc } from "@/lib/schemas";
import type { ReviewRow } from "@/lib/schemas/daily-review";
import {
  changeSubtask,
  getTasksByIds,
  insertTask,
  listProjects,
  listTags,
  listTasks,
  updateTask,
} from "@/lib/sharing/access";
import { looseRefusal } from "@/lib/project-needed-server";
import {
  GONE,
  VIEW_ONLY,
  addRefusal,
  isOnMyPlate,
  taskRefusal,
} from "@/lib/sharing/rules";
import { dateOf, movedTo } from "@/lib/task-dates";
import type { LifeView } from "@/lib/types";

// Applying a review: the answers become changes to tasks, once each.
//
// Every row is claimed in the review first, in one write that a second tab or a
// double click loses. The claim holds the id a new task will get, so making it
// twice is refused by the database itself. A row that never says how it ended
// is settled later by looking (settle.ts), never by trying again on its own.

type Ask = { userId: string; date: string; today: string; life: LifeView };

type Came =
  | (Pick<ReviewRow, "result" | "taskId" | "dueBefore" | "dueAfter"> & {
      /** Projects whose progress this changed. */
      projectId: string | null;
    })
  /** It did not happen, and can be applied again. */
  | { problem: string }
  /** Things changed since the answer, so it is asked again. */
  | { again: string };

const NOT_SAVED = "This did not get saved. Apply it again.";
const MOVED_ON = "Its date changed after you answered. Pick again.";
const PAST = "That date has passed. Pick another one.";

const targetOf = (row: ReviewRow, today: string) =>
  row.to === "today" ? today : row.to;

export type Applied = {
  saved: number;
  failed: number;
  /** Left alone: answered differently since the page was drawn, or being saved by another tab. */
  passed: number;
};

export async function applyRows(
  ask: Ask & { timezone: string },
  asked: { id: string; stamp: string }[],
): Promise<Applied> {
  const { userId, date, today, timezone } = ask;
  const now = new Date().toISOString();
  const stamps = new Map(asked.map((r) => [r.id, r.stamp]));

  // What an earlier try may have left behind is looked up before the claim, and read again inside it.
  const before = await changeReview(userId, date, timezone, () => null);
  const named = (before?.rows ?? []).filter((r) => stamps.has(r.id));
  const byId = new Map(
    (
      await getTasksByIds(
        userId,
        named.flatMap((r) => [r.taskId, r.opId].filter((id) => id !== null)),
      )
    ).map((t) => [t.id, t]),
  );

  // Nobody saved what that day had planned: pieced together now, before anything moves.
  const pieced = before?.plan
    ? null
    : startPlan(
        (await listTasks(userId)).filter(isOnMyPlate),
        date,
        now,
        timezone,
      );

  let claimed: ReviewRow[] = [];
  let already = 0;
  await changeReview(userId, date, timezone, (review) => {
    claimed = [];
    already = 0;
    const rows = review.rows.map((stored) => {
      const stamp = stamps.get(stored.id);
      if (stamp === undefined) return stored;
      const row = settled(stored, byId, now);
      if (row.state === "saved") {
        already += 1;
        return row;
      }
      if (row.state === "saving" || row.pick === null || row.stamp !== stamp) {
        return row;
      }
      const to = targetOf(row, today);
      const claim: ReviewRow = {
        ...row,
        state: "saving",
        problem: "",
        opId: row.opId ?? oid(),
        triedAt: now,
        // Where it is going, so a save that never answered can be recognised.
        dueAfter: to && landing(byId.get(row.taskId ?? ""), to),
      };
      claimed.push(claim);
      return claim;
    });
    return rows.some((r, i) => r !== review.rows[i])
      ? { ...review, rows, plan: review.plan ?? pieced }
      : null;
  });

  const came = new Map<string, Came>();
  // One at a time, in the order they were on the page.
  for (const row of claimed) {
    const parts = row.gathers.flatMap(
      (id) => before?.rows.find((r) => r.id === id) ?? [],
    );
    came.set(
      row.id,
      await applyOne(ask, row, parts).catch(
        (): Came => ({ problem: NOT_SAVED }),
      ),
    );
  }

  if (claimed.length) {
    const savedAt = new Date().toISOString();
    await changeReview(userId, date, timezone, (review) => ({
      ...review,
      rows: review.rows.map((row) => {
        const end = came.get(row.id);
        const mine = claimed.find((c) => c.id === row.id);
        if (!end || row.state !== "saving" || row.triedAt !== mine?.triedAt) {
          return row;
        }
        if ("problem" in end) {
          return { ...row, state: "failed", problem: end.problem };
        }
        if ("again" in end) {
          return { ...withoutAnswer(row), problem: end.again };
        }
        const { result, taskId, dueBefore, dueAfter } = end;
        return {
          ...row,
          state: "saved",
          problem: "",
          result,
          taskId,
          dueBefore,
          dueAfter,
          savedAt,
        };
      }),
    }));
  }

  const ends = [...came.values()];
  const touched = ends.flatMap((e) =>
    "result" in e ? (e.projectId ?? []) : [],
  );
  await syncGoalsForProjects(userId, touched);
  const saved = ends.filter((e) => "result" in e).length + already;
  const failed = ends.length + already - saved;
  return { saved, failed, passed: asked.length - saved - failed };
}

async function applyOne(
  ask: Ask,
  row: ReviewRow,
  parts: ReviewRow[],
): Promise<Came> {
  if (!writes(row)) {
    return {
      result: "kept",
      taskId: row.taskId,
      dueBefore: null,
      dueAfter: null,
      projectId: null,
    };
  }
  return row.kind === "new" ? addTask(ask, row, parts) : changeTask(ask, row);
}

async function addTask(
  ask: Ask,
  row: ReviewRow,
  parts: ReviewRow[],
): Promise<Came> {
  const { userId, date, today, life } = ask;
  const _id = row.opId!;
  const due = targetOf(row, today);
  if (due && due < today) return { problem: PAST };
  const [projects, tags] = await Promise.all([
    listProjects(userId),
    listTags(userId),
  ]);
  const filed = fileNewTask(row, { projects, tags }, life);
  if (row.projectId && filed.projectId !== row.projectId) {
    return { problem: "That project is gone. Edit this one and pick another." };
  }
  const project = projects.find((p) => p.id === filed.projectId) ?? null;
  const refused =
    addRefusal(project) ?? (project ? null : await looseRefusal(userId));
  if (refused) return { problem: refused };

  const done = row.pick === "add_done";
  const find = async () => (await getTasksByIds(userId, [_id]))[0] ?? null;
  const made =
    (await find()) ??
    (await insertTask({
      _id,
      userId,
      title: row.title,
      // What the page said about it, so the task can be told by it later.
      description: row.said,
      subtasks: parts.map((p) => ({ id: oid(), title: p.title, done })),
      ...filed,
      priority: "med",
      status: done ? "done" : "todo",
      due,
      goalId: null,
      order: -Date.now(),
      // Written down today, done on the day under review.
      createdAt: today,
      completedAt: done ? date : null,
    }).catch(async (err) => {
      // The answer may be all that was lost. The task itself says which.
      const landed = await find();
      if (!landed) throw err;
      return landed;
    }));
  if (!made) return { problem: VIEW_ONLY };
  return {
    result: "added",
    taskId: made.id,
    dueBefore: null,
    dueAfter: made.due,
    projectId: made.projectId,
  };
}

async function changeTask(ask: Ask, row: ReviewRow): Promise<Came> {
  const { userId, date, today } = ask;
  const taskId = row.taskId!;
  const to = targetOf(row, today);
  const done = row.pick === "done";
  if (to && to < today) return { problem: PAST };

  // Why it can't be changed as it is now. Null when it can.
  const stop = async (task: Task): Promise<Came | null> => {
    if (movedOn(row, task)) return { again: MOVED_ON };
    const refused = done
      ? (taskRefusal(task, "tick") ?? (await statusLockOf(userId, task)))
      : null;
    const problem =
      refused ?? (to || row.ticks.length ? taskRefusal(task, "edit") : null);
    return problem ? { problem } : null;
  };

  const read = async () => (await getTasksByIds(userId, [taskId]))[0] ?? null;
  const first = await read();
  if (!first) return { problem: GONE };
  const over: Came = {
    result: "already",
    taskId,
    dueBefore: dateOf(first),
    dueAfter: dateOf(first),
    projectId: null,
  };
  if (first.status === "done") return over;
  const stopped = await stop(first);
  if (stopped) return stopped;

  let ticked = false;
  for (const id of row.ticks) {
    // Nothing comes back for an item deleted meanwhile, and nothing is left to tick then.
    if (
      await changeSubtask(userId, taskId, { kind: "setDone", id, done: true })
    ) {
      ticked = true;
    }
  }
  if (!done && !to) {
    return { ...over, result: ticked ? "ticked" : "already" };
  }

  // Read again whenever another write got in between the read and the save.
  for (let attempt = 0; attempt < 5; attempt++) {
    const task = await read();
    if (!task) return { problem: GONE };
    if (task.status === "done") return over;
    const halt = await stop(task);
    if (halt) return halt;
    // The day under review gets the credit. The date it had stays on it.
    const patch: Partial<TaskDoc> = done
      ? { status: "done", completedAt: date }
      : movedTo(task, to!);
    const saved = await updateTask(userId, taskId, patch, {
      updatedAt: task.updatedAt ?? null,
    });
    if (saved) {
      return {
        result: done ? "done" : "moved",
        taskId,
        dueBefore: dateOf(task),
        dueAfter: done ? dateOf(saved) : landing(task, to!),
        projectId: saved.projectId,
      };
    }
  }
  return {
    problem: "This task kept changing while it was being saved. Try again.",
  };
}
