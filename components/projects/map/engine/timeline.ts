// The timeline: the same cards as bars, a lane for each tag, step or priority,
// or for each group of them joined by arrows.
//
// A bar is the days a task is worked on. The day it is due is a flag beside it,
// in timeline-flags.ts, and neither moves the other.
//
// This file says where everything goes and which days show. What a hand does
// on it is in timeline-hand.ts, the arrows in timeline-arrows.ts and the strip
// of busy days under it in timeline-strip.ts.

import {
  groupsByArrow,
  linksOf,
  pushed,
  rowsOf,
  daysIn,
  type Link,
  type Span,
} from "@/lib/project-timeline";
import { PRIORITIES, STEPS, type CardChange } from "@/lib/project-map";
import { barOf, daysLate, isLate, onDay, type BarDays } from "@/lib/task-dates";
import type {
  Box,
  BoxRect,
  CardRect,
  Placement,
  Rect,
} from "@/lib/project-map-layout";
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
  type Stage,
  type View,
} from "./stage";
import { around, Tip } from "./tip";
import { Arrows } from "./timeline-arrows";
import { Flags, FLAG_W } from "./timeline-flags";
import { TimelineHand } from "./timeline-hand";
import { Strip } from "./timeline-strip";
import type { MapTask, Zoom } from "./types";

/** The lane of the cards that have no day. */
export const NO_DAYS = "no days";
/** Height of the line of days. */
export const HEAD = 46;
/** A day is never narrower or wider than this, in pixels. */
const DAY_MIN = 7;
const DAY_MAX = 150;
/** Narrower than this a bar has no checkbox. */
const THIN = 26;
/** Between two lanes. */
const BETWEEN = 6;
/** The cards without a day: how tall, and how wide at least. */
const TRAY_ROW = 27;
const TRAY_W = 224;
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

export const daysSaid = (n: number) => (n === 1 ? "1 day" : `${n} days`);

export class Timeline implements View {
  readonly name = "timeline";
  readonly lasso = true;
  readonly cover = HEAD;
  readonly tip: Tip;
  readonly arrows: Arrows;
  readonly flags: Flags;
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
  private readonly rows = new Map<string, number>();
  private groups = new Map<string, string>();
  private width = 0;
  private headed = "";
  private gliding: object | null = null;
  private repack = 0;
  /** Only these stay bright. */
  private lit: ReadonlySet<string> | null = null;
  private pointed: string | null = null;
  /** The bar a finger tapped. */
  private near: string | null = null;

  private readonly head = make(
    "tt",
    '<div class="tt-in"></div><b></b><span class="tt-at"></span>',
  );
  private readonly grid = make("tg", '<div class="tt-in"></div>');
  private readonly now = make("nowl");
  private readonly projectDue = make("pdue");
  private readonly guide = make("guide");
  private readonly empty = make(
    "no-bars",
    "Nothing has a day yet. Drag a task up here, or onto a day in the map.",
    "p",
  );

  constructor(readonly stage: Stage) {
    this.tip = new Tip(stage.air);
    this.arrows = new Arrows(this);
    this.flags = new Flags(this);
    this.hand = new TimelineHand(this);
    this.strip = new Strip(this);
  }

  // ── Days and pixels ─────────────────────────────────────────────────────

  private get scroller(): HTMLElement {
    return this.stage.places.scroller;
  }

  private get few(): boolean {
    return this.scroller.clientWidth < 760;
  }

  /** Where the days begin, right of the names of the lanes. */
  get left(): number {
    return this.few ? 96 : 164;
  }

  /** How many days show. */
  get showing(): number {
    return (this.scroller.clientWidth - this.left) / this.dayW;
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

  /** What these push along. A finished task holds nobody back, one that was started stays where it is, and nothing moves that this person may not move. */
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

  // ── Coming and going ────────────────────────────────────────────────────

  enter(): void {
    const { stage } = this;
    const { signal } = (this.off = new AbortController());
    stage.places.world.append(
      this.grid,
      this.hand.slots,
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
        const card = (e.target as Element).closest<HTMLElement>(".mc");
        if (card?.dataset.id !== this.near) this.letNearGo();
      },
      { signal },
    );
    stage.places.world.addEventListener("click", this.onEarly, { signal });
    // Walked to with the keys, it talks until something else has the keys.
    document.addEventListener(
      "focusin",
      (e) => {
        if (!this.scroller.contains(e.target as Node)) this.leaveIt();
      },
      { signal },
    );
    stage.loop.after = () => this.drawOver();
    this.rows.clear();
  }

