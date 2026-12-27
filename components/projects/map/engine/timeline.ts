// The timeline: a line for every task, its name at the left and its bar on the
// right, in lanes by tag, step or priority, by what is linked, or in none.
//
// A bar is the days a task is worked on. The day it is due is a flag beside it,
// in timeline-flags.ts, and neither moves the other. One with only a due date
// is a diamond on that day. What has no day at all waits in a list beside it.
//
// This file says where everything goes and which days show. The names are in
// timeline-names.ts, what a hand does in timeline-hand.ts, the links in
// timeline-arrows.ts and the strip of busy days under it in timeline-strip.ts.

import {
  daysIn,
  daysToFit,
  groupsByArrow,
  laneFlow,
  lineOrder,
  linksOf,
  pushed,
  rowsOf,
  type Link,
  type Span,
} from "@/lib/project-timeline";
import { PRIORITIES, STEPS, type CardChange } from "@/lib/project-map";
import {
  barOf,
  daysLate,
  isLate,
  onDay,
  type BarDays,
} from "@/lib/task-dates";
import type { Box, CardRect, Placement, Rect } from "@/lib/project-map-layout";
import { esc, make, one } from "./dom";
import { clamp } from "./spring";
import {
  alongSaid,
  MONTHS,
  WEEKDAYS,
  write,
  type LayOptions,
  type OwnBox,
  type Press,
  DRAFT_ID,
  type Stage,
  type View,
} from "./stage";
import { around, Tip } from "./tip";
import { Arrows } from "./timeline-arrows";
import { Flags } from "./timeline-flags";
import { TimelineHand } from "./timeline-hand";
import { BAR, Names, type Row } from "./timeline-names";
import { Strip } from "./timeline-strip";
import type { MapTask } from "./types";

/** The lane of the cards that have no day. */
export const NO_DAYS = "no days";
/** Height of the line of days. */
export const HEAD = 46;
/** A day is never narrower or wider than this, in pixels. */
const DAY_MIN = 7;
const DAY_MAX = 150;
/** One press of a button brings the days this much closer. */
const CLOSER = 1.5;
/** The line with a lane's name, and all there is of a folded one. */
const LANE_HEAD = 31;
/** On a wide page a lane's name stands at the left of its tasks, this wide, and takes no line of its own. */
const SIDE = 132;
/** Over and under the tasks of such a lane. */
const SIDE_PAD = 4;
/** Between two lanes. */
const BETWEEN = 6;
/** The list of what has no days: how wide, and its lines. */
const TRAY_W = 310;
const TRAY_LINE = 30;
const TRAY_TWO = 44;
const TRAY_NAME = 24;
/** As far back and ahead as it goes. */
const PAST = -366;
const AHEAD = 732;

/** A bar on the page: its days, and whether it began before the first one that shows. */
export type Bar = Span & { cut: boolean };

const TRAY: OwnBox = {
  id: "days:none",
  name: "No days yet",
  color: "var(--faint)",
  plain: true,
};
/** The one lane there is when there are no lanes. */
const ALL: OwnBox = {
  id: "days:all",
  name: "",
  color: "var(--faint)",
  plain: true,
};

const CORNER =
  '<div class="tt-corner"><span class="mo"></span><span class="tt-nav" role="group" aria-label="Days that show">' +
  '<button type="button" data-go="back" title="Earlier days" aria-label="Earlier days">‹</button>' +
  '<button type="button" data-go="today" title="Go to today">Today</button>' +
  '<button type="button" data-go="on" title="Later days" aria-label="Later days">›</button>' +
  '<i></i><button type="button" data-go="out" title="Farther (⌘ and scroll)" aria-label="Farther">−</button>' +
  '<button type="button" data-go="in" title="Closer (⌘ and scroll)" aria-label="Closer">+</button>' +
  '<button type="button" data-go="fit" title="All that is planned">Fit</button></span></div>';

export const daysSaid = (n: number) => (n === 1 ? "1 day" : `${n} days`);

export class Timeline implements View {
  readonly name = "timeline";
  readonly lasso = true;
  readonly cover = HEAD;
  readonly tip: Tip;
  readonly arrows: Arrows;
  readonly flags: Flags;
  readonly names: Names;
  private readonly hand: TimelineHand;
  private readonly strip: Strip;
  private off = new AbortController();

  /** The first day that shows, as days from today with its part, and how wide a day is. */
  from = -4;
  dayW = 0;
  /** The days there are. */
  low = -12;
  high = 49;
  bars = new Map<string, Bar>();
  /** Which line comes before which. It stands still while something is in the hand. */
  private rank = new Map<string, number>();
  private groups = new Map<string, string>();
  private width = 0;
  private headed = "";
  private gliding: object | null = null;
  /** Only these stay bright. */
  private lit: ReadonlySet<string> | null = null;
  private pointed: string | null = null;
  /** The bar a finger tapped. */
  private near: string | null = null;

  private readonly head = make(
    "tt",
    `<div class="tt-in"></div>${CORNER}<span class="tt-at"></span>`,
  );
  private readonly grid = make("tg", '<div class="tt-in"></div>');
  private readonly now = make("nowl");
  private readonly projectDue = make("pdue");
  private readonly guide = make("guide");
  private readonly empty = make(
    "no-bars",
    "Nothing here has a day yet. Drag a task here from the list, or press Map to see them all in boxes.",
    "p",
  );

  constructor(readonly stage: Stage) {
    this.tip = new Tip(stage.air);
    this.arrows = new Arrows(this);
    this.flags = new Flags(this);
    this.names = new Names(this);
    this.hand = new TimelineHand(this);
    this.strip = new Strip(this);
  }

  // ── Days and pixels ─────────────────────────────────────────────────────

  private get scroller(): HTMLElement {
    return this.stage.places.scroller;
  }

  get few(): boolean {
    return this.scroller.clientWidth < 760;
  }

