// The page itself: what it holds, where everything goes, and drawing it.
//
// The hand, the week and the keys work on this. It keeps its own copy of the
// cards and changes it the moment something is dropped; the save goes out
// beside it, and what the server says comes back through `setData`.

import {
  boxOf,
  boxOrder,
  PRIORITIES,
  STEPS,
  takenBack,
  TO_SORT,
  withChanges,
  type CardChange,
  type Divide,
} from "@/lib/project-map";
import {
  placeBoxes,
  placeFocus,
  planBoxes,
  type Box,
  type BoxRect,
  type CardRect,
  type CardSize,
  type Plan,
  type Placement,
  type Rect,
} from "@/lib/project-map-layout";
import {
  dateOf,
  dayIn,
  hourIn,
  isLate,
  isOn,
  movedTo,
  statusChange,
} from "@/lib/task-dates";
import { paint } from "@/lib/themes";
import { burst, esc, ICON, make, one } from "./dom";
import { Letters } from "./letters";
import { clamp, Loop, Thing, type Pose } from "./spring";
import type {
  Choices,
  Draft,
  Host,
  MapData,
  MapTag,
  MapTask,
  ViewName,
} from "./types";

export type Point = { x: number; y: number };

/** The places of the page the engine draws in, made by React and left alone by it. */
export type Places = {
  page: HTMLElement;
  /** Scrolls, and holds `world`. */
  scroller: HTMLElement;
  world: HTMLElement;
  week: HTMLElement;
  /** Where cards are let go to get a new tag. */
  well: HTMLElement;
};

export type LayOptions = {
  /** Where a card that was not there comes from. */
  from?: (task: MapTask, at: CardRect) => Partial<Pose>;
  /** Milliseconds a card waits before it goes. */
  wait?: (task: MapTask, at: CardRect, i: number) => number;
  snap?: boolean;
};

/** Something in the hand. Each kind knows how to follow it and what letting go means. */
export type Drag = {
  kind:
    | "cards"
    | "box"
    | "lasso"
    | "bars"
    | "days"
    | "arrow"
    | "flag"
    | "lane"
    | "dot";
  x: number;
  y: number;
  /** The cards in the hand, whose own places stand empty meanwhile. */
  held: Set<string>;
  /** Boxes that stay although they are empty: where it came from. */
  keeps: string[];
  move(x: number, y: number): void;
  drop(x: number, y: number): void;
  cancel(): void;
};

export type Over = { well: true } | { box: string; index: number };

export type Press = Point & {
  /** What it began on. */
  el: Element;
  id?: string;
  box?: string;
  /** It began on the checkbox, so letting go is not a click on the card. */
  tick: boolean;
  touch: boolean;
  /** With a key that picks several. */
  keys: boolean;
  timer?: number;
};

/** A box that only one view has: what it goes by, what it is called. */
export type OwnBox = {
  id: string;
  name: string;
  color: string;
  plain: boolean;
};

/**
 * Another way to look at the same cards. The map is the stage's own; with one
 * of these set, it says where everything goes and what a hand does there.
 */
export type View = {
  readonly name: Exclude<ViewName, "map">;
  /** What the boxes are, when it is always the same here. */
  readonly divide?: Divide;
  /** Puts what it draws on the page, and takes it off. */
  enter(): void;
  leave(): void;
  /** Works out where everything goes and has the stage draw it. */
  lay(options: LayOptions): void;
  /** What it adds to a card, as HTML. */
  onCard(task: MapTask): string;
  /** The box a card stands in, when it is not the map's. */
  boxOf(task: MapTask): string | null;
  own(key: string): OwnBox | null;
  /** The box that lights up for the card being typed. */
  hotOf(draft: MapTask): string;
  /** Nothing is pointed at any more. */
  leaveIt(): void;
  /** A press that became a drag. False when there was nothing to take. */
  take(press: Press): boolean;
  /** Several can be drawn around, starting on an empty spot with a key held. */
  readonly lasso: boolean;
  /** A finger going sideways, which scrolls nothing. */
  swipe(press: Press): void;
  /** A press that was let go on the spot. True when it meant something here. */
  clicked(press: Press): boolean;
  wheel(e: WheelEvent): boolean;
  /** Option and an arrow, on a card reached with the arrows. */
  nudge(id: string, step: readonly [number, number], stretch: boolean): void;
  /** A card was walked to. */
  stood(id: string): void;
  reveal(id: string): void;
  /** How much of the top of the page stays covered while it scrolls. */
  readonly cover: number;
  /** Where a card is, for walking: also when that is off the screen. */
  rectOf(id: string): Rect | null;
  /** What else moves when these cards get another day. */
  along(changes: CardChange[]): CardChange[];
};

export class CardThing extends Thing {
  /** What it was last drawn from. */
  drawn = "";
  /** On its way back from the hand: a copy in the air stands for it. */
  flying = false;
}

export class BoxThing extends Thing {
  key = "";
  leaving = false;
}

/** On the body while something is in the hand. */
const IN_HAND = [
  "map-carrying",
  "map-carrying-box",
  "map-bars",
  "map-row",
  "map-tying",
  "map-panning",
];

/** The card for what is being typed. */
export const DRAFT_ID = "draft";

