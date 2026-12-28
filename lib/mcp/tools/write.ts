/**
 * Create and update tools.
 *
 * Apart from a task's subtask list and order, the habit log and goal progress,
 * these do not write rows themselves. They build the same op the assistant's changeset
 * builds and hand it to `lib/mutations/entities`, which is also what
 * the UI's server actions go through. That is the whole point of the
 * extraction: creating a project mints its flagship tag, filing a task under
 * one moves its project tag and adds that flagship, every entity carries a
 * life tag and derives `lifeArea` from it, a goal's category mirrors its life
 * area, and finishing a task restamps its project's progress. None of that is
 * obvious, none of it is local, and a second implementation of it here would
 * drift from the first within a month.
 *
 * `resolveExisting` is passed as the reference resolver because MCP callers
 * work with ids that already exist. The assistant needs a real resolver so an
 * op can point at a row created earlier in the same batch; nothing here has a
 * batch.
 */
import "server-only";
import * as z from "zod/v4";
import { defineTool } from "@/lib/mcp/registry";
import {
  applyCreate,
  applyUpdate,
  resolveExisting,
  type Ctx,
} from "@/lib/mutations/entities";
import { listHabits } from "@/lib/db/habits";
import { markHabitEntry } from "@/lib/db/habitEntries";
import { listGoals, updateGoal as updateGoalRow } from "@/lib/db/goals";
import { updateTask as updateOwnTask } from "@/lib/db/tasks";
import {
  ensureTags,
  getProject,
  getTask,
  listNotes,
  listProjects,
  listTags,
  listTasks,
  rewriteSubtasks,
  updateTask as updateSharedTask,
  updateTasks,
} from "@/lib/sharing/access";
import { needsProjectSaid } from "@/lib/project-needed";
import { looseRefusal } from "@/lib/project-needed-server";
import { noteReadIn } from "@/lib/sharing/draft-check";
import {
  moveRefused,
  NOT_THEIR_NOTE,
  NOT_THEIR_PROJECT,
  otherPeople,
  othersCount,
  taskRefused,
} from "@/lib/mcp/shared";
import {
  projectIdFromTags,
  withProjectTags,
  withSingleProjectTag,
} from "@/lib/project-tags";
import { TICKET_URL_MAX, ticketFromUrl } from "@/lib/ticket-link";
import { ticketUrlFromInput } from "@/lib/jira/connection-server";
import { statusLockOf } from "@/lib/jira/status-lock-server";
import { syncGoalsForProject } from "@/lib/goal-sync-server";
import {
  dayIn,
  planOf,
  setDates,
  type AskedDates,
} from "@/lib/task-dates";
import { AFTER_MAX, closesCircle, linksOf } from "@/lib/project-timeline";
import { isoDateInTz } from "@/lib/timezone";
import {
  assertMcpAllowed,
  assertScope,
  McpPolicyError,
  McpScopeError,
} from "@/lib/mcp/policy";
import {
  sameSubtasks,
  subtaskChanges,
  subtasksFromInput,
  tickedSubtasks,
  withRowsAddedSince,
  type SubtaskInput,
} from "@/lib/mcp/subtasks";
import {
  changesTags,
  planTagChange,
  type TagChange,
  type TagNames,
} from "@/lib/mcp/task-tags";
import { MAX_SUBTASKS } from "@/lib/subtask-changes";
import {
  boardNote,
  columnOf,
  orderPatches,
  placeAfter,
} from "@/lib/mcp/task-position";
import type { McpCaller } from "@/lib/mcp/context";
import type { CreateOp, UpdateOp } from "@/lib/ai/changeset-schema";
import type { Project, Task } from "@/lib/schemas";

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .describe("YYYY-MM-DD");

/** A day, with its hour or without. Null takes the date off. */
const taskDate = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}(T([01]\d|2[0-3]):[0-5]\d)?$/,
    "Use YYYY-MM-DD, or YYYY-MM-DDTHH:MM",
  );
const START = "The first day it is worked on. YYYY-MM-DD, or YYYY-MM-DDTHH:MM with an hour, in the user's time zone.";
const END = "The last day it is worked on, written the same way. Not the deadline: that is due.";
const DUE = "The day it has to be ready, its deadline, written the same way. Apart from start and end.";
const OFF = " null takes it off.";
const dateFields = {
  start: taskDate.nullable().optional().describe(START + OFF),
  end: taskDate.nullable().optional().describe(END + OFF),
  due: taskDate.nullable().optional().describe(DUE + OFF),
};
const DATE_KEYS = ["start", "end", "due"] as const;

/** An end before its start, said instead of put right: the caller mixed something up. */
const wrongWayRound = (dates: AskedDates): string | null =>
  dates.start && dates.end && dates.end < dates.start.slice(0, dates.end.length)
    ? `The end ${dates.end} is before the start ${dates.start}.`
    : null;

// Same limits as the app's own task editor, which also trims and keeps a title to one line.
const subtasksField = z
  .array(
    z.strictObject({
      title: z
        .string()
        .trim()
        .min(1)
        .max(500)
        .regex(/^[^\r\n]+$/, "Keep a subtask title to one line"),
      done: z.boolean().optional(),
    }),
  )
  .max(200);

const tagNamesField = z.array(z.string().trim().min(1).max(40)).max(20);

const lifeArea = z.enum(["personal", "work"]);

const ticketUrlField = z.string().max(TICKET_URL_MAX);
const NOT_A_LINK =
  "That is not a link that can be stored: send the ticket page's full address, starting with https://, with no sign-in written into it.";

/** Build the context the mutation layer expects for a single-entity write. */
async function contextFor(caller: McpCaller): Promise<Ctx> {
  return {
    td: isoDateInTz(new Date(), caller.timeZone),
    tags: await listTags(caller.userId),
    resolve: resolveExisting,
    touchedProjects: new Set<string>(),
  };
}