  /** Where the days begin, right of the names. */
  get left(): number {
    const { clientWidth } = this.scroller;
    if (this.few) return 138;
    return Math.round(clamp(clientWidth * 0.25, 250, 380)) + this.side;
  }

  /** How wide the names of the lanes are, when they stand beside their tasks. */
  get side(): number {
    return this.divided && !this.few ? SIDE : 0;
  }

  /** The list of what has no days is on the page. With nothing planned it is all there is. */
  get listed(): boolean {
    return (this.stage.choices.tray && this.waiting) || this.bare;
  }
  private bare = false;
  /** Something has no day, or could be dropped back there. */
  private waiting = false;

  /** Where the days end: at the list beside them, when that is open. On a phone it stands under them. */
  get right(): number {
    const { clientWidth } = this.scroller;
    return this.listed && !this.few ? clientWidth - TRAY_W - BETWEEN : clientWidth;
  }

  /** How many days show. */
  get showing(): number {
    return (this.right - this.left) / this.dayW;
  }

  x(day: number): number {
    return this.left + (day - this.from) * this.dayW;
  }

  dayAtX(x: number): number {
    return this.from + (x - this.left) / this.dayW;
  }

  private date(n: number): Date {
    return new Date(`${this.stage.dayAt(n)}T12:00Z`);
  }

