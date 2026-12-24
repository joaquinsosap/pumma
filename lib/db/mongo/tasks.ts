import { isLate, isOn, touches } from "@/lib/task-dates";
import type { Filter, UpdateFilter } from "mongodb";
import { getDb } from "@/lib/mongodb";
import { changesTo } from "@/lib/db/checked";
import {
  decryptAllFor,
  decryptFor,
  encryptFor,
} from "@/lib/db/mongo/encrypted";
import { newId } from "@/lib/store/memory";
import { toDto, type Task, taskSchema } from "@/lib/schemas";
import type { Subtask, TaskDoc } from "@/lib/schemas";
import {
  MAX_SUBTASKS,
  sameSubtasks,
  type SubtaskChange,
} from "@/lib/subtask-changes";
import type { HandedTask, TaskScope } from "@/lib/db/memory/tasks";
import { touchProjects } from "@/lib/db/mongo/projects";

async function col() {
  const db = await getDb();
  return db.collection<TaskDoc>("tasks");
}

const changes = changesTo<TaskDoc>(taskSchema);

/** The shape insertTask/insertTasks accept: a doc with everything but the
 * defaulted fields, plus an optional client-chosen _id (undo restores one). */
type NewTaskDoc = Omit<
  TaskDoc,
  | "_id"
  | "timeSpentSec"
  | "timerStartedAt"
  | "description"
  | "subtasks"
  | "updatedAt"
  | "ticketUrl"
> & {
  _id?: string;
  timeSpentSec?: number;
  timerStartedAt?: string | null;
  description?: string;
  subtasks?: Subtask[];
  updatedAt?: string | null;
  ticketUrl?: string | null;
};

/** Every write stamps the task inside the write it already makes, which is what a project's "last edited" reads. */
const now = () => new Date().toISOString();

export async function listTasks(userId: string): Promise<Task[]> {
  const c = await col();
  // createdAt desc approximates the memory store's unshift (newest first);
  // order asc keeps same-day seed tasks stable. UI re-sorts where it matters.
  const docs = await c
    .find({ userId })
    .sort({ createdAt: -1, order: 1 })
    .toArray();
  const plain = await decryptAllFor("tasks", userId, docs);
  return plain.map((t) => toDto(taskSchema.parse(t)));
}

/**
 * The open tasks worked on or due in a span of days, for the reminder planner, without the
 * long text. The planner runs every minute for every open tab, and reading
 * whole tasks for it was most of what PUMMA downloaded. Ends inclusive;
 * The dates are "YYYY-MM-DD" with or without a time, and are not encrypted.
 */
export async function listTasksForPlanning(
  userId: string,
  from: string,
  to: string,
  /** Only this project's. */
  projectId?: string,
): Promise<Task[]> {
  const within = { $gte: from, $lte: `${to}\uffff` };
  const docs = await (await col())
    .find({
      userId,
      ...(projectId ? { projectId } : {}),
      status: { $ne: "done" },
      $or: [
        { due: within },
        { start: within },
        { end: within },
        { start: { $lt: from }, end: { $gte: from } },
        // Stretched before there were two dates: its days end on `due`.
        { days: { $gt: 1 }, due: { $gte: from } },
      ],
    })
    .project<TaskDoc>({ description: 0, subtasks: 0 })
    .toArray();
  const plain = await decryptAllFor("tasks", userId, docs);
  return plain
    .map((t) => toDto(taskSchema.parse(t)))
    .filter((t) => touches(t, from, to));
}

export async function getTask(
  userId: string,
  id: string,
): Promise<Task | null> {
  const c = await col();
  const doc = await c.findOne({ _id: id, userId });
  if (!doc) return null;
  return toDto(taskSchema.parse(await decryptFor("tasks", userId, doc)));
}

export async function getTasksByDue(
  userId: string,
  date: string,
): Promise<Task[]> {
  const tasks = await listTasks(userId);
  return tasks.filter((t) => isOn(t, date));
}

export async function getCarryoverTasks(
  userId: string,
  today: string,
): Promise<Task[]> {
  const tasks = await listTasks(userId);
  return tasks.filter((t) => isLate(t, today));
}

export async function getTasksByProject(
  userId: string,
  projectId: string,
): Promise<Task[]> {
  const tasks = await listTasks(userId);
  return tasks.filter((t) => t.projectId === projectId);
}

/** One project's tasks and nothing else read, for somebody the project is shared with. */
export async function listProjectTasks(
  userId: string,
  projectId: string,
): Promise<Task[]> {
  const c = await col();
  const docs = await c
    .find({ userId, projectId })
    .sort({ createdAt: -1, order: 1 })
    .toArray();
  const plain = await decryptAllFor("tasks", userId, docs);
  return plain.map((t) => toDto(taskSchema.parse(t)));
}