const STEP_NAMES: Record<string, string> = {
  doing: "Doing",
  todo: "To do",
  done: "Done",
};
const PRIORITY_NAMES: Record<string, string> = {
  high: "High",
  med: "Med",
  low: "Low",
};
const STEP_COLORS: Record<string, string> = {
  doing: "var(--projects)",
  todo: "var(--faint)",
  done: "var(--habits)",
};
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(
  " ",
);
const DAY = 864e5;
const noon = (day: string) => Date.parse(`${day.slice(0, 10)}T12:00Z`);

export const tasksSaid = (n: number) => (n === 1 ? "1 task" : `${n} tasks`);
/** For the end of a message: how many others moved because of it. */
export const alongSaid = (n: number) => (n ? `, ${n} more moved along` : "");

export class Stage {
  readonly loop = new Loop();
  readonly letters = new Letters();
  /** Over everything: what is in the hand flies here. */
  readonly air = make("map-air");

  data: MapData;
  tasks: MapTask[] = [];
  byId = new Map<string, MapTask>();
  tags = new Map<string, MapTag>();
  /** The boxes in the order they were arranged, and the folded ones. */
  order: string[] = [];
  folded = new Set<string>();

  /** Only this box, over the whole page. */
  focus: string | null = null;
  picked = new Set<string>();
  /** The cards of this day stay bright: days from today, or null. */
  lens: number | null = null;
  /** The box the card being typed will go to. */
  hot: string | null = null;
  drag: Drag | null = null;
  over: Over | null = null;
  draft: MapTask | null = null;
  /** Null is the map. */
  view: View | null = null;

  at: Placement;
  /** How the map stood when it was left for another view. */
  private mapAt: Placement | null = null;
  readonly cards = new Map<string, CardThing>();
  readonly boxes = new Map<string, BoxThing>();
  private readonly runs = new Map<string, Thing>();
  private plan: Plan | null = null;
  private planned = "";
  /** Boxes that had a card since the page was opened stay when their last one goes. */
  private readonly seen = new Set<string>();

  /** While it is over zero, what the server says waits. */
  private paused = 0;
  private waiting: MapData | null = null;
  /** Drawn after the boxes and the cards: the week, the selection. */
  readonly around: (() => void)[] = [];

  constructor(
    readonly places: Places,
    readonly host: Host,
    data: MapData,
    public choices: Choices,
  ) {
    this.data = data;
    this.at = {
      width: 0,
      height: 0,
      used: 0,
      size: 0,
      boxes: {},
      cards: {},
      runs: {},
    };
    document.body.append(this.air);
    this.take(data);
  }

  destroy(): void {
    this.loop.stop();
    this.air.remove();
    this.places.world.replaceChildren();
    document.body.classList.remove(...IN_HAND);
  }

  // ── What it holds ───────────────────────────────────────────────────────

  private take(data: MapData): void {
    this.data = data;
    this.tasks = data.tasks;
    this.tags = new Map(data.tags.map((t) => [t.id, t]));
    this.order = data.layout.order;
    this.folded = new Set(data.layout.folded);
    this.index();
    for (const id of this.picked)
      if (!this.byId.has(id)) this.picked.delete(id);
  }

  private index(): void {
    this.byId = new Map(this.tasks.map((t) => [t.id, t]));
    if (this.draft) this.byId.set(DRAFT_ID, this.draft);
  }

  /** The project as the server has it. It waits while something is in the hand. */
  setData(data: MapData, options: LayOptions = {}): void {
    if (this.drag || this.paused) {
      this.waiting = data;
      return;
    }
    this.waiting = null;
    // What is on the page already, a drop of this person most of the time: nothing moves.
    const { tasks, order } = this;
    const layout = { ...this.data.layout, order, folded: [...this.folded] };
    if (same({ ...this.data, tasks, layout }, data)) return;
    this.renameNewBoxes(data);
    this.take(data);
    this.relayout(options);
  }

  /** What came in while it could not be drawn. */
  catchUp(): void {
    if (this.waiting) this.setData(this.waiting);
  }

  hold(): void {
    this.paused++;
  }

  release(): void {
    this.paused--;
    this.catchUp();
  }

  /**
   * A tag made here stands under its name until the server gives it an id.
   * Then its box goes on under that one, instead of one closing and one opening.
   */
  private renameNewBoxes(data: MapData): void {
    for (const tag of data.tags) {
      const old = newTagKey(tag.name);
      const box = this.boxes.get(`tag:${old}`);
      if (!box || this.tags.has(tag.id)) continue;
      this.boxes.delete(`tag:${old}`);
      this.boxes.set(`tag:${tag.id}`, box);
      box.key = box.el.dataset.box = tag.id;
      if (this.plan?.at[old]) {
        this.plan.at[tag.id] = this.plan.at[old];
        this.plan.order = this.plan.order.map((k) => (k === old ? tag.id : k));
      }
      if (this.seen.delete(`tag:${old}`)) this.seen.add(`tag:${tag.id}`);
      if (this.focus === old) this.focus = tag.id;
    }
  }

  /** A tag that is not saved yet, so cards can already stand under it. */
  addTag(name: string): string {
    const id = newTagKey(name);
    this.tags.set(id, { id, name, color: NEW_TAG_COLOR });
    return id;
  }

  /** The ones this person can change. Says why about the rest. */
  allowed(ids: string[], step = false): string[] {
    let why: string | null = null;
    const ok = ids.filter((id) => {
      const task = this.byId.get(id);
      const no = task
        ? (task.refused ?? (step ? task.locked : null))
        : "This task is gone";
      why ??= no;
      return !no;
    });
    if (why) this.host.say(why);
    return ok;
  }

