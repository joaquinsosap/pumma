import { z } from "zod";
import { LIFE_SPAN_DEFAULT } from "@/lib/life-constants";
import { AFTER_MAX, DAYS_MAX } from "@/lib/project-timeline";
import { LOOK_IDS } from "@/lib/themes";

/** An account its owner gave somebody, with no subscription behind it. An ended one keeps everything, so it can be given back. */
export const givenSchema = z.object({
  at: z.string(),
  /** The account of whoever gave it. */
  by: z.string(),
  /** When its person first got in. Null until then: nobody can sign in to it. */
  openedAt: z.string().nullable().default(null),
  endedAt: z.string().nullable().default(null),
});

export const userSchema = z.object({
  _id: z.string(),
  name: z.string(),
  email: z.string().optional(),
  createdAt: z.string(),
  // Demo accounts are ephemeral: provisioned by a hosted deployment, seeded
  // with sample data, and cleaned up after demoExpiresAt.
  isDemo: z.boolean().optional(),
  demoExpiresAt: z.string().optional(),
  given: givenSchema.optional(),
});

/** The way into an account somebody was given. One per address, and a new one takes the place of the one before. Only the link's fingerprint is kept. */
export const accountLinkSchema = z.object({
  /** Made from the address, so it can't be claimed twice. */
  _id: z.string(),
  /** The account it opens. */
  userId: z.string(),
  tokenHash: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
});