  dayName(n: number): string {
    if (n === 0) return "Today";
    const date = this.date(n);
    return `${WEEKDAYS[date.getUTCDay()]} ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
  }

  spanName({ a, b }: Span): string {
    return a === b
      ? this.dayName(a)
      : `${this.dayName(a)} to ${this.dayName(b)}`;
  }

  // ── What the cards say ──────────────────────────────────────────────────

  /** From when to when. In the hand it is where the hand says. */
  spanOf(task: MapTask): Span | null {
    const held = this.hand.spans?.get(task.id);
    return held !== undefined ? held : this.savedSpan(task);
  }

  savedSpan(task: MapTask): Span | null {
    const { stage } = this;
    const bar = barOf(task, stage.data.today);
    return bar && { a: stage.away(bar.first), b: stage.away(bar.last) };
  }

  kindOf(task: MapTask): BarDays["kind"] | null {
    return barOf(task, this.stage.data.today)?.kind ?? null;
  }

  private linked: { tasks: MapTask[]; links: Link[] } | null = null;

  get links(): Link[] {
    const { tasks } = this.stage;
    if (this.linked?.tasks !== tasks) {
      this.linked = { tasks, links: linksOf(tasks) };
    }
    return this.linked.links;
  }

  /** What these push along. A finished task holds nobody back, one that was started stays where it is, a due date is nobody's to push, and nothing moves that this person may not move. */
  pushedBy(
    moved: string[],
    to: ReadonlyMap<string, Span | null>,
    links = this.links,
  ): Map<string, Span> {
    const { stage } = this;
    const spans = new Map<string, Span>();
    for (const task of stage.tasks) {
      const span = to.has(task.id) ? to.get(task.id) : this.savedSpan(task);
      if (span) spans.set(task.id, span);
    }
    const counts = links.filter(([before, then]) => {
      const next = stage.byId.get(then);
      return (
        stage.byId.get(before)?.status !== "done" &&
        next &&
        next.status !== "done" &&
        this.kindOf(next) !== "running" &&
        this.kindOf(next) !== "due" &&
        !next.refused
      );
    });
    return pushed(spans, counts, moved);
  }

  /** The save that gives a card these days. */
  toSpan(id: string, span: Span | null): CardChange {
    const { stage } = this;
    const task = stage.byId.get(id)!;
    if (!span) return { id, start: null, end: null, due: null };
    const start = onDay(stage.dayAt(span.a), task.start);
    const end = onDay(stage.dayAt(span.b), task.end);
    const kind = this.kindOf(task);
    // Only a day it is due: that is what moves, until it is stretched into days to work on it.
    if (kind === "due" && span.a === span.b) {
      return { id, due: onDay(stage.dayAt(span.a), task.due) };
    }
    // Its last day is today, or the day it was finished: not one somebody picked.
    const open = kind === "running" || kind === "done";
    if (open && span.b === this.savedSpan(task)!.b) return { id, start };
    if (kind === "plan" && span.a === span.b) {
      if (!task.end) return { id, start };
      if (!task.start) return { id, end };
    }
    return { id, start, end };
  }

  along(changes: CardChange[]): CardChange[] {
    const { stage } = this;
    const to = new Map(
      changes.map((change) => {
        const task = stage.byId.get(change.id)!;
        return [change.id, this.savedSpan({ ...task, ...change })];
      }),
    );
    const moved = this.pushedBy([...to.keys()], to);
    return [...moved].map(([id, span]) => this.toSpan(id, span));
  }

  /** Other tasks came: their days fill the page and their lanes find their own order. */
  startOver(): void {
    this.dayW = 0;
    this.flow = [];
  }

  // ── Coming and going ────────────────────────────────────────────────────

  enter(): void {
    const { stage } = this;
    const { signal } = (this.off = new AbortController());
    stage.places.world.append(
      this.grid,
      this.hand.slots,
      this.names.el,
      this.arrows.el,
      this.flags.el,
      this.now,
      this.projectDue,
      this.guide,
      this.empty,
      this.head,
    );
    this.strip.enter(signal);
    this.arrows.enter(signal);
    this.scroller.addEventListener("pointermove", this.point, { signal });
    this.scroller.addEventListener(
      "pointerleave",
      (e) => {
        // A finger leaves with every tap.
        if (e.pointerType !== "touch") this.leaveIt();
      },
      { signal },
    );
    document.addEventListener(
      "pointerdown",
      (e) => {
        const card = (e.target as Element).closest<HTMLElement>(".mc, .tn");
        if (card?.dataset.id !== this.near) this.letNearGo();
      },
      { signal },
    );
    stage.places.world.addEventListener("click", this.onGo, { signal });
    // Walked to with the keys, it talks until something else has the keys.
    document.addEventListener(
      "focusin",
      (e) => {
        if (!this.scroller.contains(e.target as Node)) this.leaveIt();
      },
      { signal },
    );
    stage.loop.after = () => this.drawOver();
    this.startOver();
  }

  leave(): void {
    const { stage } = this;
    this.off.abort();
    this.gliding = null;
    this.near = null;
    this.light(null);
    this.leaveIt();
    stage.loop.after = null;
    this.arrows.clear();
    this.flags.clear();
    this.names.clear();
    this.strip.leave();
    const { grid, now, projectDue, guide, head, empty } = this;
    for (const el of [grid, now, projectDue, guide, head, empty]) el.remove();
    this.hand.slots.remove();
  }

  /** What stands between and over the bars, as they are on this frame. */
  private drawOver(): void {
    this.names.draw();
    this.arrows.draw();
    this.flags.draw();
  }

  // ── Which lane ──────────────────────────────────────────────────────────

  private get byLink(): boolean {
    return this.stage.choices.lanes === "links";
  }

  /** No lanes: one list, by date. */
  private get flat(): boolean {
    return this.stage.choices.lanes === "none";
  }

  boxOf(task: MapTask): string | null {
    if (this.flat) return "";
    return this.byLink ? (this.groups.get(task.id) ?? "") : null;
  }

  own(key: string): OwnBox | null {
    if (key === NO_DAYS) return TRAY;
    if (this.flat && key === "") return ALL;
    if (!this.byLink) return null;
    const { stage } = this;
    const end = stage.byId.get(key);
    return {
      id: `arrow:${key}`,
      name: end ? `Up to: ${end.title}` : "Not linked",
      color: stage.colorOf(end?.labels[0]),
      plain: !end,
    };
  }

  hotOf(draft: MapTask): string {
    return this.savedSpan(draft) ? this.stage.keyOf(draft) : NO_DAYS;
  }

  // ── Where everything goes ───────────────────────────────────────────────

  lay(options: LayOptions): void {
    const { stage } = this;
    const { clientWidth: W, clientHeight: H } = this.scroller;
    const { left } = this;
    const { done } = stage.choices;
    const dated: { task: MapTask; span: Span }[] = [];
    const undated: MapTask[] = [];
    for (const task of stage.byId.values()) {
      if (task.status === "done" && !done) continue;
      const span = this.spanOf(task);
      if (span) dated.push({ task, span });
      else if (task.status !== "done") undated.push(task);
    }
    if (!stage.drag) {
      this.bare = !dated.length;
      this.waiting = undated.length > 0;
    }
    const { right } = this;
    if (!stage.drag) this.reach(dated);
    if (!this.dayW) Object.assign(this, this.fitted());
    // Narrower or wider, it shows as many days, from the same one on.
    else if (this.width && this.width !== right - left) {
      const dayW = (this.dayW * (right - left)) / this.width;
      this.dayW = clamp(dayW, DAY_MIN, DAY_MAX);
    }
    this.width = right - left;

    const boxes: Placement["boxes"] = {};
    const cards: Placement["cards"] = {};
    const list: Box[] = [];
    const rows = new Map<string, Row>();
    const place = (
      key: string,
      ids: string[],
      rect: Rect,
      folded = false,
    ): void => {
      list.push({ key, ids });
      const head = this.side && key !== NO_DAYS ? rect.h : LANE_HEAD;
      boxes[key] = { ...rect, k: 1, c: 0, head, font: 13.5, folded };
    };
    this.bars = new Map();
    const lanes = this.lanes(dated);
    if (!stage.drag) this.sortLines(lanes);
    let y = HEAD + 6;
    for (const [key, tasks] of lanes) {
      const folded = this.divided && stage.folded.has(stage.boxId(key));
      const top = y;
      if (this.side) y += folded ? LANE_HEAD : SIDE_PAD;
      else if (!this.flat) y += LANE_HEAD;
      if (folded) {
        this.layFolded(key, tasks, top, cards);
      } else {
        for (const { task, span } of tasks) {
          const { cut, ...r } = this.barAt(span);
          const h = this.names.heightOf(task);
          this.bars.set(task.id, { ...span, cut });
          rows.set(task.id, { y, h });
          cards[task.id] = { ...r, y: y + (h - BAR) / 2, h: BAR, box: key };
          y += h;
        }
        y += this.side ? SIDE_PAD : 4;
      }
      const ids = tasks.map(({ task }) => task.id);
      place(key, ids, { x: 0, y: top, w: right, h: y - top }, folded);
      y += BETWEEN;
    }
    if (!lanes.size) y += 92;
    this.names.rows = rows;

    const runs: Placement["runs"] = {};
    if (this.listed) {
      const x = this.few ? 0 : right + BETWEEN;
      const top = this.few ? y : HEAD + 6;
      const end = this.layList(undated, x, top, W - x, cards, runs);
      place(
        NO_DAYS,
        undated.map((t) => t.id),
        { x, y: top, w: W - x, h: Math.max(end, this.few ? 0 : H - 8) - top },
      );
      y = Math.max(y, end + BETWEEN);
    }

    const height = Math.max(H, y);
    stage.at = { width: W, height, used: y, size: 0, boxes, cards, runs };
    for (const el of [this.grid, this.now, this.projectDue, this.guide]) {
      el.style.height = `${height - HEAD}px`;
    }
    const cut = `${W - right}px`;
    this.grid.style.clipPath = `inset(0 ${cut} 0 ${left}px)`;
    this.head.style.clipPath = `inset(0 ${cut} 0 0)`;
    this.empty.hidden = lanes.size > 0;
    this.empty.style.left = `${left}px`;
    this.arrows.size(W, height, HEAD, left, W - right);
    this.flags.size(W, height, left, W - right);
    this.writeDays();
    const how = this.few ? " few" : this.side ? " side" : "";
    stage.draw(list, `world z0 time${how}`, options);
    this.names.write();
    this.dress();
    this.place();
    this.early();
    this.strip.draw();
    this.hand.drawSlots();
    this.light(this.lit);
    if (!stage.loop.live.size) this.drawOver();
  }

  /** The lanes are what the map is divided by, so they fold and move as its boxes do. */
  get divided(): boolean {
    return this.stage.choices.lanes === "divide";
  }

  /** All of a folded lane in the line of its name, thin and without words. */
  private layFolded(
    key: string,
    tasks: { task: MapTask; span: Span }[],
    y: number,
    cards: Placement["cards"],
  ): void {
    const { at, n } = rowsOf(
      tasks.map(({ task, span }) => ({
        id: task.id,
        x0: span.a * this.dayW,
        x1: (span.b + 1) * this.dayW,
      })),
      0,
    );
    const step = Math.min(9, 21 / Math.max(1, n));
    const top = y + (LANE_HEAD - n * step) / 2;
    for (const { task, span } of tasks) {
      const { cut, ...r } = this.barAt(span);
      this.bars.set(task.id, { ...span, cut });
      cards[task.id] = {
        ...r,
        y: top + at.get(task.id)! * step,
        h: Math.max(1.5, step - 1),
        box: key,
      };
    }
  }

  /** What has no days, under the names of its lanes. Answers where it ends. */
  private layList(
    tasks: MapTask[],
    x: number,
    top: number,
    w: number,
    cards: Placement["cards"],
    runs: Placement["runs"],
  ): number {
    const { stage } = this;
    const { letters } = stage;
    const { divide } = stage.choices;
    const byTag = divide === "tag" || !this.divided;
    const keyOf = (task: MapTask) =>
      byTag ? (task.labels[0] ?? "") : stage.keyOf(task);
    const keys: readonly string[] = byTag
      ? stage.boxKeys
      : divide === "step"
        ? STEPS
        : PRIORITIES;
    let y = top + LANE_HEAD + 2;
    for (const key of keys) {
      const mine = tasks.filter((task) => keyOf(task) === key);
      if (!mine.length) continue;
      mine.sort((a, b) => a.order - b.order);
      if (byTag) {
        runs[`list:${key}`] = {
          ...{ x: x + 10, y: y + 5, w: w - 20, h: TRAY_NAME - 5 },
          run: key,
        };
        y += TRAY_NAME;
      }
      for (const { id, title } of mine) {
        const font = letters.font(500, 12.5);
        const two = letters.lines(title, w - 40, font) > 1;
        const h = two ? TRAY_TWO : TRAY_LINE;
        const rect = { x: x + 7, y, w: w - 14, h: h - 4 };
        cards[id] = { ...rect, box: NO_DAYS, hidden: false };
        y += h;
      }
      y += 6;
    }
    return y;
  }

  /** From the first to begin to the last. */
  private sortLines(lanes: Map<string, { task: MapTask; span: Span }[]>): void {
    this.rank = new Map();
    for (const [key, list] of lanes) {
      const lines = lineOrder(
        list.map((one) => ({ ...one.span, order: one.task.order, one })),
      ).map(({ one }) => one);
      lanes.set(key, lines);
      lines.forEach(({ task }, i) => this.rank.set(task.id, i));
    }
  }

  /** How far back and ahead the days go: a little further than the tasks. */
  private reach(dated: { task: MapTask; span: Span }[]): void {
    const open = dated.filter(({ task }) => task.status !== "done");
    const { due } = this.stage.data;
    const flags = open.flatMap(({ task }) => this.flags.dayOf(task.id) ?? []);
    if (due) flags.push(this.stage.away(due));
    const low = Math.min(
      -8,
      ...open.map(({ span }) => span.a - 4),
      ...flags.map((day) => day - 3),
    );
    const high = Math.max(
      40,
      ...open.map(({ span }) => span.b + 9),
      ...flags.map((day) => day + 6),
    );
    this.low = Math.max(PAST, low);
    this.high = Math.min(AHEAD, high);
  }

  private lanes(dated: { task: MapTask; span: Span }[]) {
    const { stage, hand } = this;
    const { divide } = stage.choices;
    let keys: readonly string[] =
      divide === "tag"
        ? this.flowing(dated)
        : divide === "step"
          ? STEPS
          : PRIORITIES;
    if (this.flat) keys = [""];
    if (this.byLink) {
      // By their saved days, so no lane changes its name while one of its bars is in the hand.
      const saved = dated.map(
        ({ task, span }) => [task.id, this.savedSpan(task) ?? span] as const,
      );
      const groups = groupsByArrow(new Map(saved), this.links);
      keys = [...groups.keys()];
      this.groups = new Map(
        [...groups].flatMap(([end, ids]) => ids.map((id) => [id, end])),
      );
    }
    const lanes = new Map<string, typeof dated>(keys.map((key) => [key, []]));
    for (const one of dated) {
      const key = hand.laneOf(one.task) ?? stage.keyOf(one.task);
      const list = lanes.get(key);
      if (list) list.push(one);
      else lanes.set(key, [one]);
    }
    for (const [key, list] of lanes) {
      // The one something was taken from stays, and the one it is over opens.
      if (!list.length && !hand.keeps(key)) lanes.delete(key);
      const rank = ({ task }: { task: MapTask }) =>
        this.rank.get(task.id) ?? Infinity;
      if (stage.drag) list.sort((a, b) => rank(a) - rank(b) || 0);
    }
    return lanes;
  }

  /** The lanes nobody put anywhere, as the work goes down them. They keep their places while the page is open. */
  private flow: string[] = [];

  /** The tags as lanes: first the ones somebody arranged, then the others as the work runs. */
  private flowing(dated: { task: MapTask; span: Span }[]): string[] {
    const { stage } = this;
    const keys = stage.boxKeys;
    const { order } = stage;
    const fresh = keys.filter((key) => !order.includes(key));
    if (fresh.some((key) => !this.flow.includes(key))) {
      const lanes = new Map(
        fresh.map((key) => [key, [] as { id: string; span: Span }[]]),
      );
      for (const { task, span } of dated) {
        lanes.get(task.labels[0] ?? "")?.push({ id: task.id, span });
      }
      this.flow = laneFlow(lanes, this.links);
    }
    const flow = this.flow.filter((key) => fresh.includes(key));
    return [...keys.filter((key) => order.includes(key)), ...flow];
  }

  /** Every bar says its name: on it when it fits there, else beside it. */
  private word(id: string, r: { x: number; w: number }): void {
    const { stage, flags, dayW } = this;
    const card = stage.cards.get(id);
    const task = stage.byId.get(id);
    if (!card || !task) return;
    const { letters } = stage;
    const due = this.kindOf(task) === "due";
    const wide =
      letters.width(task.title, letters.font(600, 12)) + (due ? 118 : 18);
    const fits = !due && wide < r.w;
    const { classList: cl } = card.el;
    cl.toggle("worded", fits);
    if (fits) return;
    // Past the flag of its due date, when that stands after it.
    const day = due ? null : flags.dayOf(id);
    const end = r.x + r.w;
    const flag = day === null ? end : this.x(day + 1) + 8;
    const past = Math.max(end, flag) + (due ? dayW / 2 : 0);
    const over = past + wide > this.right;
    const before = over && r.x - wide > this.left;
    cl.toggle("tail", before);
    // No room past the flag nor before the bar: between the two, and cut at the edge.
    const from = (over ? end + (due ? dayW / 2 : 0) : past) + 7;
    const { style } = card.el;
    style.setProperty("--aft", `${Math.round(from - r.x)}px`);
    style.setProperty(
      "--aft-w",
      before ? "none" : `${Math.max(0, Math.round(this.right - from - 4))}px`,
    );
  }

  /** Where these days are on the screen. A bar that began before them is cut at the first one. */
  barAt({ a, b }: Span): Omit<CardRect, "box" | "y" | "h"> & { cut: boolean } {
    const { left, right: W } = this;
    const x = this.x(a) + 1.5;
    const end = this.x(b + 1) - 1.5;
    const from = Math.max(x, left + 3);
    const after = x > W - 4;
    const hidden = after || end < left + 9;
    return {
      x: after ? x : from,
      w: Math.max(5, end - from),
      hidden,
      cut: x < left + 3,
    };
  }

  rectOf(id: string): Rect | null {
    const r = this.stage.at.cards[id];
    const bar = this.bars.get(id);
    if (!r || !bar) return r ?? null;
    return { ...r, x: this.x(bar.a), w: daysIn(bar) * this.dayW };
  }

  /** What only this view gives to the lanes and the cards. */
  private dress(): void {
    const { stage } = this;
    for (const key of Object.keys(stage.at.boxes)) {
      const { classList: cl } = stage.boxes.get(stage.boxId(key))!.el;
      cl.toggle("tray", key === NO_DAYS);
      cl.toggle("bound", !this.divided || key === NO_DAYS);
      cl.toggle("nameless", this.flat && key !== NO_DAYS);
      cl.toggle("moves", this.divided && stage.divide === "tag");
    }
    for (const [id, r] of Object.entries(stage.at.cards)) {
      const el = stage.cards.get(id)?.el;
      if (!el) continue;
      const bar = this.bars.get(id);
      const { classList: cl } = el;
      const kind = bar ? this.kindOf(stage.byId.get(id)!) : null;
      cl.toggle("undated", !bar);
      cl.toggle("running", kind === "running");
      cl.toggle("no-plan", kind === "due" && !this.hand.stretches(id));
      cl.toggle("late", isLate(stage.byId.get(id)!, stage.data.today));
      cl.toggle("flat", Boolean(bar) && r.h < 15);
      cl.remove("worded", "tail");
      if (bar) this.word(id, r);
      cl.toggle("cut", Boolean(bar?.cut));
      cl.toggle("near", this.near === id);
    }
  }

  onCard(task: MapTask): string {
    const { subs, subsDone } = task;
    const part = subs ? subsDone / subs : 0;
    const due =
      this.kindOf(task) === "due"
        ? ` <s>due ${this.dayName(this.stage.away(task.due!)).replace(/^To/, "to")}</s>`
        : "";
    const name = `<em class="aft">${esc(task.title)}${due}</em>`;
    return (
      `<i class="run-fill" style="transform:scaleX(${part})"></i>${name}` +
      `<i class="end first pull"></i><i class="end last pull"></i>` +
      `<i class="tie before pull" title="Drag it onto what comes before"></i>` +
      `<i class="tie pull" title="Drag it onto what comes next"></i>`
    );
  }

  // ── The line of days ────────────────────────────────────────────────────

  /** Written once for the days there are. After that it only moves and stretches. */
  private writeDays(): void {
    const { dayW, low, high } = this;
    const kind = dayW < 19 ? "far" : dayW < 31 ? "mid" : "near";
    const { today } = this.stage.data;
    const { due } = this.stage.data;
    const last = due ? this.stage.away(due) : null;
    const headed = [low, high, kind, today, due].join();
    if (this.headed === headed) return;
    this.headed = headed;
    let head = "";
    let grid = "";
    for (let n = low - 20; n <= high + 20; n++) {
      const date = this.date(n);
      const weekday = date.getUTCDay();
      const day = date.getUTCDate();
      const over =
        n === last
          ? "<u>Due</u>"
          : day === 1
            ? `<u class="mo">${MONTHS[date.getUTCMonth()]}</u>`
            : kind === "near"
              ? `<u>${WEEKDAYS[weekday]}</u>`
              : "";
      const cls = `${n ? "" : "now"} ${weekday % 6 ? "" : "off"} ${n === last ? "last" : ""}`;
      const said = kind === "far" && weekday !== 1 && n !== last ? "" : day;
      head += `<i style="--i:${n}" data-n="${n}" class="${cls}">${over}${said}</i>`;
      if (weekday === 6) grid += `<i style="--i:${n}"></i>`;
      if (weekday === 1) grid += `<s style="--i:${n}"></s>`;
      if (!n) grid += `<b style="--i:0"></b>`;
    }
    one(this.head, ".tt-in").innerHTML = head;
    one(this.grid, ".tt-in").innerHTML = grid;
    this.head.className = `tt ${kind}`;
  }

  /** All that depends only on which days show. */
  private place(): void {
    const { left, right: W, dayW, from, stage } = this;
    const { style } = stage.places.world;
    style.setProperty("--dw", `${dayW.toFixed(3)}px`);
    style.setProperty("--lx", `${left}px`);
    style.setProperty("--sw", `${this.side}px`);
    const move = `translateX(${(left - from * dayW).toFixed(2)}px)`;
    this.head.classList.toggle("few", this.few);
    one(this.head, ".tt-in").style.transform = move;
    one(this.grid, ".tt-in").style.transform = move;
    const clock = new Date();
    const x = this.x((clock.getHours() + clock.getMinutes() / 60) / 24);
    this.now.style.transform = `translateX(${x.toFixed(1)}px)`;
    this.now.style.opacity = x < left || x > W ? "0" : "1";
    const { due } = stage.data;
    const end = due ? this.x(stage.away(due) + 1) : -1;
    this.projectDue.style.transform = `translateX(${end.toFixed(1)}px)`;
    this.projectDue.style.opacity = end < left || end > W ? "0" : "1";
    const first = this.date(Math.ceil(from));
    const month = `${MONTHS[first.getUTCMonth()]} ${first.getUTCFullYear()}`;
    write(one(this.head, ".tt-corner .mo"), month);
    this.strip.place();
  }

  /** What ends before the first day on the screen: how many, beside the lane's name. Red when some are late. */
  private early(): void {
    const { stage } = this;
    type Before = { n: number; last: number; late: boolean };
    const lanes = new Map<string, Before>();
    for (const [id, bar] of this.bars) {
      if (bar.b + 1 >= this.from + 0.2) continue;
      const task = stage.byId.get(id)!;
      if (task.status === "done") continue;
      const key = stage.at.cards[id].box;
      const was = lanes.get(key);
      lanes.set(key, {
        n: (was?.n ?? 0) + 1,
        last: Math.max(was?.last ?? -Infinity, bar.b),
        late: was?.late || isLate(task, stage.data.today),
      });
    }
    for (const key of Object.keys(stage.at.boxes)) {
      const el = stage.boxes.get(stage.boxId(key))!.el;
      const was = el.querySelector<HTMLElement>(".early");
      const found = lanes.get(key);
      if (!found) {
        was?.remove();
        continue;
      }
      const button = was ?? make("early", "", "button");
      if (!was) {
        (button as HTMLButtonElement).type = "button";
        one(el, ".zh").append(button);
      }
      button.dataset.to = String(found.last);
      button.classList.toggle("late", found.late);
      if (!write(button, `‹ ${found.n}`)) continue;
      const some = found.n === 1 ? "1 task" : `${found.n} tasks`;
      button.title = `${some} before these days. Click to go there`;
      button.setAttribute("aria-label", button.title);
    }
  }

  private onGo = (e: MouseEvent) => {
    const target = e.target as Element;
    const to = target.closest<HTMLElement>(".early");
    if (to) return this.glide({ from: Number(to.dataset.to) - this.showing / 2 });
    const go = target.closest<HTMLElement>("[data-go]")?.dataset.go;
    if (go) this.go(go);
  };

  /** What the buttons over the names do. */
  private go(where: string): void {
    this.leaveIt();
    const { from, showing, dayW } = this;
    if (where === "back") return this.glide({ from: from - showing * 0.6 });
    if (where === "on") return this.glide({ from: from + showing * 0.6 });
    if (where === "today") return this.glide({ from: -showing * 0.15 });
    if (where === "fit") return this.glide(this.fitted());
    const by = where === "in" ? CLOSER : 1 / CLOSER;
    const next = clamp(dayW * by, DAY_MIN, DAY_MAX);
    // Around today when it shows, else around the middle.
    const at = from < 0.5 && from + showing > 0.5 ? 0.5 : from + showing / 2;
    this.glide({ from: at - ((at - from) * dayW) / next, dayW: next });
  }

  // ── Other days ──────────────────────────────────────────────────────────

  /** The same bars from another day on, closer or farther. No springs: it follows the hand. */
  show(from: number, dayW = this.dayW): void {
    const { stage } = this;
    this.dayW = clamp(dayW, DAY_MIN, DAY_MAX);
    const { showing } = this;
    const last = Math.max(this.low, this.high - showing * 0.6);
    this.from = clamp(from, this.low - showing * 0.4, last);
    this.writeDays();
    this.place();
    this.early();
    this.guide.style.opacity = "0";
    for (const [id, bar] of this.bars) {
      const { cut, ...r } = this.barAt(bar);
      Object.assign(stage.at.cards[id], r);
      bar.cut = cut;
      const card = stage.cards.get(id);
      if (!card || stage.drag?.held.has(id)) continue;
      card.to({ x: r.x, w: r.w, o: r.hidden ? 0 : 1 }, { snap: true });
      card.el.classList.toggle("cut", cut);
      this.word(id, r);
    }
    this.hand.drawSlots();
    this.drawOver();
  }

  /** From just before today to the end of what is planned. */
  private fitted(): { from: number; dayW: number } {
    const { stage } = this;
    const { due } = stage.data;
    const open = [...stage.byId.values()].filter((t) => t.status !== "done");
    const spans = open.flatMap((task) => {
      const span = this.savedSpan(task);
      const day = this.flags.dayOf(task.id);
      return span ? [{ a: span.a, b: Math.max(span.b, day ?? span.b) }] : [];
    });
    const { a, b } = daysToFit(spans, due ? stage.away(due) : null);
    const room = this.right - this.left;
    // On a phone a whole project is too thin to touch.
    const days = this.few ? 9 : b + 1 - a;
    return { from: a + 0.5, dayW: clamp(room / days, DAY_MIN, 96) };
  }

  /** The hand has it from here on. */
  stopGliding(): void {
    this.gliding = null;
  }

  glide({ from, dayW = this.dayW }: { from: number; dayW?: number }): void {
    const { loop } = this.stage;
    const settle = () => {
      this.stage.relayout();
    };
    if (loop.still) {
      this.show(from, dayW);
      return settle();
    }
    const was = { from: this.from, dayW: this.dayW };
    const began = performance.now();
    const me = (this.gliding = {});
    loop.jobs.add((now) => {
      if (this.gliding !== me || this.stage.view !== this) return false;
      const part = clamp((now - began) / 460, 0, 1);
      const ease = 1 - (1 - part) ** 3;
      this.show(
        was.from + (from - was.from) * ease,
        was.dayW * (dayW / was.dayW) ** ease,
      );
      if (part < 1) return true;
      settle();
      return false;
    });
    loop.wake();
  }

  /** Coasts on after a throw. `speed` is in pixels a millisecond. */
  coast(speed: number): void {
    const { loop } = this.stage;
    const me = (this.gliding = {});
    let v = speed;
    loop.jobs.add((_, dt) => {
      if (this.gliding !== me || this.stage.view !== this) return false;
      v *= Math.exp(-dt * 4.2);
      this.show(this.from - (v * dt * 1000) / this.dayW);
      return Math.abs(v) > 0.02;
    });
    loop.wake();
  }

  wheel(e: WheelEvent): boolean {
    const { stage } = this;
    if (stage.drag) return true;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      this.stopGliding();
      this.leaveIt();
      const x = e.clientX - this.scroller.getBoundingClientRect().left;
      const at = this.dayAtX(x);
      const by = Math.exp(-clamp(e.deltaY, -60, 60) * 0.008);
      const dayW = clamp(this.dayW * by, DAY_MIN, DAY_MAX);
      this.show(at - (x - this.left) / dayW, dayW);
      return true;
    }
    // Over the days themselves, up and down goes through them too.
    const over = (e.target as Element).closest(".tt");
    const across =
      (e.shiftKey || over) && !e.deltaX ? e.deltaY : e.deltaX;
    if (Math.abs(across) <= Math.abs(e.deltaY) && !e.shiftKey && !over) {
      return false;
    }
    e.preventDefault();
    this.stopGliding();
    this.leaveIt();
    this.show(this.from + across / this.dayW);
    return true;
  }

  reveal(id: string): void {
    const bar = this.bars.get(id);
    if (!bar) return;
    const { from, showing } = this;
    if (bar.a >= from && bar.a < from + showing - 1) return;
    this.glide({ from: bar.a - showing / 3 });
  }

  // ── Pointing at things ──────────────────────────────────────────────────

  light(ids: ReadonlySet<string> | null): void {
    const { stage } = this;
    this.lit = ids;
    stage.places.world.classList.toggle("hush", ids !== null);
    for (const [id, { el }] of stage.cards) {
      el.classList.toggle("on", Boolean(ids?.has(id)));
    }
    this.arrows.light(ids);
    this.flags.light(ids);
    this.names.light(ids);
  }

  /** Nothing is pointed at any more. */
  leaveIt(): void {
    this.pointed = null;
    this.light(null);
    this.names.point(null);
    this.tip.hide();
    this.guide.style.opacity = "0";
    this.head.classList.remove("at");
  }

  private point = (e: PointerEvent) => {
    const { stage } = this;
    if (e.pointerType === "touch" || stage.drag || e.buttons) return;
    const target = e.target as Element;
    const day = target.closest<HTMLElement>(".tt i");
    const { x, y } = stage.toWorld(e.clientX, e.clientY);
    const n = Math.floor(this.dayAtX(x));
    const on = x > this.left && x < this.right;
    this.names.point(x < this.right && !day ? this.names.rowAt(y) : null);
    this.guide.style.opacity = on ? "1" : "0";
    if (on) {
      this.guide.style.transform = `translateX(${this.x(n).toFixed(1)}px)`;
      const at = one(this.head, ".tt-at");
      write(at, this.dayName(n));
      const middle = this.x(n) + this.dayW / 2;
      at.style.transform = `translateX(${middle.toFixed(1)}px) translateX(-50%)`;
    }
    this.head.classList.toggle("at", on && !day);

    const flag = target.closest<HTMLElement>("[data-flag]")?.dataset.flag;
    const card = flag
      ? stage.cards.get(flag)?.el
      : target.closest<HTMLElement>(".mc");
    const arrow = target.closest<HTMLElement>(".wire");
    const name = target.closest<HTMLElement>(".tn")?.dataset.id;
    const what =
      card?.dataset.id ??
      (name ? `name ${name}` : null) ??
      arrow?.dataset.key ??
      (day ? `day ${day.dataset.n}` : null);
    if (what === this.pointed) return;
    this.pointed = what;
    if (card) this.pointAt(card.dataset.id!);
    else if (name) {
      this.tip.hide();
      const all = this.arrows.chain(name);
      this.light(all.size > 1 ? all : null);
    }
    else if (arrow) this.arrows.pointAt(arrow, e.clientX, e.clientY);
    else if (day) {
      this.lightDay(Number(day.dataset.n));
      const r = day.getBoundingClientRect();
      this.tip.show(this.strip.dayHtml(n), r, "var(--life-now)");
    } else {
      this.light(null);
      this.tip.hide();
    }
  };

  private lightDay(n: number): void {
    const there = [...this.bars].filter(([, { a, b }]) => a <= n && b >= n);
    this.light(new Set(there.map(([id]) => id)));
  }

  /** All of a card's title and days, and everything it hangs on. */
  private pointAt(id: string, more = ""): void {
    const { stage } = this;
    const task = stage.byId.get(id);
    const card = stage.cards.get(id);
    if (!task || !card) return;
    const all = this.arrows.chain(id);
    this.light(all.size > 1 ? all : null);
    this.tip.show(
      this.cardHtml(task) + more,
      card.el.getBoundingClientRect(),
      stage.colorOf(task.labels[0]),
    );
  }

  private cardHtml(task: MapTask): string {
    const { stage } = this;
    const span = this.spanOf(task);
    const { labels, rest, title, subs, subsDone, id } = task;
    const tags = [...labels, ...rest].map((label) => stage.tagName(label)).join(", ");
    const days = this.daysHtml(task, span);
    const steps = subs ? `<em>${subsDone} of ${subs} steps</em>` : "";
    const line = (other: string) => {
      const o = stage.byId.get(other)!;
      const end = this.spanOf(o);
      const waits = this.links.some(([a, b]) => a === other && b === id);
      const late =
        waits && span && end && o.status !== "done" && end.b >= span.a;
      const color = stage.colorOf(o.labels[0]);
      return `<span class="${late ? "bad" : ""}" style="--k:${color}"><i></i>${esc(short(o.title, 44))}</span>`;
    };
    const part = (name: string, ids: string[]) =>
      ids.length ? `<dt>${name}</dt><dd>${ids.map(line).join("")}</dd>` : "";
    const before = this.links.filter(([, b]) => b === id).map(([a]) => a);
    const then = this.links.filter(([a]) => a === id).map(([, b]) => b);
    const hangs = part("Waits for", before) + part("Then", then);
    return (
      `<small>${esc(tags || "To sort")}</small><b>${esc(title)}</b>` +
      `<p>${days}${steps}</p>${this.dueHtml(task, span)}${hangs && `<dl>${hangs}</dl>`}`
    );
  }

  private daysHtml(task: MapTask, span: Span | null): string {
    if (!span) return "No days yet. Drag it onto one.";
    const kind = this.kindOf(task);
    if (kind === "due") return "No days to work on it. Pull its left side to give it some.";
    const long = span.a < span.b ? `, ${daysSaid(daysIn(span))}` : "";
    return kind === "running" && span.b === 0
      ? `Since ${this.dayName(span.a).replace(/^To/, "to")}${long}`
      : this.spanName(span) + long;
  }

  private dueHtml(task: MapTask, span: Span | null): string {
    const { stage } = this;
    const { today, due } = stage.data;
    const day = this.flags.dayOf(task.id);
    const late = daysLate(task, today);
    let html = "";
    if (day !== null) {
      const over = span && span.b > day ? span.b - day : 0;
      const left = day ? `, ${daysSaid(day)} left` : "";
      const said = late
        ? `, ${daysSaid(late)} late`
        : over
          ? `, and it runs ${daysSaid(over)} past that`
          : left;
      const name = this.dayName(day).replace(/^To/, "to");
      html += `<p class="${late || over ? "bad" : ""}">Due ${name}${said}</p>`;
    } else if (late) {
      html += `<p class="bad">${daysSaid(late)} late</p>`;
    }
    if (due && span && task.status !== "done" && span.b > stage.away(due)) {
      html += `<p class="bad">Ends after the project is due</p>`;
    }
    return html;
  }

  stood(id: string): void {
    this.pointed = id;
    this.pointAt(id);
  }

  /** A click says what it is and what can be done with it, and changes nothing. A finger shows a bar first, with its handles, and that with a second tap. */
  clicked({ el, id, box, touch, keys }: Press): boolean {
    const { stage } = this;
    const flag = el.closest<HTMLElement>("[data-flag]")?.dataset.flag;
    if (!flag && !id && box !== undefined) return this.clickedLane(box, keys);
    const which = flag ?? id;
    if (!which || (keys && !flag)) return false;
    if (touch && !flag && this.near !== id && this.bars.has(which)) {
      this.near = which;
      this.dress();
      this.pointAt(which, "<p>Tap it again for more.</p>");
      return true;
    }
    this.near = null;
    this.leaveIt();
    this.dress();
    const at = (el.closest(".tn, .mc") ?? el).getBoundingClientRect();
    stage.host.card(which, at);
    return true;
  }

  /** Its name folds a lane. With a key held it picks all that is in it. */
  private clickedLane(key: string, all: boolean): boolean {
    const { stage } = this;
    if (all) {
      for (const [id, { box }] of Object.entries(stage.at.cards)) {
        if (box === key && id !== DRAFT_ID) stage.picked.add(id);
      }
      stage.relayout();
    } else if (this.divided && key !== NO_DAYS) stage.fold(key);
    return true;
  }

  /** Tapped somewhere else. */
  private letNearGo(): void {
    if (!this.near) return;
    const el = this.stage.cards.get(this.near)?.el;
    el?.classList.remove("near");
    this.near = null;
    this.leaveIt();
  }

  // ── What the hand and the keys ask for ──────────────────────────────────

  take(press: Press): boolean {
    return this.hand.take(press);
  }

  swipe(press: Press): void {
    this.leaveIt();
    this.hand.pan(press);
  }

  nudge(id: string, [dx]: readonly [number, number], stretch: boolean): void {
    const { stage } = this;
    const task = stage.byId.get(id);
    const span = task && this.savedSpan(task);
    if (!dx || !span || !stage.allowed([id]).length) return;
    if (task.status === "done") {
      return stage.host.say("It is finished. Its days are set in its window.");
    }
    const to = {
      a: stretch ? span.a : span.a + dx,
      b: Math.max(stretch ? span.a : -Infinity, span.b + dx),
    };
    const more = this.pushedBy([id], new Map([[id, to]]));
    const changes = [[id, to] as const, ...more].map(([one, s]) =>
      this.toSpan(one, s),
    );
    stage.change(changes, this.spanName(to) + alongSaid(more.size));
    stage.relayout();
    this.reveal(id);
    this.stood(id);
  }

  /** Words beside the mouse. */
  sayAt(html: string, x: number, y: number, color?: string): void {
    this.tip.show(html, around(x, y, 12), color, true);
  }
}

/** A title, cut to fit a line. */
export const short = (title: string, n = 34): string =>
  title.length > n ? `${title.slice(0, n - 1).trimEnd()}…` : title;
