/**
 * The door for a helper that prepares yesterday's review.
 *
 * It hands in a draft and looks up what became of it. Nothing sent here reaches
 * a task: the user answers and applies it in The Daily, and no tool can do
 * either for them.
 */
import "server-only";
import * as z from "zod/v4";
import { coveredBy } from "@/lib/daily-review/answer";
import { isReviewable, shiftDay } from "@/lib/daily-review/day";
import {
  AROUND,
  MAX_SUGGESTIONS,
  keyOf,
  land,
  rowIdOf,
  saysTooMuch,
  type Landed,
} from "@/lib/daily-review/intake";
import { settled } from "@/lib/daily-review/settle";
import { reviewIsOn } from "@/lib/daily-review/switch";
import {
  changeReview,
  getReview,
  listReviewDays,
} from "@/lib/db/daily-reviews";
import { oid } from "@/lib/date";
import { defineTool, type ToolOutcome } from "@/lib/mcp/registry";
import type { Project, Tag, Task } from "@/lib/schemas";
import type { DailyReview, ReviewRow } from "@/lib/schemas/daily-review";
import {
  getTasksByIds,
  listProjects,
  listTags,
  listTasks,
} from "@/lib/sharing/access";
import { addRefusal, taskRefusal } from "@/lib/sharing/rules";
import { isoDateInTz, isValidTimezone } from "@/lib/timezone";

const id = z.string().regex(/^[0-9a-f]{24}$/, "Not a PUMMA id");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
/** One line. A list or a log has line breaks, a summary has none. */
const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^\P{Cc}*$/u, "One line, no line breaks");

const item = z.strictObject({
  key: z
    .string()
    .regex(/^[0-9a-f-]{8,64}$/)
    .describe(
      "Your own id for this piece of work, hex digits and dashes. The same on every retry, never used for other work on that day.",
    ),
  title: line(200)
    .min(1)
    .describe("What was made, as a task title: a verb and the thing."),
  why: line(200)
    .default("")
    .describe("Why it looks that way, in a few plain words."),
  taskId: id.nullish().describe("The task it belongs to. Leave out when none."),
  projectId: id.nullish().describe("For work with no task yet."),
  tagIds: z.array(id).max(20).default([]).describe("Tags that already exist."),
  likely: z
    .enum(["done", "open"])
    .nullish()
    .describe("How it looks to you. Shown as a hint, never taken as an answer."),
  likelyTicks: z
    .array(z.string().min(1).max(64))
    .max(50)
    .default([])
    .describe("Checklist items of that task that look finished."),
  said: line(320)
    .default("")
    .describe(
      "Two short sentences the user can tell it by: what was done, and how it stood at the end.",
    ),
  cards: z
    .array(id)
    .max(100)
    .default([])
    .describe(
      "Tasks this work created, finished or changed itself, the most telling first.",
    ),
  asks: z
    .boolean()
    .default(true)
    .describe(
      "False when there is nothing to answer: the work is on the tasks in cards, or the user left it out before. It is shown all the same.",
    ),
  maybeTaskId: id
    .nullish()
    .describe(
      "A task that may be this very work, finished ones too. The user is asked whether it is.",
    ),
  small: z
    .boolean()
    .default(false)
    .describe(
      "An errand with no project of its own, such as sending a message. These wait together at the end of the page.",
    ),
});
type Item = z.infer<typeof item>;

/** Why one item was not taken. The rest of the draft still is. */
type Refused =
  | "unknown_task"
  | "unknown_project"
  | "unknown_tag"
  | "unknown_checklist_item"
  | "view_only"
  | "not_a_summary"
  | "same_task"
  | "day_full";

type Lists = {
  tasks: Map<string, Task>;
  projects: Map<string, Project>;
  tags: Map<string, Tag>;
};