/** A phone that may share into an account. Only its code's fingerprint is kept. */
export const shareKeySchema = z.object({
  _id: z.string(),
  userId: z.string(),
  tokenHash: z.string(),
  /** "iPhone", as its owner tells it apart from their others. */
  name: z.string(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
});

// One row per user, written by the hosted billing service; the app only READS
// it to answer "does this account have access?". Which payment provider fills
// it is a hosted-deployment concern — the app is provider-agnostic.
export const subscriptionSchema = z.object({
  _id: z.string(),
  userId: z.string(),
  provider: z.string(),
  subscriptionId: z.string(),
  status: z.enum(["active", "trialing", "past_due", "paused", "canceled"]),
  priceId: z.string().nullable().default(null),
  renewsAt: z.string().nullable().default(null),
  canceledAt: z.string().nullable().default(null),
  // Provider license key tied to this subscription, when the hosted
  // billing service knows one.
  licenseKey: z.string().nullable().default(null),
  // Last time the hosted billing service cross-checked this row against
  // the provider — drives its revalidation staleness window.
  verifiedAt: z.string().nullable().default(null),
  updatedAt: z.string(),
});

export const settingsSchema = z.object({
  _id: z.string(),
  userId: z.string(),
  // Light or dark: what the look's own mode is. Kept beside `look` because it
  // is what a row from before looks carries, and what picks a look for it.
  theme: z.enum(["light", "dark"]),
  /**
   * The look picked from the bulb. Null until one is: `lookFor` then goes by
   * `theme`. A look taken off the list reads as null too, where a plain enum
   * would refuse the whole row and take every page of that account with it.
   */
  look: z.enum(LOOK_IDS).nullable().default(null).catch(null),
  defaultCaptureType: z.enum(["task", "habit", "goal", "note"]),
  defaultDueToday: z.boolean(),
  /** No task without a project: the bar asks which one before it saves. See `lib/project-needed.ts`. */
  taskNeedsProject: z.boolean().default(false),
  weekStart: z.enum(["mon", "sun"]),
  birthDate: z.string().nullable().default(null),
  lifeSpanYears: z.number().default(LIFE_SPAN_DEFAULT),
  lifeCalendarFullView: z.boolean().default(false),
  /**
   * Show a meeting's ID and passcode under it.
   *
   * Off by default: the join button already carries both, so for most people
   * they are two chips of noise under every call. They earn their place only
   * when you dial in by phone, or read the code to somebody else.
   */
  showMeetingCodes: z.boolean().default(false),
  /**
   * Has the one-time "you can mirror your real calendar in here" offer been
   * shown?
   *
   * Server-side rather than localStorage because "only the first time" means
   * the first time for the PERSON, not the first time per browser. Somebody
   * who dismissed it on a laptop should not meet it again on their phone.
   */
  calendarLinkOffered: z.boolean().default(false),
  /** Has the one-time "add PUMMA to your home screen" nudge been shown? */
  installOffered: z.boolean().default(false),
  /** The one-time reminder ask was answered, either way. */
  notifyOffered: z.boolean().default(false),
  habitVisibleDays: z.number().min(1).default(30),
  habitVisibleWeeks: z.number().min(1).default(8),
  habitVisibleMonths: z.number().min(1).default(3),
  timezone: z.string().default("UTC"),
  // The user's own Anthropic API key, AES-256-GCM encrypted at rest. Never
  // included in the client-facing DTO (see settingsToDto); `aiApiKeyLast4` is
  // the only piece the UI is allowed to see.
  aiApiKeyEnc: z.string().nullable().default(null),
  aiApiKeyLast4: z.string().nullable().default(null),
  // The user's own Jira: where it lives and their personal token, both
  // encrypted at rest the way the AI key is, and both kept out of the DTO.
  // The address is sealed too because it names an employer's system.
  // `jiraTokenLast4` is the only piece the UI is allowed to see.
  jiraBaseUrlEnc: z.string().nullable().default(null),
  jiraTokenEnc: z.string().nullable().default(null),
  jiraTokenLast4: z.string().nullable().default(null),
  // Which Jira status is which column and what each column sends back
  // (lib/jira/status-map.ts), sealed the same way: the names are that company's wording.
  jiraStatusMapEnc: z.string().nullable().default(null),
  // Words that hide a subscribed meeting whose title has one (lib/meeting-words.ts),
  // sealed the same way: a word picked to hide a meeting names it. The DTO
  // carries them opened, as `hiddenMeetingWords`.
  hiddenMeetingWordsEnc: z.string().nullable().default(null),
  // Which provider that key belongs to, and which model to ask for. Both
  // default, so a row written before providers existed reads as Anthropic on
  // its default model — exactly what it did before.
  aiProvider: z.string().default("anthropic"),
  aiModel: z.string().nullable().default(null),
  // Auto life-area switch: during work hours (on workDays) the Personal/Work
  // toggle follows the clock; a manual pick holds for lifeAutoOverrideMins.
  lifeAutoSwitch: z.boolean().default(false),
  workStart: z.string().default("09:00"),
  workEnd: z.string().default("18:00"),
  // JS getDay() numbers: 0=Sun … 6=Sat.
  workDays: z.array(z.number().int().min(0).max(6)).default([1, 2, 3, 4, 5]),
  lifeAutoOverrideMins: z.number().int().default(60),
  // Tag housekeeping. Off by default — deleting things silently should always
  // be opt-in. A tag counts as unused when nothing references it.
  /** Number keys jump between spaces. See `lib/space-shortcuts.ts`. */
  spaceShortcuts: z.boolean().default(true),
  tagAutoClean: z.boolean().default(false),
  tagAutoCleanDays: z.number().int().min(1).max(365).default(30),
  /** Throttle marker for the auto-sweep (runs at most once a day). */
  tagsCleanedAt: z.string().nullable().default(null),
  // When the 60-second tour was last finished. Null means it has never run,
  // which is the whole trigger — a nullable timestamp rather than a boolean so
  // "when did they see it" survives a later re-cut of the tour.
  // How "#7/8" is read. Day-first everywhere except the US, and guessing from
  // the browser locale would change what a saved capture meant when you
  // travel — so it's a setting with an honest default.
  dateOrder: z.enum(["dmy", "mdy"]).default("dmy"),
  tutorialSeenAt: z.string().nullable().default(null),
  /**
   * The examples this account was given on day one, and what each looked like
   * when it was planted — see `lib/starter.ts`. Kept here rather than as a
   * flag on every seeded document so that clearing them is one write and
   * touches no content schema. Null once cleared, which is also what hides
   * the button.
   */
  starterManifest: z
    .array(
      z.object({
        kind: z.enum(["task", "note", "habit", "goal", "project", "agenda"]),
        id: z.string(),
        hash: z.string(),
      }),
    )
    .nullable()
    .default(null),
  /**
   * How each list is ordered, one field per view. Defaults are exactly what
   * each view did before the setting existed, so an untouched account changes
   * nothing. Values come from lib/collection-sort.ts, which is also where a
   * view learns which options it may offer.
   */
  /**
   * Where each surface starts when the URL does not say otherwise. URL params
   * always win (Home's "Today's tasks" navigates with ?tab=today), so these
   * only fill silence. Defaults are exactly what each surface hardcoded
   * before the setting existed: an untouched account changes nothing.
   */
  defaultTasksTab: z.enum(["today", "upcoming", "all"]).default("all"),
  defaultTasksGroup: z.enum(["none", "tag", "project"]).default("none"),
  defaultTasksStatus: z
    .array(z.enum(["todo", "doing", "done"]))
    .default([]),
  defaultTasksPriority: z
    .array(z.enum(["low", "med", "high"]))
    .default([]),
  defaultHabitFrequency: z
    .enum(["daily", "weekly", "monthly"])
    .default("daily"),
  /**
   * The nudge: per setting key, the last few values chosen at creation time,
   * and when the one-time "make it the default?" offer was answered. History
   * for a key stops being recorded once the key is answered, so this is
   * self-limiting by construction — see lib/nudge.ts for the rules.
   */
  nudgeHistory: z.record(z.string(), z.array(z.string())).default({}),
  nudgeAnswered: z.record(z.string(), z.string()).default({}),
  taskSort: z
    .enum(["priority", "due", "start", "created", "alpha"])
    .default("priority"),
  projectTaskSort: z
    .enum(["priority", "custom", "created", "alpha"])
    .default("priority"),
  projectSort: z
    .enum(["custom", "edited", "alpha", "progress", "created"])
    .default("created"),
  noteSort: z.enum(["edited", "created", "alpha"]).default("edited"),
  tagSort: z.enum(["custom", "alpha", "usage", "created"]).default("custom"),
  /** Reminders: what fires, and how long before. See lib/notifications. */
  notifications: z
    .object({
      meetingsEnabled: z.boolean().default(true),
      meetingLeadMins: z.array(z.number().int().min(0).max(1440)).default([10]),
      tasksEnabled: z.boolean().default(true),
      taskLeadMins: z.number().int().min(0).max(1440).default(0),
      digestEnabled: z.boolean().default(false),
      digestTime: z
        .string()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
        .default("09:00"),
    })
    .default({}),
  /** Which sortable lists are currently running backwards. */
  sortReversed: z
    .array(z.enum(["task", "projectTask", "project", "note", "tag"]))
    .default([]),
  /**
   * What a connected MCP client is allowed to do, enforced by the server on
   * every request rather than asked of the model.
   *
   * These are deliberately separate from OAuth scopes. A scope records what
   * you granted one client when you connected it; these record what you allow
   * anyone right now. Both have to pass, and turning one off here takes
   * effect on the next request instead of the next token.
   */
  mcp: z
    .object({
      /** Master switch. Off means the endpoint refuses everything. */
      enabled: z.boolean().default(false),
      allowCreate: z.boolean().default(true),
      allowUpdate: z.boolean().default(true),
      /** Off by default: the one action with no undo. */
      allowDelete: z.boolean().default(false),
      /**
       * Whether synced calendar events are served over MCP.
       *
       * On, because an agenda answer that silently omits half your meetings
       * is worse than useless. Their third-party text is always labelled as
       * untrusted regardless of this setting; this only decides whether it
       * is sent at all.
       */
      serveExternal: z.boolean().default(true),
    })
    .default({}),
});

export const tagSchema = z.object({
  _id: z.string(),
  // Backfilled by scripts/migrate-wave2.ts; default keeps pre-migration docs parseable.
  userId: z.string().default("seed-user-alex"),
  name: z.string(),
  color: z.string(),
  isDefault: z.boolean(),
  /**
   * The project this tag belongs to, if any. A tag belongs to at most one
   * project — that single field IS the "projects can't share tags" rule, so
   * there's nothing to keep in sync and no second object to drift.
   *
   * Tagging a task with one of these files the task under that project.
   */
  projectId: z.string().nullable().default(null),
  /**
   * The project's flagship tag, created with it and named after it. Can be
   * renamed, can't be deleted or detached — a project always keeps one.
   */
  isProjectPrimary: z.boolean().default(false),
  /**
   * The notes folder this tag gathers its notes into, by name. One at most,
   * which is the whole "two folders never fight over a note" rule. Content,
   * so encrypted at rest. Rows from before it read none.
   */
  folder: z.string().nullable().optional(),
  order: z.number(),
  createdAt: z.string(),
});

export const subtaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  done: z.boolean(),
});