  leave(): void {
    const { stage } = this;
    this.off.abort();
    clearTimeout(this.repack);
    this.gliding = null;
    this.near = null;
    this.light(null);
    this.leaveIt();
    stage.loop.after = null;
    this.arrows.clear();
    this.flags.clear();
    this.strip.leave();
    const { grid, now, projectDue, guide, head, empty } = this;
    for (const el of [grid, now, projectDue, guide, head, empty]) el.remove();
    this.hand.slots.remove();
  }

  /** What stands between and over the bars, as they are on this frame. */
  private drawOver(): void {
    this.arrows.draw();
    this.flags.draw();
  }

  // ── Which lane ──────────────────────────────────────────────────────────

  private get byArrow(): boolean {
    return this.stage.choices.arrows;
  }

  boxOf(task: MapTask): string | null {
    return this.byArrow ? (this.groups.get(task.id) ?? "") : null;
  }

  own(key: string): OwnBox | null {
    if (key === NO_DAYS) return TRAY;
    if (!this.byArrow) return null;
    const { stage } = this;
    const end = stage.byId.get(key);
    return {
      id: `arrow:${key}`,
      name: end?.title ?? "On their own",
      color: stage.colorOf(end?.labels[0]),
      plain: !end,
    };
  }

  hotOf(draft: MapTask): string {
    return this.savedSpan(draft) ? this.stage.keyOf(draft) : NO_DAYS;
  }

  open(key: string): void {
    if (key === NO_DAYS || this.byArrow) return;
    this.stage.host.look("map", key);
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
    if (!stage.drag) this.reach(dated);
    const { zoom } = stage.choices;
    if (!this.dayW || (this.width !== W && zoom)) {
      const { from, dayW } = this.zoomed(zoom || "month");
      // A window that changes size shows as many days, from the same one on.
      if (!this.dayW || zoom === "all") this.from = from;
      this.dayW = dayW;
    }
    this.width = W;

    const lanes = this.lanes(dated);
    const words = this.dayW < THIN ? 128 : 158;
    const packed = [...lanes].map(([key, list]) => {
      const folded = !this.byArrow && stage.folded.has(stage.boxId(key));
      const { at, n } = rowsOf(
        list.map(({ task, span }) => ({
          id: task.id,
          ...this.takes(task, span, folded ? 0 : words),
          row: this.rows.get(task.id),
        })),
      );
      for (const [id, row] of at) this.rows.set(id, row);
      return { key, at, folded, n: Math.max(1, n) };
    });

    const cols = Math.max(1, Math.floor((W - left - 8) / TRAY_W));
    const tray = undated.length > 0 || this.hand.carries;
    const trayH = Math.max(1, Math.ceil(undated.length / cols)) * TRAY_ROW + 8;
    const open = packed.filter((p) => !p.folded);
    const rows = open.reduce((sum, p) => sum + p.n, 0);
    const taken =
      HEAD +
      6 +
      packed.length * 12 +
      (packed.length - open.length) * 24 +
      (tray ? trayH + BETWEEN : 0);
    const pitch = clamp((H - taken) / Math.max(1, rows), 24, 31);

    const boxes: Placement["boxes"] = {};
    const cards: Placement["cards"] = {};
    const list: Box[] = [];
    const lane = (y: number, h: number, folded = false): BoxRect => ({
      ...{ x: 0, y, w: W, h, k: 1, c: 0 },
      ...{ head: 32, font: this.few ? 12 : 13.5, folded },
    });
    this.bars = new Map();
    let y = HEAD + 4;
    for (const { key, at, folded, n } of packed) {
      const step = folded ? 22 / n : pitch;
      const h = folded ? 32 : Math.max(32, n * step + 6);
      boxes[key] = lane(y, h, folded);
      list.push({ key, ids: [...at.keys()] });
      for (const { task, span } of lanes.get(key)!) {
        const { cut, ...r } = this.barAt(span);
        this.bars.set(task.id, { ...span, cut });
        cards[task.id] = {
          ...r,
          y: y + 4 + at.get(task.id)! * step,
          h: folded ? Math.max(1.5, step - 1) : step - 4,
          box: key,
        };
      }
      y += h + BETWEEN;
    }
    if (!packed.length) y += 92;
    // Below this there are no days, so no lines for them either.
    const lanesEnd = y - BETWEEN;
    if (tray) {
      const w = (W - left - 6 - (cols - 1) * 6) / cols;
      boxes[NO_DAYS] = lane(y, trayH);
      list.push({ key: NO_DAYS, ids: undated.map((t) => t.id) });
      undated.forEach((task, i) => {
        cards[task.id] = {
          x: left + (i % cols) * (w + 6),
          y: y + 5 + Math.floor(i / cols) * TRAY_ROW,
          w,
          h: 23,
          box: NO_DAYS,
          hidden: false,
        };
      });
      y += trayH + BETWEEN;
    }

    const height = Math.max(H, y);
    stage.at = { width: W, height, used: y, size: 0, boxes, cards, runs: {} };
    for (const el of [this.grid, this.now, this.projectDue, this.guide]) {
      el.style.height = `${(tray ? lanesEnd : height) - HEAD}px`;
    }
    this.grid.style.clipPath = `inset(0 0 0 ${left}px)`;
    this.empty.hidden = packed.length > 0;
    this.empty.style.left = `${left}px`;
    this.arrows.size(W, height, HEAD, left);
    this.flags.size(W, height, left);
    this.writeDays();
    stage.draw(
      list,
      `world z0 time${this.few ? " few" : ""}${this.dayW < THIN ? " thin" : ""}`,
      options,
    );
    this.dress(words);
    this.place();
    this.early();
    this.strip.draw();
    this.hand.drawSlots();
    this.light(this.lit);
    if (!stage.loop.live.size) this.drawOver();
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
      divide === "tag" ? stage.boxKeys : divide === "step" ? STEPS : PRIORITIES;
    if (this.byArrow) {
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
    }
    return lanes;
  }