/**
 * Recompute the goals above any project this call disturbed.
 *
 * A project's own percentage is derived at render time from its tasks
 * (`projectProgress` in lib/metrics), so nothing needs writing for that. A
 * GOAL's progress is different: it is stored, and it is computed from the
 * projects, tasks and habits underneath it, so finishing a task leaves the
 * goal above it stale until someone says so. The mutation layer records which
 * projects were touched; this is where that gets acted on, exactly as the
 * changeset apply path and the UI's own actions do.
 */
async function settle(caller: McpCaller, ctx: Ctx): Promise<void> {
  for (const projectId of ctx.touchedProjects) {
    await syncGoalsForProject(caller.userId, projectId);
  }
}

/** Drop undefined so an omitted field reads as "unchanged", never as "clear". */
function fields<T extends Record<string, unknown>>(input: T): T {
  return Object.fromEntries(
    Object.entries(input).filter(([, v]) => v !== undefined),
  ) as T;
}

const refuse = (text: string) => ({ text, data: { ok: false } });

// ---------------------------------------------------------------------------
// Create

/** The project a new task lands in: the one named, else the one its tags file into, as applyCreate decides it. */
async function landingProject(
  caller: McpCaller,
  ctx: Ctx,
  input: { projectId?: string; tags?: string[] },
): Promise<Project | null> {
  const names = (input.tags ?? []).map((n) => n.toLowerCase());
  const named = ctx.tags.filter((t) => names.includes(t.name.toLowerCase()));
  const id =
    input.projectId ||
    projectIdFromTags(
      named.map((t) => t.id),
      ctx.tags,
    );
  return id ? getProject(caller.userId, id) : null;
}

export const createTask = defineTool({
  name: "create_task",
  title: "Create a task",
  description:
    "Add a task. Returns its id. To put it in a project, pass a projectId from list_projects, or tag it with that project's own tag. " +
    "A new task lands on top of its column; move_task places it elsewhere. " +
    "In a project shared with other people, all of them see the task and its text: put nothing private in it that the user did not ask to share.",
  opClass: "create",
  inputSchema: z.object({
    title: z.string().min(1).max(200),
    description: z.string().max(5000).optional(),
    start: taskDate.optional().describe(START),
    end: taskDate.optional().describe(END),
    due: taskDate.optional().describe(DUE),
    priority: z.enum(["low", "med", "high"]).optional().describe("Defaults to med."),
    projectId: z.string().optional(),
    lifeArea: lifeArea.optional().describe("Defaults to personal."),
    tags: z
      .array(z.string().max(40))
      .max(10)
      .optional()
      .describe("Tag names. Created if they do not exist."),
    subtasks: subtasksField
      .optional()
      .describe("The task's checklist. done defaults to false."),
    ticketUrl: ticketUrlField
      .optional()
      .describe(
        "Link to this task's ticket in an outside tracker, such as a Jira issue page. The ticket key is read from the link.",
      ),
  }),
  handler: async (input, caller) => {
    const mixed = wrongWayRound(input);
    if (mixed) return refuse(mixed);
    // Sent at all, it has to name a ticket: a blank one is a mistake to report, not "no ticket".
    let ticketUrl: string | null = null;
    if (input.ticketUrl !== undefined) {
      const ticket = await ticketUrlFromInput(caller.userId, input.ticketUrl);
      if (!ticket.ok || !ticket.url) {
        return {
          text: ticket.ok ? NOT_A_LINK : ticket.error,
          data: { ok: false },
        };
      }
      ticketUrl = ticket.url;
    }
    const ctx = await contextFor(caller);
    // Asked before anything is made, tags included.
    const project = await landingProject(caller, ctx, input);
    if (project?.sharing?.role === "viewer") {
      return refuse("The user can view that project, not add to it.");
    }
    if (!project && (await looseRefusal(caller.userId))) {
      return refuse(needsProjectSaid(await listProjects(caller.userId)));
    }
    if (project?.sharing?.owner && ticketUrl) {
      return refuse(
        "A task that follows a ticket stays in the user's own projects.",
      );
    }
    const op: CreateOp = {
      op: "create" as const,
      entity: "task",
      refId: "mcp",
      fields: fields({
        title: input.title,
        description: input.description,
        date: input.due,
        startDate: input.start,
        endDate: input.end,
        priority: input.priority,
        projectId: input.projectId,
        lifeArea: input.lifeArea,
        tagNames: input.tags,
      }),
    } as CreateOp;
    const made = await applyCreate(caller.userId, op, ctx, {
      subtasks: subtasksFromInput(input.subtasks ?? [], []),
      ticketUrl,
    });
    if (!made) return { text: "Could not create that task.", data: { ok: false } };

    const others = othersCount(project);
    const text =
      `Created task "${made.title}" (id ${made.id}).` +
      (others
        ? ` Its project is shared, so ${otherPeople(others)} can see it.`
        : "");
    const data = {
      ok: true,
      id: made.id,
      title: made.title,
      ...(others && { sharedWith: others }),
    };
    try {
      await settle(caller, ctx);
    } catch (err) {
      // The row is in: an error here would read as failed, and a retry would make a second task.
      console.error("[mcp] create_task: goal sync failed", err);
      return {
        text: `${text} If its project has a goal, that goal did not update, and catches up the next time a task in that project changes status. Do not create this task again.`,
        data: { ...data, goalSynced: false },
        entityIds: [made.id],
      };
    }
    return { text, data, entityIds: [made.id] };
  },
});