/** What a task or a note keeps of having been shared from a phone. */
const sharedFields = {
  /** The link that was shared, as the app sent it. Opened only through safeLink. Content, so encrypted at rest. */
  sourceUrl: z.string().nullable().optional(),
  /** When it was shared. Its presence is what says "shared from a phone", in whatever project it is now. */
  sourceAt: z.string().nullable().optional(),
  /** The phone's name. It stays with its owner. */
  sourceFrom: z.string().nullable().optional(),
  /** When a night run last looked at it and wrote what it found. */
  checkedAt: z.string().nullable().optional(),
};

export const taskSchema = z.object({
  _id: z.string(),
  userId: z.string(),
  title: z.string(),
  description: z.string().default(""),
  subtasks: z.array(subtaskSchema).default([]),
  tagIds: z.array(z.string()),
  priority: z.enum(["low", "med", "high"]),
  status: z.enum(["todo", "doing", "done"]),
  due: z.string().nullable(),
  /** The first and the last day it is worked on, each with an hour or without. See lib/task-dates.ts, which says what they mean. */
  start: z.string().nullable().optional(),
  end: z.string().nullable().optional(),
  /** How `start` and `end` were kept before: how many days it takes, `due` the last. Read, and not written any more. */
  days: z.number().int().min(1).max(DAYS_MAX).optional(),
  /** The tasks it comes after, by id. One that is not in its project any more counts for nothing. */
  after: z.array(z.string()).max(AFTER_MAX).optional(),
  projectId: z.string().nullable(),
  goalId: z.string().nullable(),
  // Tasks/notes can live in both areas at once, driven by the special
  // "work"/"personal" tags — see lib/life-area-sync.ts.
  lifeArea: z.enum(["personal", "work", "both"]),
  order: z.number(),
  createdAt: z.string(),
  completedAt: z.string().nullable(),
  timeSpentSec: z.number().default(0),
  timerStartedAt: z.string().nullable().default(null),
  /** Last write to the task. Rides in the same write, so it costs no round trip. */
  updatedAt: z.string().nullable().default(null),
  /**
   * A link to this task's ticket in an outside tracker, as pasted. Content,
   * so encrypted at rest. The key on the chip is read off it: see lib/ticket-link.
   */
  ticketUrl: z.string().nullable().default(null),
  /**
   * The ticket and its step in its tracker as last read, in the tracker's own
   * words: "PROJ-12 In Review". A later read is compared with it, to tell a
   * ticket that moved there from a task that was moved here. The number is
   * part of it, so a task linked to another ticket starts over. Content, so
   * encrypted at rest. Absent until the ticket is first read.
   */
  ticketSeen: z.string().nullable().optional(),
  /**
   * Whether the ticket was assigned to the owner of the Jira token when last
   * read. False locks the task's status: it follows Jira, and nothing here
   * moves somebody else's ticket. Absent or null until a read says.
   */
  ticketMine: z.boolean().nullable().optional(),
  /** Who added it to a shared project, when that was not the project's owner. They may take it out again. */
  addedBy: z.string().nullable().optional(),
  /** Somebody other than the owner wrote words in it. Never cleared: an assistant reads those words as a stranger's. */
  guestText: z.boolean().optional(),
  ...sharedFields,
});