  /** Send a change to be saved, with what takes it back. */
  save(asked: CardChange[], said: string | null, newTag?: string): void {
    // A card's tags are saved as one list, so both parts of it go along.
    const cards = asked.map((c) => {
      if (!c.labels && !c.rest) return c;
      const { labels, rest } = this.byId.get(c.id)!;
      return { labels, rest, ...c };
    });
    const back = cards.map((c) => takenBack(this.byId.get(c.id)!, c));
    this.host.save({ cards, back, said, newTag });
  }

  /** Make a change in this copy. */
  apply(cards: CardChange[]): void {
    this.tasks = withChanges(this.tasks, cards);
    this.index();
  }

  change(moved: CardChange[], said: string | null): void {
    if (!moved.length) return;
    const cards = this.withDates(moved);
    this.save(cards, said);
    this.apply(cards);
  }

  /** What another step says about a card's dates, so its bar is right before the server answers. */
  private withDates(cards: CardChange[]): CardChange[] {
    return cards.map((card) => {
      const task = this.byId.get(card.id);
      if (!task || !card.status || card.status === task.status) return card;
      const { today } = this.data;
      return { ...statusChange(task, card.status, today), ...card };
    });
  }

  setDay(ids: string[], day: string | null): void {
    const ok = this.allowed(ids);
    if (!ok.length) return;
    const changes: CardChange[] = ok.map((id) => ({
      id,
      ...(day
        ? movedTo(this.byId.get(id)!, day)
        : { due: null, start: null, end: null }),
    }));
    const more = this.view?.along(changes) ?? [];
    this.change(
      [...changes, ...more],
      `${tasksSaid(ok.length)} ${day ? `for ${this.dayName(day, true).replace(/^To/, "to")}` : "with no day"}${alongSaid(more.length)}`,
    );
    this.letPickedGo();
    this.relayout();
    ok.forEach((id) => this.land(id));
  }

  setStep(id: string, status: MapTask["status"]): void {
    if (!this.allowed([id], true).length) return;
    this.change(
      [{ id, status }],
      status === "doing" ? "Started" : "Back to to do",
    );
    this.relayout();
    this.land(id);
  }

  /** Ticked, sparks, and off to the ring of its box. Saved at once; the page shows it when the tick has been seen. */
  finish(ids: string[]): void {
    const ok = this.allowed(ids, true).filter(
      (id) => this.byId.get(id)?.status !== "done",
    );
    if (!ok.length) return;
    const changes = this.withDates(ok.map((id) => ({ id, status: "done" })));
    const done = () => {
      ok.forEach((id) => this.picked.delete(id));
      if (!this.choices.done) ok.forEach((id) => this.flyToRing(id));
      this.apply(changes);
      this.relayout();
    };
    this.save(changes, `${tasksSaid(ok.length)} finished`);
    if (this.loop.still) return done();
    ok.forEach((id, i) => {
      const wait = Math.min(i * 60, 400);
      setTimeout(() => {
        const card = this.cards.get(id);
        if (!card) return;
        card.el.classList.add("ticking");
        const r = card.el.getBoundingClientRect();
        const color = this.colorOf(this.byId.get(id)?.labels[0]);
        burst(this.loop, this.air, r.left + 16, r.top + 14, color);
      }, wait);
    });
    this.hold();
    setTimeout(
      () => {
        done();
        this.release();
      },
      360 + Math.min(ok.length * 60, 400),
    );
  }

  private flyToRing(id: string): void {
    const card = this.cards.get(id);
    const task = this.byId.get(id);
    const box = task && this.boxes.get(this.boxId(this.keyOf(task)));
    const ring = box && one(box.el, ".prog").getBoundingClientRect();
    if (!card || !ring?.width || this.loop.still) return;
    const from = card.el.getBoundingClientRect();
    const ghost = this.ghostOf(card, from);
    ghost.thing.k = 150;
    ghost.thing.rest = () => ghost.el.remove();
    ghost.thing.to({
      x: ring.left - from.width / 2 + 8,
      y: ring.top - from.height / 2 + 8,
      s: 0.05,
      o: 0.2,
    });
  }

  letPickedGo(): void {
    this.picked.clear();
  }

  setDraft(draft: Draft | null): void {
    if (!draft && !this.draft) return;
    const { draft: was, hot } = this;
    this.draft = draft && {
      ...draft,
      id: DRAFT_ID,
      status: "todo",
      order: -Infinity,
      after: [],
      rest: [],
      completedAt: null,
      subs: 0,
      subsDone: 0,
      refused: null,
      locked: null,
    };
    this.index();
    this.hot =
      this.draft &&
      (this.view?.hotOf(this.draft) ?? boxOf(this.draft, this.divide));
    this.relayout({ from: () => this.fromBar() });
    const day = (one: Draft | null) => one && dateOf(one);
    const elsewhere = hot !== this.hot || day(was) !== day(draft);
    if (draft && (!was || elsewhere)) this.reveal(DRAFT_ID);
  }

  /** Where a card typed in the bar comes from. */
  private fromBar(): Partial<Pose> {
    const bar = document
      .querySelector(".omni-box input")
      ?.getBoundingClientRect();
    if (!bar?.width) return { s: 0.7, o: 0 };
    return { ...this.toWorld(bar.left, bar.top), s: 0.7, o: 0.2 };
  }