export const createNote = defineTool({
  name: "create_note",
  title: "Create a note",
  description: "Add a note. Returns its id.",
  opClass: "create",
  inputSchema: z.object({
    title: z.string().min(1).max(200),
    body: z.string().max(20000).optional(),
    lifeArea: lifeArea.optional(),
    tags: z.array(z.string().max(40)).max(10).optional(),
  }),
  handler: async (input, caller) => {
    const ctx = await contextFor(caller);
    const made = await applyCreate(
      caller.userId,
      {
        op: "create" as const,
        entity: "note",
        refId: "mcp",
        fields: fields({
          title: input.title,
          description: input.body,
          lifeArea: input.lifeArea,
          tagNames: input.tags,
        }),
      } as CreateOp,
      ctx,
    );
    await settle(caller, ctx);
    if (!made) return { text: "Could not create that note.", data: { ok: false } };
    const others = noteReadIn(input.tags, {
      projects: await listProjects(caller.userId),
      tags: ctx.tags,
    }).reduce((n, p) => n + othersCount(p), 0);
    return {
      text:
        `Created note "${made.title}" (id ${made.id}).` +
        (others
          ? ` The user shares their notes in its project, so ${otherPeople(others)} can read it.`
          : ""),
      data: {
        ok: true,
        id: made.id,
        title: made.title,
        ...(others && { sharedWith: others }),
      },
      entityIds: [made.id],
    };
  },
});

export const createProject = defineTool({
  name: "create_project",
  title: "Create a project",
  description:
    "Add a project. Returns its id. A tag named after the project is created with it, which is how tasks get filed into it.",
  opClass: "create",
  inputSchema: z.object({
    title: z.string().min(1).max(200),
    description: z.string().max(5000).optional(),
    goalId: z.string().optional().describe("Link it to a goal, from list_goals."),
    start: isoDate.optional().describe("The day it starts. YYYY-MM-DD"),
    due: isoDate.optional().describe("The day the whole project is due. YYYY-MM-DD"),
    lifeArea: lifeArea.optional(),
  }),
  handler: async (input, caller) => {
    const ctx = await contextFor(caller);
    const made = await applyCreate(
      caller.userId,
      {
        op: "create" as const,
        entity: "project",
        refId: "mcp",
        fields: fields({
          title: input.title,
          description: input.description,
          goalId: input.goalId,
          startDate: input.start,
          date: input.due,
          lifeArea: input.lifeArea,
        }),
      } as CreateOp,
      ctx,
    );
    await settle(caller, ctx);
    if (!made) return { text: "Could not create that project.", data: { ok: false } };
    return {
      text: `Created project "${made.title}" (id ${made.id}).`,
      data: { ok: true, id: made.id, title: made.title },
      entityIds: [made.id],
    };
  },
});

export const createGoal = defineTool({
  name: "create_goal",
  title: "Create a goal",
  description:
    "Add a goal. Returns its id. Progress is derived from the work underneath it, so it cannot be set directly.",
  opClass: "create",
  inputSchema: z.object({
    title: z.string().min(1).max(200),
    targetDate: isoDate.optional(),
    lifeArea: lifeArea.optional(),
  }),
  handler: async (input, caller) => {
    const ctx = await contextFor(caller);
    const made = await applyCreate(
      caller.userId,
      {
        op: "create" as const,
        entity: "goal",
        refId: "mcp",
        fields: fields({
          title: input.title,
          date: input.targetDate,
          lifeArea: input.lifeArea,
        }),
      } as CreateOp,
      ctx,
    );
    await settle(caller, ctx);
    if (!made) return { text: "Could not create that goal.", data: { ok: false } };
    return {
      text: `Created goal "${made.title}" (id ${made.id}).`,
      data: { ok: true, id: made.id, title: made.title },
      entityIds: [made.id],
    };
  },
});

export const createHabit = defineTool({
  name: "create_habit",
  title: "Create a habit",
  description: "Add a habit. Returns its id.",
  opClass: "create",
  inputSchema: z.object({
    name: z.string().min(1).max(200),
    frequency: z.enum(["daily", "weekly", "monthly"]).optional().describe("Defaults to daily."),
    lifeArea: lifeArea.optional(),
  }),
  handler: async (input, caller) => {
    const ctx = await contextFor(caller);
    const made = await applyCreate(
      caller.userId,
      {
        op: "create" as const,
        entity: "habit",
        refId: "mcp",
        fields: fields({
          title: input.name,
          frequency: input.frequency,
          lifeArea: input.lifeArea,
        }),
      } as CreateOp,
      ctx,
    );
    await settle(caller, ctx);
    if (!made) return { text: "Could not create that habit.", data: { ok: false } };
    return {
      text: `Created habit "${made.title}" (id ${made.id}).`,
      data: { ok: true, id: made.id, title: made.title },
      entityIds: [made.id],
    };
  },
});

export const createMeeting = defineTool({
  name: "create_meeting",
  title: "Create a meeting",
  description:
    "Add a meeting to the user's own agenda. Cannot touch events from subscribed calendars, which are read-only mirrors.",
  opClass: "create",
  inputSchema: z.object({
    title: z.string().min(1).max(200),
    date: isoDate.describe("The day, or the first day when it repeats."),
    time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM, 24 hour")
      .describe("HH:MM, 24 hour."),
    durationMins: z.number().int().min(5).max(600).default(30),
    notes: z.string().max(1000).optional(),
    lifeArea: lifeArea.optional(),
  }),
  handler: async (input, caller) => {
    const ctx = await contextFor(caller);
    const made = await applyCreate(
      caller.userId,
      {
        op: "create" as const,
        entity: "meeting",
        refId: "mcp",
        fields: fields({
          title: input.title,
          date: input.date,
          time: input.time,
          durationMins: input.durationMins,
          description: input.notes,
          lifeArea: input.lifeArea,
        }),
      } as CreateOp,
      ctx,
    );
    await settle(caller, ctx);
    if (!made) return { text: "Could not create that meeting.", data: { ok: false } };
    return {
      text: `Created meeting "${made.title}" on ${input.date} at ${input.time} (id ${made.id}).`,
      data: { ok: true, id: made.id, title: made.title },
      entityIds: [made.id],
    };
  },
});

// ---------------------------------------------------------------------------
// Update