  /** From where to where a bar takes room in its row. Its words can be longer than it is, and its flag can be far from it. */
  private takes({ id, title }: MapTask, { a, b }: Span, words: number) {
    const { dayW } = this;
    const x0 = a * dayW;
    const end = (b + 1) * dayW;
    if (!words) return { x0, x1: end };
    const { at, room } = this.wordsOf(id, { a, b }, words);
    const w = Math.min(room, this.letters(title) + 6);
    const wide = Math.max(end - 6, x0 + at + w);
    const due = this.flags.dayOf(id);
    if (due === null) return { x0, x1: wide };
    const flag = (due + 1) * dayW;
    return {
      x0: Math.min(x0, flag),
      x1: Math.max(wide, due > b ? flag + FLAG_W : 0),
    };
  }

  /** Where a bar with its words ends, from where it begins. */
  wordsEnd(id: string): number {
    const bar = this.bars.get(id)!;
    const { at, room } = this.wordsOf(id, bar, this.dayW < THIN ? 128 : 158);
    return at + Math.min(room, this.letters(this.stage.byId.get(id)!.title));
  }

  private letters(title: string): number {
    const { letters } = this.stage;
    return letters.width(title, letters.font(500, 12));
  }

  /** Where a bar's words begin and how long they can be. They never run into its flag: a long bar cuts them, a short one has them after it. */
  private wordsOf(
    id: string,
    { a, b }: Span,
    words: number,
  ): { at: number; room: number } {
    const { dayW } = this;
    const at = dayW < THIN ? 8 : 27;
    const room = Math.max(words, (b - a + 1) * dayW - 32);
    const due = this.flags.dayOf(id);
    const flag = due === null ? -1 : (due + 1 - a) * dayW;
    const { title } = this.stage.byId.get(id)!;
    if (flag <= 0 || flag > at + Math.min(room, this.letters(title)) + 4) {
      return { at, room };
    }
    return flag > at + 64
      ? { at, room: flag - at - 6 }
      : { at: flag + FLAG_W, room: words };
  }

  /** Where these days are on the screen. A bar that began before them is cut at the first one. */
  barAt({ a, b }: Span): Omit<CardRect, "box" | "y" | "h"> & { cut: boolean } {
    const { left } = this;
    const W = this.scroller.clientWidth;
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
  private dress(words: number): void {
    const { stage } = this;
    for (const [key, r] of Object.entries(stage.at.boxes)) {
      const el = stage.boxes.get(stage.boxId(key))!.el;
      el.style.setProperty("--lw", `${this.left - 8}px`);
      el.classList.toggle("tall", r.h > 50);
      el.classList.toggle("tray", key === NO_DAYS);
      el.classList.toggle("bound", this.byArrow || key === NO_DAYS);
    }
    for (const [id, r] of Object.entries(stage.at.cards)) {
      const el = stage.cards.get(id)?.el;
      if (!el) continue;
      const bar = this.bars.get(id);
      const { at, room } = bar
        ? this.wordsOf(id, bar, words)
        : { at: 0, room: r.w - 34 };
      el.style.setProperty("--tw", `${room.toFixed(0)}px`);
      const after = Math.max(0, at - (this.dayW < THIN ? 8 : 27));
      el.style.setProperty("--ta", `${after.toFixed(0)}px`);
      const { classList: cl } = el;
      const kind = bar ? this.kindOf(stage.byId.get(id)!) : null;
      cl.toggle("undated", !bar);
      cl.toggle("running", kind === "running");
      cl.toggle("no-plan", kind === "due");
      cl.toggle("flat", r.h < 15);
      cl.toggle("cut", Boolean(bar?.cut));
      cl.toggle("near", this.near === id);
    }
  }

  onCard({ subs, subsDone }: MapTask): string {
    const part = subs ? subsDone / subs : 0;
    return (
      `<i class="run-fill" style="transform:scaleX(${part})"></i>` +
      `<i class="end first pull"></i><i class="end last pull"></i>` +
      `<i class="tie pull" title="Drag it onto what comes next"></i>`
    );
  }

  // ── The line of days ────────────────────────────────────────────────────

  /** Written once for the days there are. After that it only moves and stretches. */
  private writeDays(): void {
    const { dayW, low, high } = this;
    const kind = dayW < 15 ? "far" : dayW < 29 ? "mid" : "near";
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
    const { left, dayW, from, stage } = this;
    const W = this.scroller.clientWidth;
    const { style } = stage.places.world;
    style.setProperty("--dw", `${dayW.toFixed(3)}px`);
    style.setProperty("--lx", `${left}px`);
    const move = `translateX(${(left - from * dayW).toFixed(2)}px)`;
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
    write(one(this.head, "b"), month);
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

  private onEarly = (e: MouseEvent) => {
    const to = (e.target as Element).closest<HTMLElement>(".early");
    if (to) this.glide({ from: Number(to.dataset.to) - this.showing / 2 });
  };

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
    }
    stage.places.world.classList.toggle("thin", this.dayW < THIN);
    this.hand.drawSlots();
    this.drawOver();
  }