  // ── Names and colours ───────────────────────────────────────────────────

  /** Days from today. */
  away(day: string): number {
    return Math.round((noon(day) - noon(this.data.today)) / DAY);
  }

  /** The day this many days from today. */
  dayAt(n: number): string {
    const date = new Date(noon(this.data.today) + n * DAY);
    return date.toISOString().slice(0, 10);
  }

  dayName(day: string, long = false): string {
    const n = this.away(day);
    const date = new Date(noon(day));
    if (n === 0) return "Today";
    if (n === 1) return long ? "Tomorrow" : "Tmrw";
    if (n > 1 && n < 7) return WEEKDAYS[date.getUTCDay()];
    return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
  }

  /** The day it goes by, as a card writes it: when it is due, else until when or from when it is worked on. */
  dueName(task: MapTask): string {
    const date = dateOf(task);
    if (!date) return "";
    const time = hourIn(date);
    const day = this.dayName(date) + (time ? ` ${time}` : "");
    if (task.due) return day;
    const how = task.end ? "until" : "from";
    return `${how} ${day.replace(/^To/, "to").replace(/^Tm/, "tm")}`;
  }

  /** It waits under today: it is on today's list, or late. */
  isNow(task: MapTask): boolean {
    const { today } = this.data;
    return isOn(task, today) || isLate(task, today);
  }

  /** What the boxes on the page are now. */
  get divide(): Divide {
    return this.view?.divide ?? this.choices.divide;
  }

  colorOf(label: string | undefined): string {
    const tag = label && this.tags.get(label);
    return tag ? paint(tag.color) : "var(--faint)";
  }

  tagName(label: string | undefined): string {
    const none = this.data.layout.lanes?.length ? "Everything else" : "To sort";
    return (label && this.tags.get(label)?.name) || none;
  }

  boxName(key: string): string {
    const own = this.view?.own(key);
    if (own) return own.name;
    if (this.divide === "step") return STEP_NAMES[key];
    if (this.divide === "prio") return PRIORITY_NAMES[key];
    return this.tagName(key);
  }

  boxColor(key: string): string {
    const own = this.view?.own(key);
    if (own) return own.color;
    if (this.divide === "step") return STEP_COLORS[key];
    if (this.divide === "prio") return `var(--prio-${key})`;
    return this.colorOf(key);
  }

  keyOf(task: MapTask): string {
    return this.view?.boxOf(task) ?? boxOf(task, this.divide);
  }

  /** One name per box and way to divide, for what is kept about it. */
  boxId(key: string): string {
    return this.view?.own(key)?.id ?? `${this.divide}:${key}`;
  }

  // ── What goes in each box ───────────────────────────────────────────────

  shows(task: MapTask): boolean {
    return task.status !== "done" || this.choices.done;
  }

  tagRank(task: MapTask): number {
    const i = this.keys.indexOf(task.labels[0] ?? TO_SORT);
    return i < 0 ? this.keys.length : i;
  }

  /** The tags in the order of their boxes, whatever the page is divided by. */
  private keys: string[] = [];

  private sortKeys(): void {
    const open = new Map<string, number>();
    const all = new Set<string>();
    for (const task of this.byId.values()) {
      const key = task.labels[0] ?? TO_SORT;
      all.add(key);
      if (task.status !== "done") open.set(key, (open.get(key) ?? 0) + 1);
    }
    for (const id of this.seen) {
      if (id.startsWith("tag:") && this.isBox(id.slice(4)))
        all.add(id.slice(4));
    }
    // What is on the page keeps its place when the counts change.
    const placed = this.keys.filter((key) => !this.order.includes(key));
    const keys = boxOrder(all, [...this.order, ...placed], open);
    // The rest comes last, until somebody puts it elsewhere.
    const last = !this.order.includes(TO_SORT) && all.has(TO_SORT);
    this.keys = last
      ? [...keys.filter((key) => key !== TO_SORT), TO_SORT]
      : keys;
  }

  private isBox(key: string): boolean {
    return key === TO_SORT || this.tags.has(key);
  }

  /**
   * The cards of a box, top to bottom, the ones in the hand already where they
   * would land. `really`: without them, which is what the hand is measured by.
   */
  idsIn(key: string, really = false): string[] {
    const held = this.drag?.kind === "cards" ? this.drag.held : null;
    const over = !really && held && this.over && "box" in this.over;
    const list = [...this.byId.values()].filter(
      (t) =>
        this.shows(t) &&
        this.keyOf(t) === key &&
        !((really || over) && held?.has(t.id)),
    );
    const byTag = this.divide === "tag";
    list.sort(
      (a, b) =>
        Number(a.status === "done") - Number(b.status === "done") ||
        (byTag ? 0 : this.tagRank(a) - this.tagRank(b)) ||
        a.order - b.order ||
        0,
    );
    const ids = list.map((t) => t.id);
    if (!over || !("box" in this.over!) || this.over.box !== key) return ids;

    const { index } = this.over;
    if (byTag) {
      ids.splice(clamp(index, 0, ids.length), 0, ...held!);
      return ids;
    }
    for (const id of held!) {
      // Split by tag inside, so the card goes to its own tag's part, at the height of the hand when the hand is there.
      const mine = this.tagRank(this.byId.get(id)!);
      const rank = (o: string) => this.tagRank(this.byId.get(o)!);
      const first = ids.findIndex((o) => rank(o) >= mine);
      const next = ids.findIndex((o) => rank(o) > mine);
      const from = first < 0 ? ids.length : first;
      const to = next < 0 ? ids.length : next;
      ids.splice(clamp(index, from, Math.max(from, to)), 0, id);
    }
    return ids;
  }