/** Shared shape: apply an update op and report what happened. */
async function runUpdate(
  caller: McpCaller,
  entity: UpdateOp["entity"],
  id: string,
  patch: Record<string, unknown>,
  what: string,
  retag?: TagChange,
) {
  if (Object.keys(patch).length === 0 && !retag) {
    return { text: "Nothing to change: no fields were given.", data: { ok: false } };
  }
  const ctx = await contextFor(caller);
  const tagIds = retag && {
    add: [...retag.add, ...(await ensureTags(caller.userId, retag.create))],
    remove: retag.remove,
  };
  // The dates go beside the fields, where null can say "take it off".
  const said = { ...patch };
  const dates: AskedDates = {};
  if (entity === "task" || entity === "project") {
    for (const key of DATE_KEYS) {
      if (key in said) dates[key] = said[key] as string | null;
      delete said[key];
    }
  }
  const before = await applyUpdate(
    caller.userId,
    {
      op: "update" as const,
      entity,
      id,
      label: what,
      fields: said,
      // The assistant fills `before` so its diff view can render old to new
      // without a re-fetch. Nothing renders a diff here, and applyUpdate reads
      // the current row itself to build the reversing patch, so an empty one
      // is correct rather than merely tolerated.
      before: {},
    } as UpdateOp,
    ctx,
    { retag: tagIds, dates },
  );
  await settle(caller, ctx);
  if (!before) {
    // The repository is scoped to this user, so a missing row and someone
    // else's row are the same answer, which is the answer they should be.
    return {
      text: `No ${entity} with id ${id}, or nothing changed.`,
      data: { ok: false },
    };
  }
  const changed = [...Object.keys(patch), ...(retag ? ["tags"] : [])];
  return {
    text: `Updated ${entity} ${id}. Changed: ${changed.join(", ")}.`,
    data: { ok: true, id, changed },
    entityIds: [id],
  };
}

/** Dropping a row is a delete, whichever tool asks for it. Usually it is a list sent short by mistake, so the refusal says how to keep them. */
function assertMayDropSubtasks(caller: McpCaller, removed: number): void {
  const keep =
    `This list leaves out ${removed} subtask${removed === 1 ? "" : "s"} already on the task, which would delete ${removed === 1 ? "it" : "them"}. ` +
    `To add, reorder or tick subtasks, send the whole list, including the ones to keep. ` +
    `A different title counts as a new subtask, so renaming one deletes the old one.`;
  try {
    assertScope({ scope: [...caller.scopes].join(" ") }, "delete");
    assertMcpAllowed(caller.settings, "delete");
  } catch (err) {
    if (err instanceof McpScopeError) {
      throw new McpScopeError(
        err.missing,
        `${keep} Really deleting needs this connection reconnected with the delete permission.`,
      );
    }
    throw new McpPolicyError(
      `${keep} Really deleting needs the account owner to allow it in PUMMA under Settings, Connections.`,
      "delete",
    );
  }
}

/** What a call can ask of a task besides its plain fields. */
type TaskExtras = {
  given?: SubtaskInput[];
  tick?: boolean;
  tagNames?: TagNames;
};

/** What a call asks of a task in a project with other people in it that it can't have. One refused part turns the whole call down, so a reply never describes half of it. */
async function sharedRefusal(
  caller: McpCaller,
  task: Task,
  patch: Record<string, unknown>,
  { given, tick, tagNames }: TaskExtras,
): Promise<string | null> {
  const words = Object.keys(patch).some(
    (key) => key !== "status" && key !== "projectId",
  );
  if (words || given !== undefined || tick || tagNames) {
    const refused = taskRefused(task, "edit");
    if (refused) return refused;
  }
  if (patch.status && patch.status !== task.status) {
    const refused = taskRefused(task, "tick");
    if (refused) return refused;
  }
  if (patch.lifeArea && task.shared?.owner) {
    return "Which side a shared task shows up on is picked once, in its project.";
  }
  return typeof patch.projectId === "string"
    ? moveRefused(task, await getProject(caller.userId, patch.projectId))
    : null;
}

/** The tag change a call asks for, checked before anything is written, against the project the same call may move the task to. */
async function planTags(
  caller: McpCaller,
  task: Task,
  patch: Record<string, unknown>,
  names: TagNames,
) {
  const tags = await listTags(caller.userId);
  const projectId = (patch.projectId as string | undefined) || task.projectId;
  const tagIds =
    projectId === task.projectId
      ? task.tagIds
      : withProjectTags(
          withSingleProjectTag(task.tagIds, projectId, tags),
          projectId ? await getProject(caller.userId, projectId) : null,
          tags,
        );
  return planTagChange(
    names,
    { tagIds, shared: task.shared },
    projectId,
    tags,
    Boolean(patch.lifeArea),
  );
}

/** What a reply says of the tags: counts in the words, and in the data the names the caller sent. */
function tagReport({ create, notOnTask }: TagChange) {
  const n = (count: number, one: string, many: string) =>
    `${count} ${count === 1 ? one : many}`;
  return {
    text:
      (create.length
        ? ` ${n(create.length, "of the added tags is", "of the added tags are")} new: if that was a typo, take it off again.`
        : "") +
      (notOnTask.length
        ? ` ${n(notOnTask.length, "tag to remove was", "tags to remove were")} not on the task.`
        : ""),
    data: {
      ...(create.length && { newTags: create }),
      ...(notOnTask.length && { notOnTask }),
    },
  };
}