export const habitSchema = z.preprocess(
  (raw) => {
    if (!raw || typeof raw !== "object") return raw;
    const doc = raw as Record<string, unknown>;
    const goalIds = Array.isArray(doc.goalIds)
      ? doc.goalIds
      : doc.goalId
        ? [doc.goalId]
        : [];
    const { goalId: _legacy, ...rest } = doc;
    return { ...rest, goalIds };
  },
  z.object({
    _id: z.string(),
    userId: z.string(),
    name: z.string(),
    color: z.string(),
    frequency: z.object({
      type: z.string(),
      target: z.number(),
      // Weekdays a daily habit applies on, 0 = Sunday. Optional: absent means
      // every day, which is what every habit written before this meant.
      days: z.array(z.number().int().min(0).max(6)).optional(),
    }),
    order: z.number(),
    archived: z.boolean(),
    goalIds: z.array(z.string()).default([]),
    goalTargetStreak: z.number().nullable().default(null),
    // Backfilled by scripts/migrate-entity-tags.ts. Default keeps pre-migration
    // docs parseable; the life tags inside are what decide lifeArea.
    tagIds: z.array(z.string()).default([]),
    lifeArea: z.enum(["personal", "work", "both"]),
    createdAt: z.string(),
  }),
);

export const habitEntrySchema = z.object({
  _id: z.string(),
  // Backfilled by scripts/migrate-wave2.ts; default keeps pre-migration docs parseable.
  userId: z.string().default("seed-user-alex"),
  habitId: z.string(),
  date: z.string(),
  done: z.boolean(),
});

export const noteSchema = z.object({
  _id: z.string(),
  userId: z.string(),
  title: z.string(),
  body: z.string(),
  tagIds: z.array(z.string()),
  pinned: z.boolean(),
  // The colour picked for the note's card, one of the project palette; absent or null is none.
  color: z.string().nullable().optional(),
  // Out of the list, search and the assistant until shown again; absent is shown. A flag, not a secret.
  hidden: z.boolean().optional(),
  // The tag pinned to say where the note sits in the grouped list; absent or null is its first one.
  groupTagId: z.string().nullable().optional(),
  // See taskSchema.lifeArea above — same "both" rule applies to notes.
  lifeArea: z.enum(["personal", "work", "both"]),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Words in it came with something shared from a phone. See taskSchema.guestText. */
  guestText: z.boolean().optional(),
  ...sharedFields,
});