  readonly runOf = (id: string) => this.byId.get(id)?.labels[0] ?? TO_SORT;

  boxList(): Box[] {
    const { divide } = this;
    const { done } = this.choices;
    const keys =
      divide === "tag" ? this.keys : divide === "step" ? STEPS : PRIORITIES;
    const list = keys.map((key) => ({
      key,
      ids: this.idsIn(key),
      folded:
        this.folded.has(`${divide}:${key}`) ||
        (divide === "step" && key === "done" && !done),
      runOf: divide === "tag" ? null : this.runOf,
    }));
    if (divide !== "tag") return list;
    for (const box of list) if (box.ids.length) this.seen.add(`tag:${box.key}`);
    return list.filter(
      (box) =>
        box.ids.length ||
        // "To sort" is no tag: it goes when it is empty, and comes back while something could be put in it.
        (box.key !== TO_SORT && this.seen.has(`tag:${box.key}`)) ||
        this.drag?.keeps.includes(box.key),
    );
  }

  readonly measure = (id: string, width: number, size: CardSize) => {
    const task = this.byId.get(id);
    return task ? this.letters.card(task, this.dueName(task), width, size) : 28;
  };

  // ── Where everything goes ───────────────────────────────────────────────

  /** Plan again from the order given, and no other: a box is being put somewhere. */
  replanStrictly(): void {
    this.sortKeys();
    const { clientWidth: W, clientHeight: H } = this.places.scroller;
    const list = this.boxList();
    this.plan = planBoxes(
      list,
      W,
      H,
      this.choices.size,
      this.measure,
      null,
      true,
    );
    this.planned = this.signature(list, W, H);
  }

  /** Another part of the project comes: no box stays for having been here. */
  startOver(): void {
    this.places.scroller.scrollTop = 0;
    this.picked.clear();
    this.seen.clear();
    this.keys = [];
    this.focus = null;
    this.plan = null;
  }

  /** The next layout is planned from nothing. */
  forgetPlan(): void {
    this.plan = null;
  }

  private signature(list: Box[], W: number, H: number): string {
    const { divide } = this;
    const { size, done } = this.choices;
    const boxes = list.map((b) => b.key + (b.folded ? "-" : "")).join();
    return [W, H, divide, size, done, boxes].join("|");
  }

  /** How it stands now, for the next plan to stay close to. */
  private standing(): Pick<Plan, "n" | "size" | "at"> | null {
    if (!this.plan || this.focus !== null) return null;
    const { n, size } = this.plan;
    return { n, size, at: this.at.boxes };
  }

  private place(): Placement {
    const { clientWidth: W, clientHeight: H } = this.places.scroller;
    const list = this.boxList();
    const { size } = this.choices;
    if (this.focus !== null && !list.some((b) => b.key === this.focus)) {
      this.focus = null;
    }
    if (this.focus !== null) {
      return placeFocus(this.focus, list, W, H, size, this.measure);
    }
    const signature = this.signature(list, W, H);
    const plan = () => {
      this.planned = signature;
      return planBoxes(list, W, H, size, this.measure, this.standing());
    };
    // Under a hand, or under somebody typing, the boxes keep their columns.
    const busy = Boolean(this.drag || this.draft);
    const settings = (s: string) => s.slice(0, s.lastIndexOf("|"));
    const stale = busy
      ? settings(signature) !== settings(this.planned)
      : signature !== this.planned;
    if (!this.plan || stale) this.plan = plan();
    let at = placeBoxes(this.plan, list, W, H, this.measure);
    if (!busy && this.plan.fits && at.used > H + 70) {
      this.plan = plan();
      at = placeBoxes(this.plan, list, W, H, this.measure);
    }
    return at;
  }

  relayout(options: LayOptions = {}): void {
    if (!this.places.scroller.clientWidth) return;
    this.sortKeys();
    if (this.view) return this.view.lay(options);
    this.at = this.place();
    this.draw(this.boxList(), `world z${this.at.size}`, options);
  }

  /** Everything to where `at` says it goes. */
  draw(boxes: Box[], className: string, options: LayOptions): void {
    const { world } = this.places;
    world.className = className;
    world.style.height = `${this.at.height}px`;
    this.drawBoxes(boxes, options.snap);
    this.drawRuns(options.snap);
    this.drawCards(options);
    this.around.forEach((draw) => draw());
  }

  /** The same cards another way. They travel from where they are to where that view has them. */
  look(view: View | null, only: string | null = null): void {
    if (view === this.view || this.drag) return;
    this.view?.leave();
    if (!this.view) this.mapAt = this.at;
    else if (!view && this.mapAt) this.at = this.mapAt;
    this.view = view;
    this.lens = null;
    this.focus = only;
    if (only !== null) this.plan = null;
    this.places.scroller.scrollTop = 0;
    view?.enter();
    this.hot =
      this.draft && (view?.hotOf(this.draft) ?? boxOf(this.draft, this.divide));
    this.relayout({
      wait: view
        ? (_t, r) => clamp(r.x * 0.14 + r.y * 0.16, 0, 300)
        : (_t, _r, i) => Math.min(260, i * 2.2),
    });
  }

