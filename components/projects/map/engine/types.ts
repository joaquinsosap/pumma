// What the page hands to the engine, and what the engine asks of the page.

import type { ProjectCategory, ProjectLayout } from "@/lib/schemas";
import type { Card, CardChange, Divide } from "@/lib/project-map";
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
  /** The tags that make boxes here. */
  tags: MapTag[];
  layout: ProjectLayout;
  /** What the tags are sorted into. */
  categories: ProjectCategory[];
  /** The day it is for this person, from the server. */
  today: string;
  /** The day the whole project has to be ready. */
  due: string | null;
  /** May move cards, and may make, join and sort tags. */
  canEdit: boolean;
  canTag: boolean;
};

/** The ways to look at the same cards. */
export const VIEWS = ["map", "timeline", "venn"] as const;
export type ViewName = (typeof VIEWS)[number];

/** How many days the timeline shows at once. */
export const ZOOMS = ["two", "month", "all"] as const;
export type Zoom = (typeof ZOOMS)[number];

/** Set with the buttons over the page. */
export type Choices = {
  divide: Divide;
  size: SizeChoice;
  /** Finished cards show too. */
  done: boolean;
  /** The timeline's lanes are the cards joined by arrows, not what the map is divided by. */
  arrows: boolean;
  /** Empty once somebody zoomed by hand. */
  zoom: Zoom | "";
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
  /** Tags into categories, and where those stand. `said` as in a save. */
  sort(
    next: ProjectCategory[],
    before: ProjectCategory[],
    said: string | null,
  ): void;
  choose(next: Partial<Choices>): void;
  /** Go to another view, with only this box on the page when one is named. */
  look(view: ViewName, only?: string): void;
  open(id: string): void;
  /** A month to pick from, beside this. The answer comes back through `setDay`. */
  askDay(ids: string[], beside: DOMRect): void;
  /** A name for a new tag. The answer comes back through `named`. */
  askName(beside: DOMRect): void;
  /** The name and colour of a category, or the name of a new one. The answer comes back through `category`. */
  askCategory(id: string | null, beside: DOMRect): void;
  join(from: string, into: string): void;
  say(text: string): void;
  /** For people who hear the page instead of seeing it. */
  announce(text: string): void;
  picked(ids: string[]): void;
  undo(): void;
};