export const goalSchema = z.object({
  _id: z.string(),
  userId: z.string(),
  title: z.string(),
  // Goals stored "professional" before the wording was aligned with the rest
  // of the app. Reads coerce it, so a database that hasn't been migrated yet
  // still renders — `npm run db:goal-categories` rewrites the stored values.
  category: z.preprocess(
    (v) => (v === "professional" ? "work" : v),
    z.enum(["personal", "work"]),
  ),
  metricLabel: z.string(),
  progress: z.number().min(0).max(100),
  targetDate: z.string().nullable(),
  tagIds: z.array(z.string()).default([]),
  /** Tags the goal follows: every task carrying one counts toward it. Rows from before it read none. */
  trackTagIds: z.array(z.string()).default([]),
  // Derived from the life tags — see lib/life-area-sync.ts. `category` above
  // is the column it sits in and mirrors this.
  lifeArea: z.enum(["personal", "work", "both"]),
  order: z.number().default(0),
  createdAt: z.string(),
});

/** How somebody arranged a project's own page: ids and nothing they wrote. */
export const projectLayoutSchema = z.object({
  /** The boxes in their order, by tag id. "" is the box of what has no tag. */
  order: z.array(z.string()).default([]),
  /** The boxes folded shut, as "tag:<id>", "step:<step>" or "prio:<priority>". */
  folded: z.array(z.string()).default([]),
  /** The tags picked to divide the page by. None picked: PUMMA chooses. */
  lanes: z.array(z.string()).optional(),
  /** The tags that are circles in the Venn. None picked: PUMMA chooses. */
  circles: z.array(z.string()).optional(),
  /** The main tags: each one is a button that shows only its tasks. None picked: PUMMA chooses. */
  main: z.array(z.string()).optional(),
});

/** A name over some of a project's tags. A tag can be in several, which is what they share. */
export const projectCategorySchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  /** Where its circle stands on the project's page, as parts of its width and height. */
  x: z.number(),
  y: z.number(),
  tagIds: z.array(z.string()).default([]),
});

export const projectSchema = z.object({
  _id: z.string(),
  userId: z.string(),
  title: z.string(),
  description: z.string().default(""),
  color: z.string(),
  progress: z.number(),
  label: z.string(),
  goalId: z.string().nullable(),
  /** The project's own tags — not the tags that file tasks into it. */
  tagIds: z.array(z.string()).default([]),
  lifeArea: z.enum(["personal", "work", "both"]),
  /** Place in the hand-made order, lowest first. Rows from before it existed read 0. */
  order: z.number().default(0),
  createdAt: z.string(),
  /** Last change to the project itself. Its tasks carry their own stamp. */
  updatedAt: z.string().nullable().default(null),
  /**
   * The ticket this project was made from, when it was brought in from a
   * tracker: a COORD or an epic. It is how a later pull finds the project
   * again instead of making a twin. Null for a project made by hand.
   */
  ticketUrl: z.string().nullable().default(null),
  /** The owner's switch: people in this project may read the owner's notes wearing its own tag. */
  shareNotes: z.boolean().optional(),
  /** How the owner arranged its page. Each person in a shared project has their own, on their member row. */
  layout: projectLayoutSchema.optional(),
  /** When it starts and when it has to be ready. Days, the owner's to set and everybody's to see. */
  start: z.string().nullable().optional(),
  due: z.string().nullable().optional(),
  /** What its tags are sorted into. The owner's to change, and the same for everybody in it. */
  categories: z.array(projectCategorySchema).optional(),
});

/**
 * One person let into somebody else's project.
 *
 * This row IS the access: every read and write of a shared project looks it up
 * again, so deleting it ends the access. It holds no content. The project, its
 * tasks and its tags stay in the owner's account under the owner's key.
 */
export const projectMemberSchema = z.object({
  _id: z.string(),
  projectId: z.string(),
  /** Whose project it is. */
  ownerId: z.string(),
  /** Who was let in. */
  userId: z.string(),
  role: z.enum(["viewer", "editor"]),
  /** The member's own tag that files things into the project. */
  tagId: z.string(),
  /** The side of life the member keeps it on. */
  lifeArea: z.enum(["personal", "work", "both"]),
  /** Its place among the member's projects. */
  order: z.number().default(0),
  /** The member's switch: people in the project may read the member's notes wearing that tag. */
  shareNotes: z.boolean().default(false),
  /** How the member arranged the project's page for themselves. */
  layout: projectLayoutSchema.optional(),
  joinedAt: z.string(),
});

/** An unused way in: one link, for one person. Only the link's fingerprint is kept. */
export const projectInviteSchema = z.object({
  _id: z.string(),
  projectId: z.string(),
  /** The owner, who made it. */
  userId: z.string(),
  role: z.enum(["viewer", "editor"]),
  tokenHash: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
});

/**
 * Repeat rule for a meeting — a deliberately small subset of the iCalendar
 * (RFC 5545) RRULE model: enough for "every weekday", "every other Tuesday",
 * "monthly on the 12th", without dragging in a full RRULE parser.
 */