/** One query for a bounded set of ids, instead of one getTask per id. */
export async function getTasksByIds(
  userId: string,
  ids: string[],
): Promise<Task[]> {
  if (!ids.length) return [];
  const c = await col();
  const docs = await c.find({ userId, _id: { $in: ids } }).toArray();
  const plain = await decryptAllFor("tasks", userId, docs);
  return plain.map((t) => toDto(taskSchema.parse(t)));
}

export async function insertTask(doc: NewTaskDoc): Promise<Task> {
  const c = await col();
  // Checked before it is stored: see lib/db/checked.
  const full = taskSchema.parse({
    description: "",
    subtasks: [],
    timeSpentSec: 0,
    timerStartedAt: null,
    updatedAt: now(),
    ...doc,
    _id: doc._id ?? newId(),
  });
  // Encrypt on the way in, return the plaintext we already hold — no second
  // round trip, and the caller gets what it just wrote.
  await c.insertOne(await encryptFor("tasks", full.userId, full));
  return toDto(full);
}

/** insertTask for a batch: one insertMany instead of N insertOne round trips.
 * Used by undo-delete, which restores a whole batch at once. */
export async function insertTasks(docs: NewTaskDoc[]): Promise<Task[]> {
  if (!docs.length) return [];
  const c = await col();
  const stamp = now();
  const fulls = docs.map((doc) =>
    taskSchema.parse({
      description: "",
      subtasks: [],
      timeSpentSec: 0,
      timerStartedAt: null,
      updatedAt: stamp,
      ...doc,
      _id: doc._id ?? newId(),
    }),
  );
  const encrypted = await Promise.all(
    fulls.map((full) => encryptFor("tasks", full.userId, full)),
  );
  await c.insertMany(encrypted);
  return fulls.map((full) => toDto(full));
}

export async function updateTask(
  userId: string,
  id: string,
  patch: Partial<TaskDoc>,
  scope?: TaskScope,
): Promise<Task | null> {
  const c = await col();
  // A moved task carries its stamp into the project it lands in.
  const doc = await c.findOneAndUpdate(
    { _id: id, userId, ...scope },
    {
      $set: await encryptFor("tasks", userId, {
        updatedAt: now(),
        ...changes(patch),
      }),
    },
    { returnDocument: "after" },
  );
  if (!doc) return null;
  return toDto(taskSchema.parse(await decryptFor("tasks", userId, doc)));
}

/** One change to a task's checklist, applied by the database to the list as it is now. Null when the task is missing or the change doesn't apply. */
export async function changeSubtask(
  userId: string,
  id: string,
  change: SubtaskChange,
  scope?: TaskScope,
): Promise<Task | null> {
  const c = await col();
  const task = { _id: id, userId, ...scope };
  const row = { ...task, "subtasks.id": change.id };
  const seal = async (title: string) =>
    (await encryptFor("tasks", userId, { title })).title;

  let filter: Filter<TaskDoc>;
  let update: UpdateFilter<TaskDoc>;
  switch (change.kind) {
    case "add":
      filter = {
        ...task,
        "subtasks.id": { $ne: change.id },
        [`subtasks.${MAX_SUBTASKS - 1}`]: { $exists: false },
      };
      update = {
        $push: {
          subtasks: {
            id: change.id,
            title: await seal(change.title),
            done: false,
          },
        },
        $set: { updatedAt: now() },
      };
      break;
    case "setDone":
      filter = row;
      update = {
        $set: { "subtasks.$.done": change.done, updatedAt: now() },
      };
      break;
    case "rename":
      filter = row;
      update = {
        $set: {
          "subtasks.$.title": await seal(change.title),
          updatedAt: now(),
        },
      };
      break;
    case "remove":
      filter = task;
      update = {
        $pull: { subtasks: { id: change.id } },
        $set: { updatedAt: now() },
      };
      break;
  }

  const doc = await c.findOneAndUpdate(filter, update, {
    returnDocument: "after",
  });
  if (!doc) return null;
  return toDto(taskSchema.parse(await decryptFor("tasks", userId, doc)));
}

/** Rewrites a task's checklist from what is stored now, reading again if anything touched the list before the write. Null when the task is missing. */
export async function rewriteSubtasks(
  userId: string,
  id: string,
  build: (current: Subtask[]) => Subtask[],
  scope?: TaskScope,
): Promise<Task | null> {
  const c = await col();
  for (let attempt = 0; attempt < 5; attempt++) {
    const raw = await c.findOne({ _id: id, userId, ...scope });
    if (!raw) return null;
    const task = toDto(taskSchema.parse(await decryptFor("tasks", userId, raw)));
    const subtasks = build(task.subtasks);
    if (sameSubtasks(subtasks, task.subtasks)) return task;
    // Titles seal differently on every write, so an exact match means nobody touched the list.
    const doc = await c.findOneAndUpdate(
      { _id: id, userId, ...scope, subtasks: raw.subtasks },
      {
        $set: await encryptFor("tasks", userId, {
          subtasks,
          updatedAt: now(),
        }),
      },
      { returnDocument: "after" },
    );
    if (doc) {
      return toDto(taskSchema.parse(await decryptFor("tasks", userId, doc)));
    }
  }
  throw new Error("This task's subtasks kept changing while saving. Try again.");
}

