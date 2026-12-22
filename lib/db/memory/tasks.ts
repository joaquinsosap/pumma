import { getStore, newId } from "@/lib/store/memory";
import { toDto, type Task, taskSchema } from "@/lib/schemas";
import type { Subtask, TaskDoc } from "@/lib/schemas";
import {
  applySubtaskChange,
  sameSubtasks,
  type SubtaskChange,
} from "@/lib/subtask-changes";
import { changesTo } from "@/lib/db/checked";
import { touchProjects } from "@/lib/db/memory/projects";

/** Mirrors the mongo layer's NewTaskDoc. See lib/db/mongo/tasks.ts. */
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

/** Every write stamps the task, which is what a project's "last edited" reads. */
const now = () => new Date().toISOString();

const changes = changesTo<TaskDoc>(taskSchema);

/**
 * Holds a write to a task while it is still in this project, and still added by
 * this person when one is named. For writes made by somebody the project is
 * shared with: its owner can take the task out between the check and the write.
 */
export type TaskScope = {
  projectId?: string;
  addedBy?: string;
  /** Only while nothing wrote to it since it was read with this stamp. */
  updatedAt?: string | null;
};

/** A task as another account will keep it. The write itself says whose it is and when. */
export type HandedTask = Omit<TaskDoc, "_id" | "userId" | "updatedAt">;

/** The rows a write may touch: this account's, and inside the scope when there is one. */
const reaches =
  (userId: string, scope?: TaskScope) =>
  (t: TaskDoc): boolean =>
    t.userId === userId &&
    (scope?.projectId === undefined || t.projectId === scope.projectId) &&
    (scope?.addedBy === undefined || t.addedBy === scope.addedBy) &&
    (scope?.updatedAt === undefined ||
      (t.updatedAt ?? null) === scope.updatedAt);

export async function listTasks(userId: string): Promise<Task[]> {
  const store = getStore();
  return store.tasks
    .filter((t) => t.userId === userId)
    .map((t) => toDto(taskSchema.parse(t)));
}

/** See the Mongo implementation. The long text is dropped here too, so both backends hand the planner the same thing. */
export async function listTasksForPlanning(
  userId: string,
  from: string,
  to: string,
  projectId?: string,
): Promise<Task[]> {
  return getStore()
    .tasks.filter((t) => {
      const day = (t.due ?? "").slice(0, 10);
      return (
        t.userId === userId &&
        (!projectId || t.projectId === projectId) &&
        t.status !== "done" &&
        day >= from &&
        day <= to
      );
    })
    .map((t) =>
      toDto(taskSchema.parse({ ...t, description: "", subtasks: [] })),
    );
}

export async function getTask(
  userId: string,
  id: string,
): Promise<Task | null> {
  const store = getStore();
  const doc = store.tasks.find((t) => t._id === id && t.userId === userId);
  return doc ? toDto(taskSchema.parse(doc)) : null;
}

export async function getTasksByDue(
  userId: string,
  date: string,
): Promise<Task[]> {
  const tasks = await listTasks(userId);
  return tasks.filter((t) => (t.due ?? "").slice(0, 10) === date);
}

export async function getCarryoverTasks(
  userId: string,
  today: string,
): Promise<Task[]> {
  const tasks = await listTasks(userId);
  return tasks.filter(
    (t) =>
      t.status !== "done" &&
      (t.due ?? "").slice(0, 10) < today &&
      (t.due ?? "") !== "",
  );
}

export async function getTasksByProject(
  userId: string,
  projectId: string,
): Promise<Task[]> {
  const tasks = await listTasks(userId);
  return tasks.filter((t) => t.projectId === projectId);
}

/** Mirrors the mongo layer: one project's tasks, for somebody the project is shared with. */
export async function listProjectTasks(
  userId: string,
  projectId: string,
): Promise<Task[]> {
  return getStore()
    .tasks.filter((t) => t.userId === userId && t.projectId === projectId)
    .map((t) => toDto(taskSchema.parse(t)));
}

/** One pass over the store for a bounded set of ids, instead of one getTask
 * lookup per id — mirrors the mongo layer's $in query. */
export async function getTasksByIds(
  userId: string,
  ids: string[],
): Promise<Task[]> {
  if (!ids.length) return [];
  const wanted = new Set(ids);
  const store = getStore();
  return store.tasks
    .filter((t) => t.userId === userId && wanted.has(t._id))
    .map((t) => toDto(taskSchema.parse(t)));
}

/** The database refuses an id it already holds, so an undo can't write over a task that is there. */
function refuseTaken(docs: NewTaskDoc[]): void {
  const taken = new Set(getStore().tasks.map((t) => t._id));
  if (docs.some((d) => d._id && taken.has(d._id))) {
    throw new Error("E11000 duplicate key: _id");
  }
}

export async function insertTask(doc: NewTaskDoc): Promise<Task> {
  refuseTaken([doc]);
  const store = getStore();
  const full = taskSchema.parse({
    description: "",
    subtasks: [],
    timeSpentSec: 0,
    timerStartedAt: null,
    updatedAt: now(),
    ...doc,
    _id: doc._id ?? newId(),
  });
  store.tasks.unshift(full);
  return toDto(full);
}