export const recurrenceSchema = z.object({
  freq: z.enum(["daily", "weekly", "monthly"]),
  /** Every N days/weeks/months. */
  interval: z.number().int().min(1).max(52).default(1),
  /** Weekly only: JS getDay() values (0=Sun … 6=Sat). Empty = the start day. */
  byWeekday: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  /** Inclusive YYYY-MM-DD end date, or null for "no end date". */
  until: z.string().nullable().default(null),
  /** Stop after N occurrences (counted from the start date), or null. */
  count: z.number().int().min(1).max(730).nullable().default(null),
});

export const agendaItemSchema = z.object({
  _id: z.string(),
  userId: z.string(),
  time: z.string(),
  title: z.string(),
  sub: z.string(),
  color: z.string(),
  now: z.boolean().optional(),
  lifeArea: z.enum(["personal", "work"]),
  // YYYY-MM-DD. For a repeating meeting this is the series START date.
  // (null only survives on legacy "routine" rows — nothing creates them now.)
  date: z.string().nullable().default(null),
  // "routine" is legacy demo data; every meeting the app creates is "meeting".
  kind: z.enum(["routine", "meeting"]).default("routine"),
  /** Real field — the timeline used to regex this out of `sub`. */
  durationMins: z.number().int().min(5).max(600).default(30),
  /** Free-text location / agenda notes. */
  notes: z.string().max(1000).default(""),
  /** null = one-off. Otherwise the repeat rule anchored at `date`. */
  recurrence: recurrenceSchema.nullable().default(null),
  /** YYYY-MM-DD occurrences removed from a series ("delete just this one"). */
  exceptions: z.array(z.string()).default([]),
});

/**
 * A calendar somebody else owns, that PUMMA reads.
 *
 * Read only, on purpose. The whole point of the subscription model is that it
 * needs no OAuth, no app review and nobody's administrator: every calendar
 * product can publish a secret .ics URL, and fetching one is a plain GET.
 *
 * `url` is a CREDENTIAL. Anyone holding it can read the calendar, forever,
 * without signing in to anything. It is encrypted at rest like authored
 * content and must never be logged or returned to the client in full.
 */
/**
 * One notification, scheduled or already sent.
 *
 * Rows are MATERIALIZED ahead of time rather than worked out at delivery: the
 * question "what should fire in the next minute" then costs one indexed query
 * instead of expanding every recurrence rule the user owns, and a row that
 * exists can be inspected, snoozed and read back in a tray.
 *
 * The id is derived, not random — see notificationId(). That is what makes
 * re-materializing safe: the same meeting at the same lead time produces the
 * same id, so the writer upserts instead of accumulating a duplicate every
 * five minutes.
 */
export const notificationSchema = z.object({
  _id: z.string(),
  userId: z.string(),
  kind: z.enum(["meeting", "task", "digest"]),
  /** What it is about. `date` disambiguates one occurrence of a repeat. */
  entityId: z.string().default(""),
  entityDate: z.string().default(""),
  /** Minutes before the event this row represents. 0 = at the moment. */
  leadMins: z.number().int().default(0),
  /** When it should fire, ISO UTC. The only field the delivery loop sorts on. */
  fireAt: z.string(),
  status: z
    .enum(["scheduled", "sent", "read", "dismissed"])
    .default("scheduled"),
  title: z.string().max(200).default(""),
  body: z.string().max(400).default(""),
  /** Where clicking it should land in the app. */
  url: z.string().max(300).default("/"),
  /** A call to join, when the invite carried one. */
  joinUrl: z.string().max(2048).default(""),
  sentAt: z.string().nullable().default(null),
  readAt: z.string().nullable().default(null),
  createdAt: z.string(),
});

/**
 * One browser, on one device, that agreed to receive push.
 *
 * The endpoint is a capability: anyone holding it can push a notification to
 * that browser until it is revoked, so it is encrypted at rest with the keys
 * beside it, exactly like a calendar feed URL.
 */
export const pushSubscriptionSchema = z.object({
  _id: z.string(),
  userId: z.string(),
  endpoint: z.string().max(2048),
  p256dh: z.string().max(300),
  auth: z.string().max(300),
  /** "Chrome on macOS" — so a device list is readable when revoking one. */
  label: z.string().max(80).default("This device"),
  createdAt: z.string(),
  lastSeenAt: z.string(),
});

