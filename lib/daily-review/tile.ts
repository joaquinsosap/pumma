// A task as the review shows it: one thing to look at and press. Pure.
import type { Project, Task } from "@/lib/schemas";
import { safeLink } from "@/lib/share/link";
import { isAutoTitle, shortly } from "@/lib/share/words";
import { dayOfStamp } from "@/lib/timezone";

export type Card = {
  id: string;
  title: string;
  done: boolean;
  project: { title: string; color: string } | null;
  /** Its checklist, counted. */
  steps: { done: number; all: number };
  /** Where it came from, for something shared from a phone. */
  link: string | null;
  /** It still has the name PUMMA gave it, which says nothing: "From Instagram, Dec 27, 18:44". */
  unnamed: boolean;
  /** Written down on the day under review. */
  isNew: boolean;
  /** Why it can't be ticked here. */
  lock: string | null;
};

const LONGEST = 200;

/** A capture nobody gave a title is called by its first words and "…", with all of it in the description. This is the whole line again. */
export function wholeTitle({
  title,
  description = "",
}: Pick<Task, "title"> & { description?: string }): string {
  if (!title.endsWith("…")) return title;
  const start = title.slice(0, -1).trimEnd().toLowerCase();
  const line = description.trim().split("\n")[0].replace(/\s+/g, " ");
  return line.toLowerCase().startsWith(start) ? shortly(line, LONGEST) : title;
}

export function cardOf(
  task: Task,
  {
    project,
    lock,
    date,
    timezone,
  }: {
    project: Pick<Project, "title" | "color"> | null;
    lock: string | null;
    date: string;
    timezone: string;
  },
): Card {
  const link = task.sourceAt ? safeLink(task.sourceUrl) : null;
  return {
    id: task.id,
    title: wholeTitle(task),
    done: task.status === "done",
    project: project && { title: project.title, color: project.color },
    steps: {
      done: task.subtasks.filter((s) => s.done).length,
      all: task.subtasks.length,
    },
    link,
    unnamed: link !== null && isAutoTitle(task.title, link),
    isNew: dayOfStamp(task.createdAt, timezone) === date,
    lock,
  };
}

/** The reels and links some work was on that are not finished yet, so it can be asked about them. */
export const openShared = (cards: Card[]): Card[] =>
  cards.filter((c) => c.link !== null && !c.done);

/** What a chat did, when all it did was write tasks down. */
export function savedOnly(cards: Card[]): string | null {
  if (!cards.length || !cards.every((c) => c.isNew && !c.done && !c.link)) {
    return null;
  }
  return cards.length === 1
    ? "You saved a new task"
    : `You saved ${cards.length} new tasks`;
}