/** runTaskLocked with the tags settled first, so a refused tag leaves the whole task alone. */
async function runTaskUpdate(
  caller: McpCaller,
  id: string,
  patch: Record<string, unknown>,
  opts: TaskExtras = {},
) {
  const task = await getTask(caller.userId, id);
  const refused = task && (await sharedRefusal(caller, task, patch, opts));
  if (refused) return refuse(`${refused} Nothing changed.`);
  const { tagNames, ...rest } = opts;
  if (!tagNames) return runTaskLocked(caller, id, task, patch, rest);
  if (!task) return refuse(`No task with id ${id}.`);

  const plan = await planTags(caller, task, patch, tagNames);
  if (!plan.ok) {
    return {
      text: `${plan.error} Nothing changed.`,
      data: { ok: false, tag: plan.tag },
    };
  }
  const report = tagReport(plan.change);
  const retag = changesTags(plan.change) ? plan.change : undefined;
  const asksMore =
    Object.keys(patch).length > 0 || rest.given !== undefined;
  const res =
    retag || asksMore
      ? await runTaskLocked(caller, id, task, patch, { ...rest, retag })
      : {
          text: `Task ${id} already has those tags as asked. Nothing changed.`,
          data: { ok: true, id, changed: [] },
          entityIds: [id],
        };
  return res.data.ok
    ? {
        ...res,
        text: res.text + report.text,
        data: { ...res.data, ...report.data },
      }
    : res;
}

type TaskWrites = Omit<TaskExtras, "tagNames"> & { retag?: TagChange };

/**
 * runTaskUpdateAsked, minding a task whose ticket is somebody else's in Jira: its
 * status follows Jira. A call that only changes the status (or completes the
 * task) is turned down; one that changes more applies the rest and says the
 * status was kept.
 */
async function runTaskLocked(
  caller: McpCaller,
  id: string,
  task: Task | null,
  patch: Record<string, unknown>,
  opts: TaskWrites,
) {
  if (!patch.status) return runTaskUpdateAsked(caller, id, patch, opts);
  const lock =
    task && task.status !== patch.status ? await statusLockOf(caller.userId, task) : null;
  if (!lock) return runTaskUpdateAsked(caller, id, patch, opts);
  const rest = { ...patch };
  delete rest.status;
  if (!Object.keys(rest).length && opts.given === undefined && !opts.retag) {
    return { text: `${lock} Nothing changed.`, data: { ok: false } };
  }
  const res = await runTaskUpdateAsked(caller, id, rest, {
    given: opts.given,
    retag: opts.retag,
  });
  return { ...res, text: `${res.text} The status was kept: ${lock}` };
}

/** runUpdate plus the subtask list the call asks for: the one given, or every box ticked when it says so. */
async function runTaskUpdateAsked(
  caller: McpCaller,
  id: string,
  patch: Record<string, unknown>,
  { given, tick, retag }: TaskWrites,
) {
  const closing = patch.status === "done";
  const writesList = given !== undefined || tick === true;
  if (!writesList && !closing) {
    return runUpdate(caller, "task", id, patch, "task", retag);
  }

  const list = { added: 0, removed: 0, changed: false };
  let firstRead: Set<string> | undefined;
  // Straight to the row, since no metric reads subtasks; first, so nothing slow sits between that read and this write.
  const current = writesList
    ? await rewriteSubtasks(caller.userId, id, (stored) => {
        firstRead ??= new Set(stored.map((s) => s.id));
        const next = given
          ? withRowsAddedSince(subtasksFromInput(given, stored), stored, firstRead)
          : tickedSubtasks(stored);
        // A full list can only go over when a row landed during the write, so reading again sorts it out.
        if (next.length > MAX_SUBTASKS) {
          throw new Error(
            `A task can hold ${MAX_SUBTASKS} subtasks, and rows were added to this one just now. Read it again and send a shorter list.`,
          );
        }
        const { added, removed } = subtaskChanges(stored, next);
        // Before anything is written.
        if (removed) assertMayDropSubtasks(caller, removed);
        list.added = added;
        list.removed = removed;
        list.changed = !sameSubtasks(next, stored);
        return next;
      })
    : await getTask(caller.userId, id);
  if (!current) {
    return {
      text: `No task with id ${id}, or nothing changed.`,
      data: { ok: false },
    };
  }

  // Already closed: done again would restamp the date, but a retry still has to repair the goal above it.
  const rest = { ...patch };
  if (closing && current.status === "done" && current.completedAt) {
    delete rest.status;
    if (current.projectId) {
      await syncGoalsForProject(caller.userId, current.projectId);
    }
  }
  if (Object.keys(rest).length || retag) {
    const updated = await runUpdate(caller, "task", id, rest, "task", retag);
    if (!updated.data.ok) return updated;
  }

  const changed = [
    ...Object.keys(rest),
    ...(retag ? ["tags"] : []),
    ...(list.changed ? ["subtasks"] : []),
  ];
  const counts =
    list.added || list.removed
      ? ` (${list.added} added, ${list.removed} removed)`
      : "";
  return {
    text: changed.length
      ? `Updated task ${id}. Changed: ${changed.join(", ")}${list.changed ? counts : ""}.`
      : `Task ${id} is already like that. Nothing changed.`,
    data: { ok: true, id, changed },
    entityIds: [id],
  };
}

export const updateTask = defineTool({
  name: "update_task",
  title: "Update a task",
  description:
    "Change a task. Only the fields you pass are touched. Setting status to doing gives it a start, today, unless it has one; to done stamps the completion date unless the task is already closed, and updates the project's progress. Subtasks only change when you send a list. Tags change through addTags and removeTags, and the ones you don't name stay. " +
    "In a project shared with other people, all of them see the change, and a task can't be moved into one from here.",
  opClass: "update",
  inputSchema: z.object({
    id: z.string(),
    title: z.string().min(1).max(200).optional(),
    description: z.string().max(5000).optional(),
    status: z.enum(["todo", "doing", "done"]).optional(),
    priority: z.enum(["low", "med", "high"]).optional(),
    ...dateFields,
    projectId: z.string().optional(),
    lifeArea: lifeArea.optional(),
    addTags: tagNamesField
      .optional()
      .describe(
        "Tag names to put on, without #. A name that does not exist is created, so check the spelling. Another project's own tag is refused: send projectId to move the task.",
      ),
    removeTags: tagNamesField
      .optional()
      .describe(
        "Tag names to take off this task; the tag itself is not deleted. The tag that files the task in its project stays on.",
      ),
    subtasks: subtasksField
      .optional()
      .describe(
        "Replaces the whole checklist, so send the items to keep too; get_task returns the current list. A title already on the task keeps its tick unless done says otherwise, ignoring case and outer spaces. Leave done out unless you are changing it: a value from an old read undoes a tick made since. Any other title is new and starts unticked. Leaving a subtask out removes it, which needs delete permission.",
      ),
  }),
  handler: async (input, caller) => {
    const { id, subtasks, addTags = [], removeTags = [], ...rest } = input;
    const mixed = wrongWayRound(input);
    if (mixed) return refuse(`${mixed} Nothing changed.`);
    return runTaskUpdate(caller, id, fields(rest), {
      given: subtasks,
      ...((addTags.length || removeTags.length) && {
        tagNames: { add: addTags, remove: removeTags },
      }),
    });
  },
});