  private drawBoxes(boxes: Box[], snap?: boolean): void {
    const seen = new Set<string>();
    for (const list of boxes) {
      const { key } = list;
      const r = this.at.boxes[key];
      if (!r) continue;
      const id = this.boxId(key);
      seen.add(id);
      let box = this.boxes.get(id);
      if (!box) {
        box = this.makeBox(r);
        this.boxes.set(id, box);
      }
      box.leaving = false;
      box.key = box.el.dataset.box = key;
      this.dressBox(box, list, r);
      const inHand =
        this.drag?.kind === "box" && box.el.classList.contains("lifted");
      if (!inHand) {
        box.to({ x: r.x, y: r.y, w: r.w, h: r.h, s: 1, o: 1 }, { snap });
      }
    }
    for (const [id, box] of this.boxes) {
      if (seen.has(id) || box.leaving) continue;
      box.leaving = true;
      box.rest = () => {
        box.rest = null;
        if (!box.leaving) return;
        box.el.remove();
        this.boxes.delete(id);
      };
      box.to({ o: 0, s: 0.94 });
    }
  }

  private makeBox(r: BoxRect): BoxThing {
    const el = make(
      "zone",
      `<div class="zh"><span class="fill"></span><span class="nm"></span><span class="n"></span><span class="sp"></span>` +
        `<button type="button" class="fold">${ICON.fold}</button><button type="button" class="wide">${ICON.wide}</button>` +
        `<svg class="prog" viewBox="0 0 24 24" role="img"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="9" pathLength="100"/></svg></div>`,
    );
    this.places.world.append(el);
    const from = { x: r.x + r.w * 0.06, y: r.y + r.h * 0.06 };
    const pose = { ...from, w: r.w * 0.88, h: r.h * 0.88, o: 0 };
    return new BoxThing(this.loop, el, pose, { k: 190, c: 24 });
  }

  private dressBox(box: BoxThing, { key, ids }: Box, r: BoxRect): void {
    const { el } = box;
    const { divide } = this;
    const name = this.boxName(key);
    const alone = this.focus === key;
    const over = this.over && "box" in this.over && this.over.box === key;
    const cool = this.lens !== null || (this.hot !== null && this.hot !== key);
    el.style.setProperty("--tc", this.boxColor(key));
    const { classList: cl } = el;
    const own = this.view?.own(key);
    cl.toggle("plain", own?.plain ?? (divide === "tag" && key === TO_SORT));
    cl.toggle("folded", r.folded);
    cl.toggle("focus", alone);
    cl.toggle("over", Boolean(over));
    cl.toggle("hot", this.hot === key);
    cl.toggle("cool", cool);

    one(el, ".zh").style.height = `${r.head}px`;
    const nm = one(el, ".nm");
    nm.style.fontSize = `${r.font}px`;
    // While two are being joined the hand writes here.
    if (!nm.dataset.said) write(nm, name);

    const all = this.tasks.filter((t) => this.keyOf(t) === key);
    const done = all.filter((t) => t.status === "done").length;
    const open = ids.filter((id) => this.byId.get(id)?.status !== "done");
    const n = one(el, ".n");
    if (write(n, String(key === "done" ? done : open.length))) {
      n.classList.remove("bump");
      void n.offsetWidth;
      n.classList.add("bump");
    }
    const ring = one<SVGElement>(el, ".prog");
    const part = all.length ? (done / all.length) * 100 : 0;
    (ring.lastElementChild as SVGElement).style.strokeDashoffset = String(
      100 - part,
    );
    ring.style.display = divide === "step" ? "none" : "";
    ring.setAttribute("aria-label", `${done} of ${all.length} done`);

    const fold = one(el, ".fold");
    label(fold, r.folded ? `Unfold ${name}` : `Fold ${name}`);
    const wide = one(el, ".wide");
    if (wide.dataset.on !== String(alone)) {
      wide.dataset.on = String(alone);
      wide.innerHTML = alone ? ICON.back : ICON.wide;
    }
    label(wide, alone ? "Back to all of them (Esc)" : `Only ${name}`);
  }

  /** The names of the tags inside a step or a priority. */
  private drawRuns(snap?: boolean): void {
    const seen = new Set<string>();
    for (const [id, r] of Object.entries(this.at.runs)) {
      const key = this.boxId(id);
      seen.add(key);
      const pose = { x: r.x, y: r.y, w: r.w, h: r.h };
      let run = this.runs.get(key);
      if (!run) {
        const el = make("run");
        this.places.world.append(el);
        run = new Thing(this.loop, el, { ...pose, o: 0 });
        this.runs.set(key, run);
      }
      run.el.style.setProperty("--tc", this.colorOf(r.run));
      write(run.el, this.tagName(r.run));
      run.to({ ...pose, o: this.lens !== null ? 0.3 : 1 }, { snap });
    }
    for (const [key, run] of this.runs) {
      if (seen.has(key)) continue;
      this.drop(run);
      this.runs.delete(key);
    }
  }

