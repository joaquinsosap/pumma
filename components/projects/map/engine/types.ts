// What the page hands to the engine, and what the engine asks of the page.

import type { ProjectLayout } from "@/lib/schemas";
import type { Card, CardChange, Divide, Ranks } from "@/lib/project-map";
import type { SizeChoice } from "@/lib/project-map-layout";

export type MapTask = Card & {
  title: string;
  /** Its checklist: how many lines, how many ticked. */
  subs: number;
  subsDone: number;
  /** Why this person may not change it, when they may not. */
  refused: string | null;
  /** Why its step can't change here (somebody else's ticket), when it can't. */
  locked: string | null;
};

export type MapTag = { id: string; name: string; color: string };

export type MapData = {
  projectId: string;
  tasks: MapTask[];
  /** The tags that can make boxes here. */
  tags: MapTag[];
  /** Which of them claim a card first while none are picked. */
  ranks: Ranks;
  layout: ProjectLayout;
  /** The day it is for this person, from the server. */
  today: string;
  /** The day the whole project has to be ready. */
  due: string | null;
  /** May move cards, and may make and join tags. */
  canEdit: boolean;
  canTag: boolean;
};

/** The ways to look at the same cards. */
export const VIEWS = ["map", "timeline", "venn"] as const;
export type ViewName = (typeof VIEWS)[number];

/** What the lanes of the timeline are: as the map is divided, what is linked together, or no lanes at all. */
export const LANES = ["divide", "links", "none"] as const;
export type Lanes = (typeof LANES)[number];

/** Set with the buttons over the page. */
export type Choices = {
  divide: Divide;
  size: SizeChoice;
  /** Finished cards show too. */
  done: boolean;
  lanes: Lanes;
  /** The list of what has no days yet stands beside the timeline. */
  tray: boolean;
};

/** One gesture: what it changes, and what puts it back. */
export type Save = {
  cards: CardChange[];
  back: CardChange[];
  /** A tag to make first, with these cards in it. */
  newTag?: string;
  /** For the message that offers Undo. Null when the page says enough by itself. */
  said: string | null;
};

/** What is being typed in the bar, already on the page as a card. */
export type Draft = {
  title: string;
  labels: string[];
  due: string | null;
  start: string | null;
  end: string | null;
  priority: Card["priority"];
};

export type Host = {
  save(change: Save): void;
  arrange(next: ProjectLayout, before: ProjectLayout): void;
  choose(next: Partial<Choices>): void;
  /** Go to another view, with only this box on the page when one is named. */
  look(view: ViewName, only?: string): void;
  open(id: string): void;
  /** What a task is, when, and what it hangs on, in a small window beside this. */
  card(id: string, beside: DOMRect): void;
  /** Turn a link round, or cut it. */
  link(before: string, then: string, beside: DOMRect): void;
  /** The tags that are circles, to pick others. */
  askCircles(beside: DOMRect): void;
  /** A month to pick from, beside this. The answer comes back through `setDay`. */
  askDay(ids: string[], beside: DOMRect): void;
  /** A name for a new tag. The answer comes back through `named`. */
  askName(beside: DOMRect): void;
  join(from: string, into: string): void;
  say(text: string): void;
  /** For people who hear the page instead of seeing it. */
  announce(text: string): void;
  picked(ids: string[]): void;
  undo(): void;
};