/** The dates of a task as they stand, for a reply that says what they were. */
const datesNow = (task: Task) => ({
  ...planOf(task),
  due: task.due,
  finished: task.status === "done" ? dayIn(task.completedAt) : null,
});

export const setTaskDates = defineTool({
  name: "set_task_dates",
  title: "Set the dates of many tasks",
  description:
    "Set when up to 100 tasks start, end and are due, in one call, and the day a done one was finished. " +
    "Only the dates you pass change. The reply gives, for each task, the dates it had before, so keep it to put them back. " +
    "A task that can't take its dates is left alone and named in the reply; the rest are saved.",
  opClass: "update",
  inputSchema: z.object({
    tasks: z
      .array(
        z.strictObject({
          id: z.string(),
          ...dateFields,
          finished: isoDate
            .optional()
            .describe("The day it was finished. Only for a task that is done."),
        }),
      )
      .min(1)
      .max(100),
  }),
  handler: async ({ tasks: asked }, caller) => {
    const today = isoDateInTz(new Date(), caller.timeZone);
    const byId = new Map(
      (await listTasks(caller.userId)).map((t) => [t.id, t]),
    );
    const saved: { id: string; before: object; after: object }[] = [];
    const left: { id: string; why: string }[] = [];
    for (const { id, finished, ...dates } of asked) {
      const task = byId.get(id);
      const why = !task
        ? "No task with that id."
        : (taskRefused(task, "edit") ??
          wrongWayRound(dates) ??
          (finished && task.status !== "done"
            ? "It is not done, so it has no day it was finished."
            : finished && finished > today
              ? "The day it was finished is still to come."
              : null));
      if (why || !task) {
        left.push({ id, why: why ?? "" });
        continue;
      }
      const patch = {
        ...setDates(task, dates),
        ...(finished ? { completedAt: finished } : {}),
      };
      const after = Object.keys(patch).length
        ? await updateSharedTask(caller.userId, id, patch)
        : task;
      if (!after) {
        left.push({ id, why: "It was deleted meanwhile." });
        continue;
      }
      saved.push({ id, before: datesNow(task), after: datesNow(after) });
      byId.set(id, after);
    }
    return {
      text: [
        `Set the dates of ${saved.length} of ${asked.length} tasks.`,
        ...saved.map(
          (s) =>
            `  ${s.id}  had ${JSON.stringify(s.before)}  has ${JSON.stringify(s.after)}`,
        ),
        ...left.map((l) => `  ${l.id}  not changed: ${l.why}`),
      ].join("\n"),
      data: { ok: saved.length > 0, saved, left },
      entityIds: saved.map((s) => s.id),
    };
  },
});

export const setTaskLinks = defineTool({
  name: "set_task_links",
  title: "Link tasks in order",
  description:
    "Say which tasks come before others in the same project, for up to 100 tasks in one call. They show as lines on the project's timeline. " +
    "For each task, after is the whole list of tasks it waits for: the ones you leave out are unlinked, and an empty list takes all of them off. " +
    "Dates don't move: set them with set_task_dates. Two tasks can't wait for each other, directly or through others. " +
    "The reply gives the list each task had before, so keep it to put it back. A task that can't be linked is left alone and named in the reply; the rest are saved.",
  opClass: "update",
  inputSchema: z.object({
    tasks: z
      .array(
        z.strictObject({
          id: z.string(),
          after: z
            .array(z.string())
            .max(AFTER_MAX)
            .describe("Ids of the tasks that have to be finished first."),
        }),
      )
      .min(1)
      .max(100),
  }),
  handler: async ({ tasks: asked }, caller) => {
    const rows = await listTasks(caller.userId);
    const byId = new Map(rows.map((t) => [t.id, t]));
    // As they will be, so the order of the list doesn't matter to a circle.
    const waits = new Map(rows.map((t) => [t.id, t.after ?? []]));
    const saved: { id: string; before: string[]; after: string[] }[] = [];
    const left: { id: string; why: string }[] = [];
    const good = asked.flatMap(({ id, after: given }) => {
      const task = byId.get(id);
      const after = [...new Set(given)];
      const stray = after.find(
        (o) => o === id || byId.get(o)?.projectId !== task?.projectId,
      );
      const why = !task
        ? "No task with that id."
        : !task.projectId
          ? "It is in no project, and links are between tasks of one."
          : (taskRefused(task, "edit") ??
            (stray === id
              ? "It can't come after itself."
              : stray
                ? `Task ${stray} is not in the same project.`
                : null));
      if (why) {
        left.push({ id, why });
        return [];
      }
      waits.set(id, after);
      return [{ id, after }];
    });
    for (const { id, after } of good) {
      const { projectId, after: had = [] } = byId.get(id)!;
      const near = rows.filter((t) => t.projectId === projectId);
      const before = had.filter((o) => near.some((t) => t.id === o));
      const others = near.map((t) => ({
        id: t.id,
        after: t.id === id ? [] : waits.get(t.id)!,
      }));
      const links = linksOf(others);
      const round = after.find((o) => closesCircle(links, o, id));
      if (round) {
        waits.set(id, before);
        left.push({ id, why: `Task ${round} already waits for it.` });
        continue;
      }
      if (!(await updateSharedTask(caller.userId, id, { after }))) {
        left.push({ id, why: "It was deleted meanwhile." });
        continue;
      }
      saved.push({ id, before, after });
    }
    return {
      text: [
        `Linked ${saved.length} of ${asked.length} tasks.`,
        ...saved.map(
          (s) =>
            `  ${s.id}  came after ${JSON.stringify(s.before)}  comes after ${JSON.stringify(s.after)}`,
        ),
        ...left.map((l) => `  ${l.id}  not changed: ${l.why}`),
      ].join("\n"),
      data: { ok: saved.length > 0, saved, left },
      entityIds: saved.map((s) => s.id),
    };
  },
});