  private drawCards({ from, wait, snap }: LayOptions): void {
    let i = 0;
    for (const task of this.byId.values()) {
      const r = this.at.cards[task.id];
      let card = this.cards.get(task.id);
      if (!r) {
        if (card) {
          this.drop(card);
          this.cards.delete(task.id);
        }
        continue;
      }
      if (!card) {
        const el = make("mc");
        el.dataset.id = task.id;
        el.tabIndex = -1;
        el.setAttribute("role", "button");
        this.places.world.append(el);
        const start = from?.(task, r) ?? { y: r.y + 14, o: 0 };
        const pose = { x: r.x, y: r.y, w: r.w, h: r.h, ...start };
        // Not all with the same weight, or a hundred of them move like one sheet.
        const k = 210 + ((this.cards.size * 37) % 60);
        card = new CardThing(this.loop, el, pose, { k, c: 24 });
        this.cards.set(task.id, card);
      }
      this.dressCard(card, task);
      const inHand = this.drag?.held.has(task.id);
      // These are moved by the hand itself.
      if (inHand && this.drag?.kind !== "cards") continue;
      card.to(
        { x: r.x, y: r.y, w: r.w, h: r.h, s: 1, o: r.hidden ? 0 : 1 },
        {
          snap: snap || inHand || card.flying,
          wait: wait?.(task, r, i),
        },
      );
      i++;
    }
    for (const [id, card] of this.cards) {
      if (this.byId.has(id)) continue;
      this.drop(card);
      this.cards.delete(id);
    }
  }

  drop(thing: Thing<HTMLElement | SVGElement>): void {
    thing.el.remove();
    this.loop.live.delete(thing);
  }

  private dressCard(card: CardThing, task: MapTask): void {
    const { el } = card;
    const { size } = this.at;
    const color = this.colorOf(task.labels[0]);
    const { title, status, due, start, end, labels, subs, subsDone } = task;
    const others = labels.map((id) => this.tagName(id) + this.colorOf(id));
    const { today } = this.data;
    const dates = [due, start, end, task.completedAt, today];
    const said = [title, status, ...dates, subs, subsDone, ...others];
    const drawn = [this.view?.name, size, ...said].join("|");
    if (card.drawn !== drawn) {
      card.drawn = drawn;
      el.innerHTML = this.cardHtml(task, size);
      el.style.setProperty("--tc", color);
      const date = this.dueName(task);
      const day = date && `, ${due ? "due " : ""}${date}`;
      el.setAttribute(
        "aria-label",
        `${title}. ${this.tagName(labels[0])}, ${STEP_NAMES[status]}${day}`,
      );
    }
    const lit = this.lens !== null && this.inLens(task);
    const { classList: cl } = el;
    for (const p of PRIORITIES) cl.toggle(`p-${p}`, task.priority === p);
    cl.toggle("doing", status === "doing");
    cl.toggle("done", status === "done");
    cl.toggle("ticking", cl.contains("ticking") && status !== "done");
    cl.toggle("sel", this.picked.has(task.id));
    cl.toggle(
      "slot",
      card.flying ||
        (this.drag?.kind === "cards" && this.drag.held.has(task.id)),
    );
    cl.toggle("phantom", task.id === DRAFT_ID);
    cl.toggle("fixed", Boolean(task.refused));
    cl.toggle("dim", this.lens !== null && !lit);
    cl.toggle("lit", lit);
  }

  private inLens(task: MapTask): boolean {
    if (task.status === "done") return false;
    return this.lens === 0
      ? this.isNow(task)
      : isOn(task, this.dayAt(this.lens!));
  }

  private cardHtml(task: MapTask, size: CardSize): string {
    const { subs, subsDone, status, title } = task;
    let meta = "";
    if (dateOf(task)) {
      const { today } = this.data;
      const now = dayIn(dateOf(task)) === today || isOn(task, today);
      const open = status !== "done";
      const how = !open ? "" : isLate(task, today) ? "late" : now ? "now" : "";
      meta += `<span class="due ${how}">${this.dueName(task)}</span>`;
    }
    for (const id of task.labels.slice(1, size === 2 ? 9 : 4)) {
      const name = esc(this.tagName(id));
      const color = `style="--ac:${this.colorOf(id)}"`;
      meta +=
        size === 2
          ? `<span class="also" ${color}>${name}</span>`
          : `<span class="also dot" title="${name}" ${color}></span>`;
    }
    if (subs) {
      const part = subsDone / subs;
      if (size !== 1) {
        meta += `<span class="subs"><i style="transform:scaleX(${part})"></i></span>`;
      }
      if (size) meta += `<span>${subsDone}/${subs}</span>`;
    }
    const words = esc(title);
    const doing = status === "doing";
    const start = doing ? "Put it down" : "Start it (D)";
    return (
      `<div class="mc-in"><button type="button" class="tick" tabindex="-1" aria-label="${status === "done" ? "Not finished" : "Finish"}: ${words}">${ICON.check}</button>` +
      `<span class="t">${words || "&nbsp;"}</span>${meta ? `<span class="m">${meta}</span>` : ""}</div>` +
      `<span class="acts"><button type="button" tabindex="-1" data-a="step" title="${start}" aria-label="${start}">${doing ? ICON.pause : ICON.play}</button>` +
      `<button type="button" tabindex="-1" data-a="day" title="Pick a day (T is today)" aria-label="Pick a day">${ICON.day}</button></span>` +
      (this.view?.onCard(task) ?? "")
    );
  }

  // ── Small things the others share ───────────────────────────────────────

  /** From the page to the window, and back. */
  toView(x: number, y: number): Point {
    const { scroller } = this.places;
    const r = scroller.getBoundingClientRect();
    const { scrollLeft, scrollTop } = scroller;
    return { x: x + r.left - scrollLeft, y: y + r.top - scrollTop };
  }