  private zoomed(zoom: Zoom): { from: number; dayW: number } {
    const room = this.scroller.clientWidth - this.left;
    const { few, low, high } = this;
    if (zoom === "all") {
      return { from: low, dayW: clamp(room / (high - low), DAY_MIN, DAY_MAX) };
    }
    if (zoom === "two") return { from: -1.5, dayW: room / (few ? 7 : 15) };
    return { from: few ? -2 : -4, dayW: room / (few ? 14 : 34) };
  }

  zoomTo(zoom: Zoom): void {
    this.glide(this.zoomed(zoom));
  }

  /** The hand has it from here on. */
  stopGliding(): void {
    this.gliding = null;
  }

  glide({ from, dayW = this.dayW }: { from: number; dayW?: number }): void {
    const { loop } = this.stage;
    const settle = () => {
      this.rows.clear();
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
      if (stage.choices.zoom) stage.host.choose({ zoom: "" });
      this.show(at - (x - this.left) / dayW, dayW);
      // Words take another part of a row now, but the rows wait until the wheel stops.
      clearTimeout(this.repack);
      this.repack = window.setTimeout(() => {
        if (stage.view !== this || stage.drag) return;
        this.rows.clear();
        stage.relayout();
      }, 170);
      return true;
    }
    const across = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
    if (Math.abs(across) <= Math.abs(e.deltaY) && !e.shiftKey) return false;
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
  }

  /** Nothing is pointed at any more. */
  leaveIt(): void {
    this.pointed = null;
    this.light(null);
    this.tip.hide();
    this.guide.style.opacity = "0";
    this.head.classList.remove("at");
  }

  private point = (e: PointerEvent) => {
    const { stage } = this;
    if (e.pointerType === "touch" || stage.drag || e.buttons) return;
    const target = e.target as Element;
    const day = target.closest<HTMLElement>(".tt i");
    const { x } = stage.toWorld(e.clientX, e.clientY);
    const n = Math.floor(this.dayAtX(x));
    const on = x > this.left;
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
    const what =
      card?.dataset.id ??
      arrow?.dataset.key ??
      (day ? `day ${day.dataset.n}` : null);
    if (what === this.pointed) return;
    this.pointed = what;
    if (card) this.pointAt(card.dataset.id!);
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
    const { labels, title, subs, subsDone, id } = task;
    const tags = labels.map((label) => stage.tagName(label)).join(", ");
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
    if (!span) return "No days yet. Drag it onto the timeline.";
    const kind = this.kindOf(task);
    if (kind === "due") return "No days to work on it yet.";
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

  /** A finger shows a bar first, and opens it with a second tap. */
  clicked({ el, id, touch }: Press): boolean {
    const flag = el.closest<HTMLElement>("[data-flag]");
    if (flag) {
      this.stage.host.open(flag.dataset.flag!);
      return true;
    }
    if (!touch || !id) return false;
    if (this.near === id) {
      this.near = null;
      this.leaveIt();
      this.dress(this.dayW < THIN ? 128 : 158);
      return false;
    }
    this.near = id;
    this.dress(this.dayW < THIN ? 128 : 158);
    this.pointAt(id, "<p>Tap it again to open it.</p>");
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