function problemWith(it: Item, lists: Lists): Refused | null {
  if (saysTooMuch(it.title) || saysTooMuch(it.why)) return "not_a_summary";
  const task = it.taskId ? lists.tasks.get(it.taskId) : null;
  if (it.taskId && !task) return "unknown_task";
  const project = it.projectId ? lists.projects.get(it.projectId) : null;
  if (it.projectId && !project) return "unknown_project";
  if (it.tagIds.some((t) => !lists.tags.has(t))) return "unknown_tag";
  // Nothing is written for a line that asks nothing.
  const writes = task || it.asks;
  if (writes && (task ? taskRefusal(task, "edit") : addRefusal(project ?? null)))
    return "view_only";
  const items = task?.subtasks ?? [];
  return it.likelyTicks.some((t) => !items.some((s) => s.id === t))
    ? "unknown_checklist_item"
    : null;
}

const byId = <T extends { id: string }>(rows: T[]) =>
  new Map(rows.map((r) => [r.id, r]));
const no = (text: string): ToolOutcome => ({ text, data: { ok: false } });
const OFF = "Reviews are switched off on this PUMMA. Do not retry.";
/** How far ahead a helper's clock may run. */
const SKEW_MS = 5 * 60_000;

export const submitDailyReview = defineTool({
  name: "submit_daily_review",
  title: "Hand in a review of a finished day",
  description:
    "Hand in a draft of what the user got done on one finished day, for them to check in The Daily. " +
    "It changes no task: the user confirms, corrects or skips each line in PUMMA, and nothing here can answer for them. " +
    "One item per result, not per message or session. Say only what was made: no quotes, file paths, links, names of other people or keys. " +
    "Read the tasks first with list_tasks (cursor and detail) and name the task an item belongs to. When unsure of the project, leave it out. " +
    "Sending the same draft again is safe, and a later one never undoes what the user answered or edited.",
  opClass: "create",
  inputSchema: z.strictObject({
    date: date.describe("The finished day, as the user's calendar has it."),
    timezone: z
      .string()
      .max(64)
      .describe("The timezone that day was cut by, such as America/Montevideo."),
    revision: z
      .string()
      .regex(/^[A-Za-z0-9._-]{1,40}$/)
      .describe("Which version of you made it."),
    generatedAt: z.iso
      .datetime({ offset: true })
      .describe("When it was made. An older draft never replaces a newer one."),
    coverage: z
      .array(
        z.strictObject({
          source: line(40).min(1),
          state: z.enum(["full", "partial", "none"]),
        }),
      )
      .max(10)
      .default([])
      .describe("Each source you read, and how much of the day it covers."),
    items: z
      .array(item)
      .max(MAX_SUGGESTIONS)
      .refine((all) => new Set(all.map((i) => i.key)).size === all.length, {
        message: "Two items have the same key",
      }),
    loose: z
      .array(
        z.strictObject({
          projectId: id.nullish(),
          count: z.number().int().min(1).max(10_000),
        }),
      )
      .max(50)
      .default([])
      .describe(
        "Activity you could not name, counted by project, so the user knows it is there.",
      ),
  }),
  handler: async (input, caller) => {
    const { userId, timeZone } = caller;
    if (!reviewIsOn()) return no(OFF);
    const today = isoDateInTz(new Date(), timeZone);
    if (!isReviewable(input.date, today)) {
      return no(
        `${input.date} can't be reviewed: it has to be a finished day of the last 60, and today is ${today} for this user.`,
      );
    }
    if (!isValidTimezone(input.timezone)) {
      return no(`There is no timezone called that.`);
    }
    const made = Date.parse(input.generatedAt);
    if (made > Date.now() + SKEW_MS) {
      return no("generatedAt is in the future. Check your clock.");
    }

    const [tasks, projects, tags] = await Promise.all([
      listTasks(userId),
      listProjects(userId),
      listTags(userId),
    ]);
    const lists = {
      tasks: byId(tasks),
      projects: byId(projects),
      tags: byId(tags),
    };
    const problems = new Map(
      input.items.map((it) => [it.key, problemWith(it, lists)]),
    );
    const loose = new Map<string | null, number>();
    for (const { projectId, count } of input.loose) {
      const project =
        projectId && lists.projects.has(projectId) ? projectId : null;
      loose.set(project, (loose.get(project) ?? 0) + count);
    }

    const landed = new Map<string, Landed | Refused>();
    const end = { late: false };
    const review = await changeReview(userId, input.date, timeZone, (day) => {
      landed.clear();
      const last = day.draft;
      end.late = last !== null && Date.parse(last.generatedAt) > made;
      if (end.late) return null;

      let { rows } = day;
      let own = rows.filter((r) => keyOf(r) !== null).length;
      for (const { key, ...it } of input.items) {
        const problem = problems.get(key);
        const here = rows.some((r) => r.id === rowIdOf(key));
        if (problem || (!here && own >= MAX_SUGGESTIONS)) {
          landed.set(key, problem ?? "day_full");
          continue;
        }
        const next = land(
          rows,
          {
            ...it,
            key,
            taskId: it.taskId ?? null,
            projectId: it.projectId ?? null,
            likely: it.likely ?? null,
            // These only point. One that says too much or names a task gone since is left off, and its line stays.
            said: saysTooMuch(it.said) ? "" : it.said,
            cards: it.cards.filter((c) => lists.tasks.has(c)),
            maybeTaskId:
              it.maybeTaskId && lists.tasks.has(it.maybeTaskId)
                ? it.maybeTaskId
                : null,
          },
          oid(),
        );
        if (next.landed === "added") own += 1;
        landed.set(
          key,
          !here && next.landed === "kept" ? "same_task" : next.landed,
        );
        rows = next.rows;
      }
      const draft = {
        revision: input.revision,
        timezone: input.timezone,
        generatedAt: new Date(made).toISOString(),
        receivedAt: new Date().toISOString(),
      };
      const again =
        last?.generatedAt === draft.generatedAt &&
        last.revision === draft.revision;
      // The very same draft again: the first receipt stands and nothing is written.
      if (again && rows === day.rows) return null;
      return {
        ...day,
        rows,
        draft: again ? { ...draft, receivedAt: last.receivedAt } : draft,
        coverage: input.coverage,
        loose: [...loose].map(([projectId, count]) => ({ projectId, count })),
      };
    });

    if (end.late) {
      return {
        text: `A newer draft for ${input.date} is already here, so this one was left out.`,
        data: { ok: true, date: input.date, superseded: true, items: [] },
      };
    }
    const count = (...kinds: (Landed | Refused)[]) =>
      [...landed.values()].filter((l) => kinds.includes(l)).length;
    const taken = count("added", "updated", "unchanged", "kept");
    const parts = [
      `${count("added")} new`,
      `${count("updated")} changed`,
      `${count("unchanged")} already there`,
      `${count("kept")} left as the user had them`,
    ];
    if (taken < landed.size) {
      const refused = [...landed].filter(([key]) => !isLanded(landed.get(key)!));
      parts.push(
        `${refused.length} not taken (${refused.map(([key, why]) => `${key}: ${why}`).join(", ")})`,
      );
    }
    return {
      text:
        `The draft for ${input.date} is in The Daily: ${parts.join(", ")}. ` +
        "No task was changed. The user answers it there.",
      data: {
        ok: true,
        date: input.date,
        superseded: false,
        receivedAt: review?.draft?.receivedAt ?? null,
        items: [...landed].map(([key, how]) =>
          isLanded(how) ? { key, landed: how } : { key, refused: how },
        ),
      },
      entityIds: input.items.flatMap((it) =>
        it.taskId && isLanded(landed.get(it.key)!) ? [it.taskId] : [],
      ),
    };
  },
});