export const calendarFeedSchema = z.object({
  _id: z.string(),
  userId: z.string(),
  /** The user's name for it, or the feed's own X-WR-CALNAME. */
  label: z.string().max(80).default("Calendar"),
  url: z.string().max(2048),
  /** Which side of life its events belong to. */
  lifeArea: z.enum(["personal", "work"]).default("personal"),
  /** Dot colour in the agenda, so two feeds are told apart at a glance. */
  color: z.string().max(40).default("var(--calendar)"),
  enabled: z.boolean().default(true),
  /** ISO. null until the first successful fetch. */
  lastSyncedAt: z.string().nullable().default(null),
  /** Empty when the last fetch was fine; otherwise what to show the user. */
  lastError: z.string().max(300).default(""),
  /** Conditional-GET validators, so a poll that changes nothing is cheap. */
  etag: z.string().max(200).default(""),
  lastModified: z.string().max(200).default(""),
  /** Fingerprint of the events last written, for publishers with no validators. */
  contentHash: z.string().max(64).default(""),
  createdAt: z.string(),
});

/**
 * One occurrence of an external event, already expanded and localised.
 *
 * Occurrences are stored rather than rules. It costs rows, and it buys the
 * thing that matters: reading a day is a query on a date, identical to how
 * everything else in the app reads a day, with no expander in the hot path.
 * They are disposable, and a resync rebuilds them.
 */
export const externalEventSchema = z.object({
  _id: z.string(),
  userId: z.string(),
  feedId: z.string(),
  /** Unique per occurrence (VEVENT UID plus its start). */
  key: z.string(),
  title: z.string(),
  /** YYYY-MM-DD in the user's zone at sync time. */
  date: z.string(),
  /** HH:MM, or null for an all-day event. */
  time: z.string().nullable().default(null),
  durationMins: z.number().int().min(1).max(10080).default(30),
  allDay: z.boolean().default(false),
  location: z.string().max(500).default(""),
  notes: z.string().max(2000).default(""),
});

export const lifeMoodSchema = z.enum(["great", "good", "okay", "low", "rough"]);

export const lifeDaySchema = z.object({
  _id: z.string(),
  userId: z.string(),
  date: z.string(),
  note: z.string().default(""),
  mood: lifeMoodSchema.nullable().default(null),
  updatedAt: z.string(),
});

export const lifeWeekSchema = z.object({
  _id: z.string(),
  userId: z.string(),
  weekStart: z.string(),
  note: z.string().default(""),
  mood: lifeMoodSchema.nullable().default(null),
  updatedAt: z.string(),
});

export type NotificationDoc = z.infer<typeof notificationSchema>;
export type AppNotification = Omit<NotificationDoc, "_id"> & { id: string };
export type PushSubscriptionDoc = z.infer<typeof pushSubscriptionSchema>;
export type PushSubscriptionRow = Omit<PushSubscriptionDoc, "_id"> & {
  id: string;
};

export type CalendarFeedDoc = z.infer<typeof calendarFeedSchema>;
export type ExternalEventDoc = z.infer<typeof externalEventSchema>;
export type CalendarFeed = Omit<CalendarFeedDoc, "_id"> & { id: string };
export type ExternalEvent = Omit<ExternalEventDoc, "_id"> & { id: string };

export type UserDoc = z.infer<typeof userSchema>;
export type Given = z.infer<typeof givenSchema>;
export type AccountLinkDoc = z.infer<typeof accountLinkSchema>;
export type ShareKeyDoc = z.infer<typeof shareKeySchema>;
export type SettingsDoc = z.infer<typeof settingsSchema>;
export type TagDoc = z.infer<typeof tagSchema>;
export type Subtask = z.infer<typeof subtaskSchema>;
export type TaskDoc = z.infer<typeof taskSchema>;
export type HabitDoc = z.infer<typeof habitSchema>;
export type HabitEntryDoc = z.infer<typeof habitEntrySchema>;
export type NoteDoc = z.infer<typeof noteSchema>;
export type GoalDoc = z.infer<typeof goalSchema>;
export type ProjectLayout = z.infer<typeof projectLayoutSchema>;
export type ProjectCategory = z.infer<typeof projectCategorySchema>;
export type ProjectDoc = z.infer<typeof projectSchema>;
export type ProjectMemberDoc = z.infer<typeof projectMemberSchema>;
export type ProjectInviteDoc = z.infer<typeof projectInviteSchema>;
export type AgendaItemDoc = z.infer<typeof agendaItemSchema>;
export type Recurrence = z.infer<typeof recurrenceSchema>;
export type LifeDayDoc = z.infer<typeof lifeDaySchema>;
export type LifeWeekDoc = z.infer<typeof lifeWeekSchema>;
export type LifeMood = z.infer<typeof lifeMoodSchema>;
export type SubscriptionDoc = z.infer<typeof subscriptionSchema>;

export type User = Omit<UserDoc, "_id"> & { id: string };
// The encrypted key never crosses the server/client boundary — the DTO drops it.
// The meeting words are the user's own list, so they cross opened.
export type Settings = Omit<
  SettingsDoc,
  | "_id"
  | "aiApiKeyEnc"
  | "jiraBaseUrlEnc"
  | "jiraTokenEnc"
  | "jiraStatusMapEnc"
  | "hiddenMeetingWordsEnc"