export const setTaskTicket = defineTool({
  name: "set_task_ticket",
  title: "Link a task to a ticket",
  description:
    "Link a task to its ticket in an outside tracker by the ticket page's address, for example a Jira issue link ending in /browse/KEY-123. The ticket key is read from the link. A bare key such as KEY-123 also works once the user has saved their Jira address in PUMMA. Pass url as null to take the link off. Nothing is sent to the tracker.",
  opClass: "update",
  inputSchema: z.object({
    id: z.string().describe("Task id, as returned by list_tasks."),
    url: ticketUrlField.nullable(),
  }),
  handler: async (input, caller) => {
    // Only null takes the link off. A blank string is refused like any other non-link.
    let url: string | null = null;
    if (input.url !== null) {
      const ticket = await ticketUrlFromInput(caller.userId, input.url);
      if (!ticket.ok || !ticket.url) {
        return {
          text: ticket.ok ? NOT_A_LINK : ticket.error,
          data: { ok: false },
        };
      }
      url = ticket.url;
    }
    const before = await getTask(caller.userId, input.id);
    if (before?.shared?.owner) {
      return refuse(
        "That task is in somebody else's project, so only they can link a ticket to it.",
      );
    }
    const updated = await updateOwnTask(caller.userId, input.id, {
      ticketUrl: url,
      // Another ticket: whose it is is not known until it is read.
      ...(before && before.ticketUrl !== url ? { ticketMine: null } : {}),
    });
    if (!updated) {
      return { text: `No task with id ${input.id}.`, data: { ok: false } };
    }
    const ticket = ticketFromUrl(updated.ticketUrl);
    return {
      text: ticket
        ? `Linked task ${input.id} to ${ticket.key ?? ticket.url}.`
        : `Task ${input.id} has no ticket linked now.`,
      data: {
        ok: true,
        id: input.id,
        ticket: ticket ? { key: ticket.key, url: ticket.url } : null,
      },
      entityIds: [input.id],
    };
  },
});

export const completeTask = defineTool({
  name: "complete_task",
  title: "Complete a task",
  description:
    "Mark a task done. Safe to call twice: a task that is already closed keeps its completion date. Its subtasks stay as they are unless tickSubtasks is true.",
  opClass: "update",
  inputSchema: z.object({
    id: z.string(),
    tickSubtasks: z
      .boolean()
      .optional()
      .describe(
        "Also tick every subtask. Only when the user says all of them are done.",
      ),
  }),
  handler: async (input, caller) =>
    runTaskUpdate(caller, input.id, { status: "done" }, {
      tick: input.tickSubtasks,
    }),
});

export const moveTask = defineTool({
  name: "move_task",
  title: "Move a task in its column",
  description:
    "Put a project task right below another one in the same project and status, or on top with after: null, as dragging a card on the board does. " +
    "Never changes a status: to move a task to another column, change its status with update_task first. " +
    "A task with no project has no order to change. list_tasks gives each project task its current position.",
  opClass: "update",
  inputSchema: z.object({
    id: z.string(),
    after: z
      .string()
      .nullable()
      .describe("Id of the task to go right below, or null for the top of the column."),
  }),
  handler: async ({ id, after }, caller) => {
    const tasks = await listTasks(caller.userId);
    const task = tasks.find((t) => t.id === id);
    if (!task) return refuse(`No task with id ${id}.`);
    if (!task.projectId) {
      return refuse(`Task ${id} has no project, so it has no order to change.`);
    }
    if (after === id) return refuse(`Task ${id} can't go below itself.`);
    const refused = taskRefused(task, "edit");
    if (refused) return refuse(refused);

    const column = columnOf(tasks, task.projectId, task.status);
    const ids = placeAfter(column.map((t) => t.id), id, after);
    if (!ids) {
      return refuse(
        `Task ${after} is not in the same project and status as task ${id}. A move never changes a status: change it with update_task first if that is what you want.`,
      );
    }

    const position = ids.indexOf(id) + 1;
    const note = boardNote(caller.settings);
    const reply = (text: string, changed: string[], touched = [id]) => ({
      text: note ? `${text} ${note}` : text,
      data: { ok: true, id, position, changed },
      entityIds: touched,
    });

    if (ids.every((rowId, i) => rowId === column[i].id)) {
      return reply(`Task ${id} is already there. Nothing changed.`, []);
    }
    // No goal sync: order feeds no metric.
    const patches = orderPatches(column, ids);
    await updateTasks(caller.userId, patches);
    return reply(
      after
        ? `Moved task ${id} below ${after}, to position ${position} in its column.`
        : `Moved task ${id} to the top of its column.`,
      ["order"],
      [...new Set([id, ...patches.map((p) => p.id)])],
    );
  },
});

export const updateNote = defineTool({
  name: "update_note",
  title: "Update a note",
  description: "Change a note's title or body.",
  opClass: "update",
  inputSchema: z.object({
    id: z.string(),
    title: z.string().min(1).max(200).optional(),
    body: z.string().max(20000).optional(),
    lifeArea: lifeArea.optional(),
  }),
  handler: async (input, caller) => {
    const note = (await listNotes(caller.userId)).find(
      (n) => n.id === input.id,
    );
    if (note?.shared?.by) return refuse(NOT_THEIR_NOTE);
    return runUpdate(
      caller,
      "note",
      input.id,
      fields({
        title: input.title,
        description: input.body,
        lifeArea: input.lifeArea,
      }),
      "note",
    );
  },
});