const LANDED = ["added", "updated", "unchanged", "kept"] as const;
const isLanded = (how: Landed | Refused): how is Landed =>
  (LANDED as readonly string[]).includes(how);

/** What became of each item of a day, with a save that never answered settled by looking at the tasks. */
async function outcomes(userId: string, review: DailyReview) {
  const ids = review.rows
    .filter((r) => r.state !== "saved")
    .flatMap((r) => [r.taskId, r.opId].filter((x) => x !== null));
  const tasks = byId(ids.length ? await getTasksByIds(userId, ids) : []);
  const now = new Date().toISOString();
  const rows = review.rows.map((r) => settled(r, tasks, now));

  /** Decided without an answer to the item itself: its task was finished, or answered about on another line. */
  const closed = (row: ReviewRow) => {
    if (row.state === "saved" || row.state === "saving") return null;
    const task = row.taskId ? tasks.get(row.taskId) : undefined;
    const over = { state: "saved", pick: null } as const;
    if (task?.status === "done") {
      return { ...over, result: "already" as const, savedAt: null };
    }
    const together = rows.find(
      (r) => r.state === "saved" && r.gathers.includes(row.id),
    );
    if (together) {
      // Saved with the other small ones. That task is about none of them alone.
      const { savedAt } = together;
      return { ...over, result: "kept" as const, taskId: null, savedAt };
    }
    const by = coveredBy(row, rows);
    return by?.state === "saved"
      ? { ...over, result: "kept" as const, savedAt: by.savedAt }
      : null;
  };
  return rows.flatMap((row) => {
    const key = keyOf(row);
    if (key === null) return [];
    return {
      key,
      state: row.state,
      pick: row.pick,
      result: row.result,
      taskId: row.taskId,
      title: row.title,
      projectId: row.projectId,
      tagIds: row.tagIds,
      edited: row.edited,
      savedAt: row.savedAt,
      ...closed(row),
    };
  });
}