/**
 * updateTask for a batch: one bulkWrite instead of N findOneAndUpdate round
 * trips. Each id may carry its own patch (moveTaskOnBoard gives every task a
 * different `order`), so this takes pairs rather than one shared patch.
 * Returns how many ids actually matched an existing task.
 */
export async function updateTasks(
  userId: string,
  patches: { id: string; patch: Partial<TaskDoc> }[],
  scope?: TaskScope,
): Promise<number> {
  if (!patches.length) return 0;
  const c = await col();
  const stamp = now();
  const ops = await Promise.all(
    patches.map(async ({ id, patch }) => ({
      updateOne: {
        filter: { _id: id, userId, ...scope },
        update: {
          $set: await encryptFor("tasks", userId, {
            updatedAt: stamp,
            ...changes(patch),
          }),
        },
      },
    })),
  );
  const res = await c.bulkWrite(ops);
  return res.matchedCount;
}

/** deleteTask for a batch: one deleteMany instead of N deleteOne round trips. */
export async function deleteTasks(
  userId: string,
  ids: string[],
  scope?: TaskScope,
): Promise<number> {
  if (!ids.length) return 0;
  const c = await col();
  const which = { userId, _id: { $in: ids }, ...scope };
  // Deleted tasks leave no row behind, so their projects take the stamp. One read for the batch.
  const gone = await c.find(which, { projection: { projectId: 1 } }).toArray();
  const res = await c.deleteMany(which);
  await touchProjects(
    userId,
    gone.flatMap((t) => (t.projectId ? [t.projectId] : [])),
  );
  return res.deletedCount;
}

export async function getRunningTimerTask(
  userId: string,
): Promise<Task | null> {
  const tasks = await listTasks(userId);
  return tasks.find((t) => t.timerStartedAt) ?? null;
}

async function accumulateRunningTime(task: Task): Promise<number> {
  if (!task.timerStartedAt) return task.timeSpentSec;
  const elapsed = Math.floor(
    (Date.now() - new Date(task.timerStartedAt).getTime()) / 1000,
  );
  return task.timeSpentSec + Math.max(0, elapsed);
}

export async function stopRunningTimers(
  userId: string,
  exceptId?: string,
): Promise<void> {
  const tasks = await listTasks(userId);
  for (const task of tasks) {
    if (!task.timerStartedAt || task.id === exceptId) continue;
    const timeSpentSec = await accumulateRunningTime(task);
    await updateTask(userId, task.id, { timeSpentSec, timerStartedAt: null });
  }
}

export { accumulateRunningTime };

/**
 * Hand a task to another account, in one write: it is never in both and never
 * in neither, and what is sealed is sealed again with the other account's key.
 *
 * `build` gets the task as it is stored now and returns it as the other account
 * will keep it, or null to leave it where it is. Null too when it is not there.
 */
export async function transferTask(
  from: string,
  id: string,
  to: string,
  build: (current: Task) => HandedTask | null,
): Promise<Task | null> {
  const c = await col();
  for (let attempt = 0; attempt < 5; attempt++) {
    const raw = await c.findOne({ _id: id, userId: from });
    if (!raw) return null;
    const task = toDto(taskSchema.parse(await decryptFor("tasks", from, raw)));
    const next = build(task);
    if (!next) return null;
    const full = taskSchema.parse({
      ...next,
      updatedAt: now(),
      _id: id,
      userId: to,
    });
    // Only the row that was read: an edit that landed since is read again, not lost.
    const res = await c.replaceOne(
      {
        _id: id,
        userId: from,
        title: raw.title,
        updatedAt: raw.updatedAt ?? null,
      },
      await encryptFor("tasks", to, full),
    );
    if (res.matchedCount) {
      if (task.projectId) await touchProjects(from, [task.projectId]);
      return toDto(full);
    }
  }
  throw new Error("This task kept changing while it was being moved. Try again.");
}

export async function deleteTask(
  userId: string,
  id: string,
  scope?: TaskScope,
): Promise<boolean> {
  const c = await col();
  const gone = await c.findOneAndDelete(
    { _id: id, userId, ...scope },
    { projection: { projectId: 1 } },
  );
  if (!gone) return false;
  // A deleted task leaves no row behind, so its project takes the stamp.
  if (gone.projectId) await touchProjects(userId, [gone.projectId]);
  return true;
}