> & {
  id: string;
  hiddenMeetingWords: string[];
};
export type ProjectMember = Omit<ProjectMemberDoc, "_id"> & { id: string };
export type ProjectInvite = Omit<ProjectInviteDoc, "_id"> & { id: string };

/** What the person looking may do in a project that has other people in it. */
export type SharedRole = "owner" | "editor" | "viewer";

/** On a project with other people in it, or with a link waiting to be used. Worked out per person, never stored. */
export type ProjectSharing = {
  role: SharedRole;
  /** Whose project it is, by name; null when it is the viewer's own. */
  owner: string | null;
  /** Everybody in it, the owner first. `email` only for the owner to see. */
  people: {
    /** The membership row, for changing or removing it; "owner" for the owner. */
    id: string;
    name: string;
    email: string | null;
    role: SharedRole;
    you: boolean;
  }[];
  /** Links not used yet. Empty for anybody but the owner. */
  invites: { id: string; role: "viewer" | "editor"; expiresAt: string }[];
  /** The viewer's own notes: are the ones wearing the project's tag shared here. */
  notesShared: boolean;
};

/** On a task in somebody else's project, or one somebody else added to yours. Never stored. */
export type TaskSharing = {
  /** Whose project it is in, by name; null when it is the viewer's own. */
  owner: string | null;
  /** Who added it, when that was not the project's owner. */
  by: string | null;
  /** The viewer added it. */
  mine: boolean;
  edit: boolean;
  /** May change its status. Not on a task that follows a ticket: that would move the ticket as its owner. */
  tick: boolean;
  /** May delete it or move it out of the project. */
  remove: boolean;
};

/** On a note other people can read. Never stored. */
export type NoteSharing = {
  /** Who wrote it; null when it is the viewer's own. */
  by: string | null;
  /** The project it is shared in. */
  project: string;
};

export type Tag = Omit<TagDoc, "_id"> & {
  id: string;
  /** A tag of somebody else's project: it files tasks there, and only its owner can change it. Never stored. */
  shared?: boolean;
  /** This person's own tag for a project they joined. Never stored. */
  joined?: boolean;
  /** Of a project this person can only look at, so it files no task. Never stored. */
  viewOnly?: boolean;
};
export type Task = Omit<TaskDoc, "_id"> & { id: string; shared?: TaskSharing };
export type Habit = Omit<HabitDoc, "_id"> & { id: string };
export type HabitEntry = Omit<HabitEntryDoc, "_id"> & { id: string };
export type Note = Omit<NoteDoc, "_id"> & { id: string; shared?: NoteSharing };

/** Shared across the sidebar, quick find, tag menu and running timer. */
export type ShellTask = Pick<Task,
  "id" | "title" | "status" | "due" | "projectId" | "tagIds" |
  "createdAt" | "updatedAt" | "timerStartedAt" | "timeSpentSec" | "shared" | "sourceUrl"
>;
export type ShellNote = Pick<Note,
  "id" | "title" | "tagIds" | "hidden" | "pinned" | "updatedAt" | "shared"
>;

export type Goal = Omit<GoalDoc, "_id"> & { id: string };
export type Project = Omit<ProjectDoc, "_id"> & {
  id: string;
  sharing?: ProjectSharing;
};
export type AgendaItem = Omit<AgendaItemDoc, "_id"> & { id: string };
export type LifeDay = Omit<LifeDayDoc, "_id"> & { id: string };
export type LifeWeek = Omit<LifeWeekDoc, "_id"> & { id: string };
export type Subscription = Omit<SubscriptionDoc, "_id"> & { id: string };

export function toDto<T extends { _id: string }>(
  doc: T,
): Omit<T, "_id"> & { id: string } {
  const { _id, ...rest } = doc;
  return { ...rest, id: _id } as Omit<T, "_id"> & { id: string };
}

/**
 * Settings DTO with the encrypted API key stripped, safe to send to the client.
 * `hiddenMeetingWords` is the opened `hiddenMeetingWordsEnc`, which only the
 * server can open (lib/meeting-words-server.ts), so the repository passes it in.
 */
export function settingsToDto(
  doc: SettingsDoc,
  hiddenMeetingWords: string[] = [],
): Settings {
  const {
    _id,
    aiApiKeyEnc: _enc,
    jiraBaseUrlEnc: _jiraBase,
    jiraTokenEnc: _jiraToken,
    jiraStatusMapEnc: _jiraMap,
    hiddenMeetingWordsEnc: _meetingWords,
    ...rest
  } = doc;
  return { ...rest, id: _id, hiddenMeetingWords };
}