const MAX_DAYS = 31;

export const getDailyReview = defineTool({
  name: "get_daily_review",
  title: "What became of a handed-in review",
  description:
    "Look up the drafts handed in with submit_daily_review: whether each day's arrived, and what the user made of every item. " +
    "A day with received null has no draft yet. " +
    "Only an item whose state is saved is decided. Its pick is the user's answer and its taskId the task it ended up on, which may not be the one you named. " +
    "A pick of null means there was nothing left to ask: the task was finished meanwhile, or the user answered about it on another line.",
  opClass: "read",
  inputSchema: z.strictObject({
    date: date.optional().describe("The last day to look up. Yesterday if left out."),
    days: z
      .number()
      .int()
      .min(1)
      .max(MAX_DAYS)
      .default(1)
      .describe(`How many days, counting back from it. Max ${MAX_DAYS}.`),
  }),
  handler: async (input, caller) => {
    if (!reviewIsOn()) return { text: OFF, data: { on: false, days: [] } };
    const today = isoDateInTz(new Date(), caller.timeZone);
    const last = input.date ?? shiftDay(today, -1);
    if (!isReviewable(last, today)) {
      return {
        text: `${last} can't be reviewed: it has to be a finished day of the last 60.`,
        data: { on: true, days: [] },
      };
    }
    const dates = Array.from({ length: input.days }, (_, i) =>
      shiftDay(last, i + 1 - input.days),
    );
    const here = await listReviewDays(caller.userId, dates[0], last);
    const days = await Promise.all(
      dates.map(async (day) => {
        const drafted = here.some((d) => d.date === day && d.draft);
        const review = drafted ? await getReview(caller.userId, day) : null;
        return {
          date: day,
          received: review?.draft ?? null,
          items: review ? await outcomes(caller.userId, review) : [],
        };
      }),
    );
    return {
      text: days
        .map((d) => {
          if (!d.received) return `${d.date}: no draft`;
          const saved = d.items.filter((i) => i.state === "saved").length;
          return `${d.date}: received ${d.received.receivedAt}, ${saved} of ${d.items.length} decided`;
        })
        .join("\n"),
      // What a helper may say around an item here. An older PUMMA refuses a draft with any of it.
      data: { on: true, accepts: AROUND, days },
    };
  },
});