/** insertTask for a batch. Reversed before unshift so the final order matches
 * calling insertTask once per doc in order (each unshift puts the newest
 * doc frontmost, so the last-inserted ends up first). */
export async function insertTasks(docs: NewTaskDoc[]): Promise<Task[]> {
  if (!docs.length) return [];
  refuseTaken(docs);
  const store = getStore();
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
  store.tasks.unshift(...fulls.slice().reverse());
  return fulls.map((full) => toDto(full));
}

export async function updateTask(
  userId: string,
  id: string,
  patch: Partial<TaskDoc>,
  scope?: TaskScope,
): Promise<Task | null> {
  const store = getStore();
  const mine = reaches(userId, scope);
  const idx = store.tasks.findIndex((t) => t._id === id && mine(t));
  if (idx < 0) return null;
  // A moved task carries its stamp into the project it lands in.
  store.tasks[idx] = {
    ...store.tasks[idx],
    updatedAt: now(),
    ...changes(patch),
  };
  return toDto(taskSchema.parse(store.tasks[idx]));
}

/** Mirrors the mongo layer's changeSubtask. */
export async function changeSubtask(
  userId: string,
  id: string,
  change: SubtaskChange,
  scope?: TaskScope,
): Promise<Task | null> {
  const store = getStore();
  const mine = reaches(userId, scope);
  const idx = store.tasks.findIndex((t) => t._id === id && mine(t));
  if (idx < 0) return null;
  const subtasks = applySubtaskChange(store.tasks[idx].subtasks, change);
  if (!subtasks) return null;
  store.tasks[idx] = { ...store.tasks[idx], subtasks, updatedAt: now() };
  return toDto(taskSchema.parse(store.tasks[idx]));
}

export async function rewriteSubtasks(
  userId: string,
  id: string,
  build: (current: Subtask[]) => Subtask[],
  scope?: TaskScope,
): Promise<Task | null> {
  const store = getStore();
  const mine = reaches(userId, scope);
  const idx = store.tasks.findIndex((t) => t._id === id && mine(t));
  if (idx < 0) return null;
  const subtasks = build(store.tasks[idx].subtasks);
  if (!sameSubtasks(subtasks, store.tasks[idx].subtasks)) {
    store.tasks[idx] = { ...store.tasks[idx], subtasks, updatedAt: now() };
  }
  return toDto(taskSchema.parse(store.tasks[idx]));
}

/** updateTask for a batch, mirroring the mongo layer's bulkWrite. Returns how
 * many ids actually matched an existing task. */
export async function updateTasks(
  userId: string,
  patches: { id: string; patch: Partial<TaskDoc> }[],
  scope?: TaskScope,
): Promise<number> {
  const store = getStore();
  const mine = reaches(userId, scope);
  const stamp = now();
  let matched = 0;
  for (const { id, patch } of patches) {
    const idx = store.tasks.findIndex((t) => t._id === id && mine(t));
    if (idx < 0) continue;
    store.tasks[idx] = {
      ...store.tasks[idx],
      updatedAt: stamp,
      ...changes(patch),
    };
    matched++;
  }
  return matched;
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

/** Mirrors the mongo layer's transferTask: one row, handed over whole. */
export async function transferTask(
  from: string,
  id: string,
  to: string,
  build: (current: Task) => HandedTask | null,
): Promise<Task | null> {
  const store = getStore();
  const idx = store.tasks.findIndex((t) => t._id === id && t.userId === from);
  if (idx < 0) return null;
  const task = toDto(taskSchema.parse(store.tasks[idx]));
  const next = build(task);
  if (!next) return null;
  store.tasks[idx] = taskSchema.parse({
    ...next,
    updatedAt: now(),
    _id: id,
    userId: to,
  });
  if (task.projectId) await touchProjects(from, [task.projectId]);
  return toDto(taskSchema.parse(store.tasks[idx]));
}

export async function deleteTask(
  userId: string,
  id: string,
  scope?: TaskScope,
): Promise<boolean> {
  const store = getStore();
  const mine = reaches(userId, scope);
  const gone = store.tasks.find((t) => t._id === id && mine(t));
  if (!gone) return false;
  store.tasks = store.tasks.filter((t) => t !== gone);
  // A deleted task leaves no row behind, so its project takes the stamp.
  if (gone.projectId) await touchProjects(userId, [gone.projectId]);
  return true;
}

/** deleteTask for a batch, mirroring the mongo layer's deleteMany. */
export async function deleteTasks(
  userId: string,
  ids: string[],
  scope?: TaskScope,
): Promise<number> {
  if (!ids.length) return 0;
  const wanted = new Set(ids);
  const store = getStore();
  const mine = reaches(userId, scope);
  const gone = store.tasks.filter((t) => wanted.has(t._id) && mine(t));
  store.tasks = store.tasks.filter((t) => !gone.includes(t));
  await touchProjects(
    userId,
    gone.flatMap((t) => (t.projectId ? [t.projectId] : [])),
  );
  return gone.length;
}
