// Whole rows for the tests of yesterday's review, spread with what each one is about.
import type { Card, ReviewView, ViewRow } from "@/lib/daily-review/view";
import type { Project, Tag, Task } from "@/lib/schemas";
import type { DailyReview, ReviewRow } from "@/lib/schemas/daily-review";

export const TZ = "America/Montevideo";
/** The day under review, and the day it is looked at. */
export const DAY = "2026-12-21";
export const TODAY = "2026-12-22";
/** 09:00 in Montevideo on that day. */
export const NOW = "2026-12-22T12:00:00.000Z";

export const id = (n: number) => n.toString(16).padStart(24, "0");
export const STAMP = "a".repeat(24);

const task: Task = {
  id: id(1),
  userId: "me",
  title: "Fix the sprinkler",
  description: "",
  subtasks: [],
  tagIds: [],
  priority: "med",
  status: "todo",
  due: null,
  projectId: null,
  goalId: null,
  lifeArea: "personal",
  order: 0,
  createdAt: "2026-12-10",
  completedAt: null,
  timeSpentSec: 0,
  timerStartedAt: null,
  updatedAt: "2026-12-18T15:00:00.000Z",
  ticketUrl: null,
};
export const aTask = (over: Partial<Task> = {}): Task => ({ ...task, ...over });

const project: Project = {
  id: id(100),
  userId: "me",
  title: "Garden",
  description: "",
  color: "oklch(0.6 0.1 20)",
  progress: 0,
  label: "0/0",
  goalId: null,
  tagIds: [],
  lifeArea: "personal",
  order: 0,
  createdAt: "2026-12-01",
  updatedAt: null,
  ticketUrl: null,
};
export const aProject = (over: Partial<Project> = {}): Project => ({
  ...project,
  ...over,
});

const tag: Tag = {
  id: id(200),
  userId: "me",
  name: "bugs",
  color: "oklch(0.6 0.1 20)",
  isDefault: false,
  projectId: null,
  isProjectPrimary: false,
  order: 0,
  createdAt: "2026-12-01",
};
export const aTag = (over: Partial<Tag> = {}): Tag => ({ ...tag, ...over });

const row: ReviewRow = {
  id: "w:0f0f0f0f",
  kind: "new",
  taskId: null,
  title: "Write the watering guide",
  why: "Two sessions on it, the file was saved",
  projectId: null,
  tagIds: [],
  likely: "done",
  likelyTicks: [],
  said: "",
  cards: [],
  asks: true,
  maybeTaskId: null,
  small: false,
  gathers: [],
  mark: "",
  edited: false,
  changed: false,
  pick: null,
  to: null,
  ticks: [],
  stamp: STAMP,
  seen: null,
  state: "open",
  opId: null,
  triedAt: null,
  problem: "",
  result: null,
  dueBefore: null,
  dueAfter: null,
  savedAt: null,
};
export const aRow = (over: Partial<ReviewRow> = {}): ReviewRow => ({
  ...row,
  ...over,
});

const review: DailyReview = {
  id: id(300),
  userId: "me",
  date: DAY,
  timezone: TZ,
  rev: 1,
  opened: true,
  plan: null,
  draft: null,
  coverage: [],
  loose: [],
  rows: [],
};
export const aReview = (over: Partial<DailyReview> = {}): DailyReview => ({
  ...review,
  ...over,
});

/** A row and a day as the page gets them. */
const viewRow: ViewRow = {
  id: "w:0f0f0f0f",
  kind: "new",
  taskId: null,
  why: "",
  said: "",
  cards: [],
  maybe: null,
  gathers: [],
  likely: null,
  changed: false,
  pick: null,
  to: null,
  ticks: [],
  stamp: STAMP,
  state: "open",
  problem: "",
  title: "Write the watering guide",
  work: "Write the watering guide",
  chat: null,
  card: null,
  due: null,
  dueWord: "Due",
  projectId: null,
  tagIds: [],
  project: null,
  tags: [],
  unplaced: false,
  left: [],
  lock: null,
  held: null,
  ticket: null,
  others: null,
};
export const aViewRow = (over: Partial<ViewRow> = {}): ViewRow => ({
  ...viewRow,
  ...over,
});

const view: ReviewView = {
  date: DAY,
  today: TODAY,
  finished: [],
  worked: [],
  missing: [],
  known: [],
  small: [],
  order: [],
  due: [],
  older: [],
  tracked: [],
  receipt: [],
  plan: {
    planned: 0,
    later: 0,
    done: 0,
    moved: 0,
    gone: 0,
    open: 0,
    whole: true,
  },
  notes: "none",
  coverage: [],
  loose: [],
  waiting: [],
  open: 0,
  pending: 0,
  elsewhere: 0,
};
export const aView = (over: Partial<ReviewView> = {}): ReviewView => ({
  ...view,
  ...over,
});

const card: Card = {
  id: id(1),
  title: "Fix the sprinkler",
  done: false,
  project: null,
  steps: { done: 0, all: 0 },
  link: null,
  unnamed: false,
  isNew: false,
  lock: null,
};
export const aCard = (over: Partial<Card> = {}): Card => ({ ...card, ...over });