  toWorld(x: number, y: number): Point {
    const { scroller } = this.places;
    const r = scroller.getBoundingClientRect();
    const { scrollLeft, scrollTop } = scroller;
    return { x: x - r.left + scrollLeft, y: y - r.top + scrollTop };
  }

  /** Lights up for a moment: it was put here. */
  land(id: string): void {
    const el = this.cards.get(id)?.el;
    if (!el) return;
    el.classList.remove("land");
    void el.offsetWidth;
    el.classList.add("land");
    setTimeout(() => el.classList.remove("land"), 1300);
  }

  reveal(id: string): void {
    this.view?.reveal(id);
    const r = this.at.cards[id];
    const { scroller } = this.places;
    if (!r) return;
    const { scrollTop: top, clientHeight: H } = scroller;
    const under = top + (this.view?.cover ?? 0);
    if (r.y >= under && r.y + r.h <= top + H) return;
    const behavior = this.loop.still ? "auto" : "smooth";
    scroller.scrollTo({ top: r.y - 90, behavior });
  }

  /** The page goes along when something is held at its edge. */
  scrollAtEdges(drag: Drag): void {
    const { scroller } = this.places;
    const { clientWidth, clientHeight, scrollLeft, scrollTop } = scroller;
    const r = scroller.getBoundingClientRect();
    const edge = 46;
    const by = (at: number, low: number, high: number) => {
      const past = at < low + edge ? at - low - edge : at - high + edge;
      return at < low + edge || past > 0 ? clamp(past / 4, -16, 16) : 0;
    };
    if (this.at.width > clientWidth + 1) {
      scroller.scrollLeft += by(drag.x, r.left, r.left + clientWidth);
    }
    // Under the page are the days: held over those, it stays.
    if (this.at.height > clientHeight + 1 && drag.y < r.bottom) {
      scroller.scrollTop += by(drag.y, r.top, r.bottom);
    }
    const moved =
      scroller.scrollLeft !== scrollLeft || scroller.scrollTop !== scrollTop;
    if (moved) drag.move(drag.x, drag.y);
  }

  /** A copy of a card in the air, where the page's edges do not cut it. */
  ghostOf(card: CardThing, r: DOMRect) {
    const copy = card.el.cloneNode(true) as HTMLElement;
    copy.classList.remove(
      ..."slot sel peek wide left land dim lit on".split(" "),
    );
    copy.classList.add("ghost");
    copy.removeAttribute("data-id");
    copy.removeAttribute("role");
    copy.setAttribute("aria-hidden", "true");
    const el = make(`world z${this.at.size}`);
    el.append(copy);
    this.air.append(el);
    const pose = { x: r.left, y: r.top, w: r.width, h: r.height };
    const thing = new Thing(this.loop, copy, pose, { k: 520, c: 36 });
    return { el, copy, thing };
  }

  focusOn(key: string | null): void {
    if (this.view) return;
    this.focus = this.focus === key ? null : key;
    this.plan = null;
    this.places.scroller.scrollTop = 0;
    this.relayout({ wait: (_t, _r, i) => Math.min(240, i * 2) });
  }

  fold(key: string): void {
    const { divide, done } = this.choices;
    if (divide === "step" && key === "done") {
      this.host.choose({ done: !done });
      return;
    }
    const id = this.boxId(key);
    const folded = new Set(this.folded);
    if (!folded.delete(id)) folded.add(id);
    this.arrange({ folded });
    this.relayout();
  }

  /** Keep how the boxes stand. */
  arrange({
    order = this.order,
    folded = this.folded,
  }: {
    order?: string[];
    folded?: Set<string>;
  }): void {
    const { layout } = this.data;
    const before = { ...layout, order: this.order, folded: [...this.folded] };
    this.order = order;
    this.folded = folded;
    this.host.arrange({ ...layout, order, folded: [...folded] }, before);
  }

  /** The boxes as they stand, then the arranged ones that are not on the page now. */
  orderWith(keys: string[]): string[] {
    return [...keys, ...this.order.filter((k) => !keys.includes(k))];
  }

  get boxKeys(): string[] {
    return [...this.keys];
  }

  choose(next: Choices): void {
    const was = this.choices;
    this.choices = next;
    if (was.divide !== next.divide || was.lanes !== next.lanes) {
      this.focus = null;
      this.places.scroller.scrollTop = 0;
      this.hot =
        this.draft &&
        (this.view?.hotOf(this.draft) ?? boxOf(this.draft, next.divide));
      const wait = (_: MapTask, r: CardRect) =>
        clamp(r.x * 0.12 + r.y * 0.22, 0, 340);
      return this.relayout({ wait });
    }
    const wait = (t: MapTask, _: CardRect, i: number) =>
      t.status === "done" ? Math.min(400, i * 3) : 0;
    this.relayout(was.done !== next.done ? { wait } : {});
  }
}

export const NEW_TAG_COLOR = "oklch(0.58 0.06 265)";

/** The box of a tag that is being made. */
export const newTagKey = (name: string) => `new:${name}`;

const same = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

/** Only when it says something else. True when it did. */
export function write(el: HTMLElement, text: string): boolean {
  if (el.textContent === text) return false;
  el.textContent = text;
  return true;
}

function label(el: HTMLElement, text: string): void {
  if (el.title === text) return;
  el.title = text;
  el.setAttribute("aria-label", text);
}