export const updateProject = defineTool({
  name: "update_project",
  title: "Update a project",
  description:
    "Change a project's title, description, the days it starts and is due, or the goal above it.",
  opClass: "update",
  inputSchema: z.object({
    id: z.string(),
    title: z.string().min(1).max(200).optional(),
    description: z.string().max(5000).optional(),
    goalId: z.string().optional(),
    start: isoDate.nullable().optional().describe("The day it starts." + OFF),
    due: isoDate
      .nullable()
      .optional()
      .describe("The day the whole project is due." + OFF),
    lifeArea: lifeArea.optional(),
  }),
  handler: async (input, caller) => {
    const { id, ...rest } = input;
    const project = await getProject(caller.userId, id);
    if (project?.sharing?.owner) return refuse(NOT_THEIR_PROJECT);
    const start = input.start === undefined ? project?.start : input.start;
    const due = input.due === undefined ? project?.due : input.due;
    if (start && due && due < start) {
      return refuse(
        `It would be due ${due}, before it starts on ${start}. Nothing changed.`,
      );
    }
    return runUpdate(caller, "project", id, fields(rest), "project");
  },
});

export const updateGoal = defineTool({
  name: "update_goal",
  title: "Update a goal",
  description:
    "Change a goal's title or target date. Progress is derived from the work underneath, so it cannot be set here.",
  opClass: "update",
  inputSchema: z.object({
    id: z.string(),
    title: z.string().min(1).max(200).optional(),
    targetDate: isoDate.optional(),
    lifeArea: lifeArea.optional(),
  }),
  handler: async (input, caller) =>
    runUpdate(
      caller,
      "goal",
      input.id,
      fields({
        title: input.title,
        date: input.targetDate,
        lifeArea: input.lifeArea,
      }),
      "goal",
    ),
});

export const updateHabit = defineTool({
  name: "update_habit",
  title: "Update a habit",
  description: "Rename a habit, change how often it repeats, or archive it.",
  opClass: "update",
  inputSchema: z.object({
    id: z.string(),
    name: z.string().min(1).max(200).optional(),
    frequency: z.enum(["daily", "weekly", "monthly"]).optional(),
    archived: z.boolean().optional(),
    lifeArea: lifeArea.optional(),
  }),
  handler: async (input, caller) =>
    runUpdate(
      caller,
      "habit",
      input.id,
      fields({
        title: input.name,
        frequency: input.frequency,
        archived: input.archived,
        lifeArea: input.lifeArea,
      }),
      "habit",
    ),
});

export const updateMeeting = defineTool({
  name: "update_meeting",
  title: "Update a meeting",
  description:
    "Change a meeting on the user's own agenda. Events mirrored from a subscribed calendar are read-only and cannot be changed here; unsubscribe or edit them where they live.",
  opClass: "update",
  inputSchema: z.object({
    id: z.string(),
    title: z.string().min(1).max(200).optional(),
    date: isoDate.optional(),
    time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM, 24 hour")
      .optional(),
    durationMins: z.number().int().min(5).max(600).optional(),
    notes: z.string().max(1000).optional(),
    lifeArea: lifeArea.optional(),
  }),
  handler: async (input, caller) => {
    const { id, notes, ...rest } = input;
    // No explicit check for a mirrored event is needed, and adding one would
    // be a second rule to keep in step. The mutation layer looks the meeting
    // up in the user's own agenda; a synced event lives in a different
    // collection entirely, so it is simply not found and reports as such.
    return runUpdate(
      caller,
      "meeting",
      id,
      fields({ ...rest, description: notes }),
      "meeting",
    );
  },
});

export const logHabit = defineTool({
  name: "log_habit",
  title: "Log a habit",
  description:
    "Mark a habit as done on a date (today by default). Idempotent: logging the same day twice leaves it done once.",
  opClass: "update",
  inputSchema: z.object({
    id: z.string().describe("Habit id, from list_habits."),
    date: isoDate.optional().describe("Defaults to today in the user's timezone."),
  }),
  handler: async (input, caller) => {
    const date = input.date ?? isoDateInTz(new Date(), caller.timeZone);
    const habits = await listHabits(caller.userId);
    const habit = habits.find((h) => h.id === input.id);
    if (!habit) {
      return { text: `No habit with id ${input.id}.`, data: { ok: false } };
    }
    // markHabitEntry rather than toggle: a tool that flips state is a trap for
    // a caller that retries. Asked to log a habit twice, the honest outcome is
    // a habit that is logged, not one that has been un-logged.
    await markHabitEntry(caller.userId, input.id, date);
    return {
      text: `Logged "${habit.name}" for ${date}.`,
      data: { ok: true, id: input.id, date },
      entityIds: [input.id],
    };
  },
});

export const setGoalProgress = defineTool({
  name: "set_goal_progress",
  title: "Set goal progress",
  description:
    "Set a goal's progress percentage directly, for goals not tracked through projects and tasks.",
  opClass: "update",
  inputSchema: z.object({
    id: z.string(),
    progress: z.number().int().min(0).max(100).describe("0 to 100."),
  }),
  handler: async (input, caller) => {
    const goals = await listGoals(caller.userId);
    const goal = goals.find((g) => g.id === input.id);
    if (!goal) {
      return { text: `No goal with id ${input.id}.`, data: { ok: false } };
    }
    // An absolute value, not a delta like the UI's own control. A tool call
    // that retries must not add its increment twice, and a model asked for
    // "60 percent" should not have to know what it was before.
    await updateGoalRow(caller.userId, input.id, { progress: input.progress });
    return {
      text: `"${goal.title}" is now at ${input.progress}%.`,
      data: { ok: true, id: input.id, progress: input.progress },
      entityIds: [input.id],
    };
  },
});
