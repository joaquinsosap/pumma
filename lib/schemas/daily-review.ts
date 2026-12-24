// The review of one day in The Daily: what was planned, what a connected
// helper thinks got done, what the person picked and what came of it. One row
// per person and day.
//
// Everything with words in it sits one level down, in `rows` and `coverage`,
// where the field encryption reaches (lib/crypto/specs.ts). A task's own words
// are never copied in: the row names the task and the screen reads it.
import { z } from "zod";

const status = z.enum(["todo", "doing", "done"]);

/** One task on a day's plan. */
export const plannedTaskSchema = z.object({
  taskId: z.string(),
  /** Its date when it came on the plan, with its time if it had one. Kept when the task moves. */
  due: z.string(),
  status,
  /** There when the day began, or put on it during the day. */
  from: z.enum(["start", "later"]),
  /** What became of it: finished, given another date, deleted, or still there. */
  now: z.enum(["open", "done", "moved", "gone"]).default("open"),
  /** Where it was moved to. Null when its date was taken off. */
  movedTo: z.string().nullable().default(null),
});

export const dayPlanSchema = z.object({
  /** Nothing had changed yet that day, so this is the plan the day began with. */
  whole: z.boolean(),
  tasks: z.array(plannedTaskSchema),
});

/** What somebody can answer. Only some of them change a task: see `writes` in lib/daily-review/answer.ts. */
export const REVIEW_PICKS = [
  "done",
  "still_open",
  "wrong",
  "add_done",
  "add_open",
  "skip",
  "move",
  "leave",
] as const;

export const reviewRowSchema = z.object({
  /** The same for good: "w:" and the helper's key, "t:" and the task, "m:" and an id for one added by hand. */
  id: z.string(),
  /** Work on one of their tasks, work with no task yet, or a task that was due. */
  kind: z.enum(["match", "new", "due"]),

  // What is suggested, with the person's own edits laid over it.
  taskId: z.string().nullable().default(null),
  title: z.string().default(""),
  why: z.string().default(""),
  projectId: z.string().nullable().default(null),
  tagIds: z.array(z.string()).default([]),
  /** How it looks to the helper. Shown as a hint, never taken as an answer. */
  likely: z.enum(["done", "open"]).nullable().default(null),
  /** Checklist items that look finished. The same kind of hint. */
  likelyTicks: z.array(z.string()).default([]),
  /** Fingerprint of the suggestion as it last came in. Sealed like the words: a short title can be guessed from it. */
  mark: z.string().default(""),
  /** Two sentences: what was done and how it stood at the end. */
  said: z.string().default(""),
  /** Tasks this work made, finished or changed by itself, the most telling first. */
  cards: z.array(z.string()).default([]),
  /** False when it needs no answer: it is on the tasks above, or was left out before. */
  asks: z.boolean().default(true),
  /** A task that may be this very work. Asked about, never taken as so. */
  maybeTaskId: z.string().nullable().default(null),
  /** An errand of a minute. They wait together at the end of the page. */
  small: z.boolean().default(false),
  /** On a line added by hand: the small ones it saves as one task. */
  gathers: z.array(z.string()).default([]),
  edited: z.boolean().default(false),
  /** It came in different after an edit or an answer, so it has to be answered again. */
  changed: z.boolean().default(false),

  // The answer. A draft until it is applied.
  pick: z.enum(REVIEW_PICKS).nullable().default(null),
  /** Where an open task goes: "today" is the day it is applied, else a date. Null leaves its date alone. */
  to: z.string().nullable().default(null),
  /** Checklist items the person ticked here. */
  ticks: z.array(z.string()).default([]),
  /** New with every answer and edit. Applying holds only for what was on the screen, and this names it. */
  stamp: z.string().default(""),
  /** The task as it stood when it was answered. */
  seen: z
    .object({
      status,
      due: z.string().nullable(),
      updatedAt: z.string().nullable(),
    })
    .nullable()
    .default(null),

  // What came of it.
  state: z.enum(["open", "saving", "saved", "failed"]).default("open"),
  /** This row's one write. Made before the first try and kept on every retry; a new task gets it as its id. */
  opId: z.string().nullable().default(null),
  triedAt: z.string().nullable().default(null),
  problem: z.string().default(""),
  result: z
    .enum(["added", "done", "already", "moved", "ticked", "kept"])
    .nullable()
    .default(null),
  dueBefore: z.string().nullable().default(null),
  dueAfter: z.string().nullable().default(null),
  savedAt: z.string().nullable().default(null),
});

export const reviewDraftSchema = z.object({
  /** Which version of the helper made it. */
  revision: z.string(),
  /** The clock its day was cut by. */
  timezone: z.string(),
  generatedAt: z.string(),
  receivedAt: z.string(),
});

export const dailyReviewSchema = z.object({
  /** Made from the account and the date, so a day can't have two. */
  _id: z.string(),
  userId: z.string(),
  /** YYYY-MM-DD, in the timezone the account had that day. */
  date: z.string(),
  timezone: z.string(),
  /** One more with every write. A write holds only over the version it read. */
  rev: z.number().int().default(0),
  /** The person had PUMMA open that day. Not when, so the day has no stamp of its last change either. False while only the clock wrote it. */
  opened: z.boolean().default(false),
  plan: dayPlanSchema.nullable().default(null),
  /** The helper's last delivery. Null until one came. */
  draft: reviewDraftSchema.nullable().default(null),
  /** How much of the day each source the helper read covers. */
  coverage: z
    .array(
      z.object({
        source: z.string(),
        state: z.enum(["full", "partial", "none"]),
      }),
    )
    .default([]),
  /** Activity the helper could not put a name to, counted by project. */
  loose: z
    .array(
      z.object({
        projectId: z.string().nullable(),
        count: z.number().int().min(1),
      }),
    )
    .default([]),
  rows: z.array(reviewRowSchema).default([]),
});

export type PlannedTask = z.infer<typeof plannedTaskSchema>;
export type DayPlan = z.infer<typeof dayPlanSchema>;
export type ReviewPick = (typeof REVIEW_PICKS)[number];
export type ReviewRow = z.infer<typeof reviewRowSchema>;
export type ReviewDraft = z.infer<typeof reviewDraftSchema>;
export type DailyReviewDoc = z.infer<typeof dailyReviewSchema>;
export type DailyReview = Omit<DailyReviewDoc, "_id"> & { id: string };
