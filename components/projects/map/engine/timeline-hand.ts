// What a hand does on the timeline. A bar goes to other days and nowhere else,
// a name to another lane and to no other day, so neither changes by accident
// what the other one says. A lane's name moves the lane, and dots make links.

import { daysGuessed, daysIn, type Span } from "@/lib/project-timeline";
import { boxChange, type CardChange } from "@/lib/project-map";
import type { Rect } from "@/lib/project-map-layout";
import { onDay } from "@/lib/task-dates";
import { esc, make } from "./dom";
import { clamp } from "./spring";
import {
  alongSaid,
  DRAFT_ID,
  tasksSaid,
  type CardThing,
  type Drag,
  type Press,
} from "./stage";
import { daysSaid, NO_DAYS, short, type Timeline } from "./timeline";
import { around } from "./tip";
import { curve, point } from "./timeline-arrows";
import type { MapTask } from "./types";

/** "both" moves the whole bar to other days, "row" the task to another lane. */
type Part = "first" | "last" | "both" | "row";

type Held = { id: string; card: CardThing; x: number; y: number; w: number };

type Bars = Drag & {
  kind: "bars";
  part: Part;
  /** The first is the one under the hand. */
  list: Held[];
  /** Their days when they were picked up. */
  was: Map<string, Span | null>;
  /** The days all have now, the ones they push too. */
  now: Map<string, Span | null>;
  pushed: string[];
  home: string;
  lane: string;
  /** Days moved. */
  by: number;
};

const SVG = "http://www.w3.org/2000/svg";
/** This close to the side of the page the days begin to move. */
const SIDE = 44;
/** This far back before a lane that made way comes back. */
const TURN = 28;
/** This far into the next lane before it makes way. */
const INTO = 34;

/** Where a lane goes with the hand at `y`: past every one it is well into. */
function placeFor(all: [string, Rect][], from: number, y: number): number {
  const into = (r: Rect) => Math.min(r.h / 2, INTO);
  const above = all.findIndex(
    ([, r], i) => i < from && y < r.y + r.h - into(r),
  );
  if (above >= 0) return above;
  const below = all.findLastIndex(([, r], i) => i > from && y > r.y + into(r));
  return below >= 0 ? below : from;
}

/** The lane the first card in the hand belongs to. One with no days belongs to the lane it would have. */
const ownLane = ({ home, keeps }: Bars): string =>
  home === NO_DAYS ? keeps[0] : home;

/** The lane it is over when that is another one, so everything in the hand goes to it. */
const otherLane = (bars: Bars): string | null =>
  bars.part !== "row" || bars.lane === NO_DAYS || bars.lane === ownLane(bars)
    ? null
    : bars.lane;

export class TimelineHand {
  /** Where the bars in the hand would land. */
  readonly slots = make("slots");
  private bars: Bars | null = null;

  constructor(private readonly time: Timeline) {}

  /** The days the hand gives to what it holds and to what that pushes. */
  get spans(): ReadonlyMap<string, Span | null> | null {
    return this.bars?.now ?? null;
  }

  /** A task with only a due date is being pulled into days to work on it. */
  stretches(id: string): boolean {
    const { bars } = this;
    return bars?.part === "first" && bars.held.has(id);
  }

  /** The other lane a card in the hand would go to. */
  laneOf(task: MapTask): string | null {
    const { bars } = this;
    return bars?.held.has(task.id) ? otherLane(bars) : null;
  }

  /** A lane that stays while it is empty. */
  keeps(key: string): boolean {
    const { bars } = this;
    return Boolean(bars && (bars.lane === key || bars.keeps.includes(key)));
  }

  take(press: Press): boolean {
    const { stage } = this.time;
    const { el, id, box, touch, x, y } = press;
    const flag = el.closest<HTMLElement>("[data-flag]")?.dataset.flag;
    if (flag) return this.holdFlag(flag, x, y);
    if (!stage.data.canEdit) {
      if (!id) return this.pan(press);
      return stage.allowed([id]).length > 0;
    }
    if (!id && box === undefined) return this.pan(press);
    if (id) {
      // Too small to hit by accident: a finger taps the bar first.
      const tie = !touch && el.closest(".tie");
      if (tie) return this.tie(id, tie.matches(".before"), x, y);
      const end = !touch && el.closest(".end");
      if (end) {
        return this.hold([id], end.matches(".first") ? "first" : "last", x, y);
      }
      const { picked } = stage;
      if (!picked.has(id)) stage.letPickedGo();
      const rest = [...picked].filter((o) => o !== id && stage.at.cards[o]);
      if (!el.closest(".tn")) return this.hold([id, ...rest], "both", x, y);
      // By what is linked, or in one list, there is no other lane to go to.
      return this.time.divided ? this.hold([id, ...rest], "row", x, y) : false;
    }
    return this.time.divided && stage.divide === "tag" && box !== NO_DAYS
      ? this.takeLane(box!, x, y)
      : false;
  }

  // ── A lane ──────────────────────────────────────────────────────────────

  /** Up or down past the others, which make way as it goes. */
  private takeLane(key: string, x: number, y: number): boolean {
    const { time } = this;
    const { stage } = time;
    const { body } = document;
    const was = stage.order;
    let turned: { up: boolean; y: number } | null = null;
    const lanes = () =>
      Object.entries(stage.at.boxes).filter(([k]) => k !== NO_DAYS);
    const end = () => {
      stage.drag = null;
      stage.over = null;
      body.classList.remove("map-bars");
    };
    const drag: Drag = {
      ...{ kind: "lane", x, y, held: new Set<string>(), keeps: [key] },
      move: (mx, my) => {
        drag.x = mx;
        drag.y = my;
        const p = stage.toWorld(mx, my);
        const all = lanes();
        const from = all.findIndex(([k]) => k === key);
        const to = placeFor(all, from, p.y);
        // One that made way needs a clear move back, or tall lanes trade places under a still hand.
        const back = turned && (to < from) !== turned.up;
        if (to === from || (back && Math.abs(p.y - turned!.y) < TURN)) return;
        turned = { up: to < from, y: p.y };
        const next = all.map(([k]) => k);
        next.splice(to, 0, ...next.splice(from, 1));
        const hidden = stage.boxKeys.filter((k) => !next.includes(k));
        stage.order = stage.orderWith([...next, ...hidden]);
        stage.relayout();
      },
      drop: () => {
        end();
        const { order } = stage;
        stage.order = was;
        if (order.join() !== was.join()) stage.arrange({ order });
        stage.relayout();
        stage.catchUp();
      },
      cancel: () => {
        end();
        stage.order = was;
        stage.relayout();
        stage.catchUp();
      },
    };
    stage.drag = drag;
    stage.over = { box: key, index: 0 };
    body.classList.add("map-bars");
    stage.relayout();
    stage.loop.jobs.add(() => {
      if (stage.drag !== drag) return false;
      stage.scrollAtEdges(drag);
      return true;
    });
    stage.loop.wake();
    return true;
  }

  // ── The days ────────────────────────────────────────────────────────────

  pan({ x, y }: Press): boolean {
    const { time } = this;
    const { stage } = time;
    const { scroller } = stage.places;
    const { body } = document;
    time.stopGliding();
    const { from } = time;
    const top = scroller.scrollTop;
    let speed = 0;
    let last = { x, t: performance.now() };
    const end = () => {
      stage.drag = null;
      body.classList.remove("map-panning");
      stage.catchUp();
    };
    const drag: Drag = {
      ...{ kind: "days", x, y, held: new Set<string>(), keeps: [] },
      move: (mx, my) => {
        const t = performance.now();
        const now = (mx - last.x) / Math.max(4, t - last.t);
        speed = speed * 0.6 + now * 0.4;
        last = { x: mx, t };
        time.show(from - (mx - x) / time.dayW);
        scroller.scrollTop = top - (my - y);
      },
      drop: () => {
        end();
        const thrown = performance.now() - last.t < 80 && !stage.loop.still;
        if (thrown && stage.view === time) time.coast(speed);
      },
      cancel: end,
    };
    stage.drag = drag;
    body.classList.add("map-panning");
    return true;
  }

  // ── Bars ────────────────────────────────────────────────────────────────

  private hold(asked: string[], part: Part, x: number, y: number): boolean {
    const { time } = this;
    const { stage } = time;
    const ids = stage.allowed(asked);
    if (!ids.length || ids[0] !== asked[0]) return false;
    time.stopGliding();
    const list = ids.flatMap((id) => {
      const card = stage.cards.get(id);
      if (!card) return [];
      return [{ id, card, x: card.p.x, y: card.p.y, w: card.p.w }];
    });
    const stiff = list.map(({ card }) => [card.k, card.c] as const);
    const was = new Map(
      ids.map((id) => [id, time.savedSpan(stage.byId.get(id)!)] as const),
    );
    const grip = clamp(
      stage.toWorld(x, y).x - list[0].x,
      0,
      Math.max(0, time.dayW * 0.5),
    );
    const { from } = time;
    const top = stage.places.scroller.scrollTop;
    const home = stage.at.cards[ids[0]].box;
    const { body } = document;

    const end = () => {
      stage.drag = null;
      stage.over = null;
      this.bars = null;
      body.classList.remove("map-bars", "map-row");
      list.forEach(({ card }, i) => {
        card.el.classList.remove("up");
        [card.k, card.c] = stiff[i];
      });
      time.tip.hide();
      this.slots.replaceChildren();
    };
    const drag: Bars = {
      ...{ kind: "bars", part, x, y, list, was, home, lane: home, by: 0 },
      now: new Map(was),
      pushed: [],
      held: new Set(ids),
      // A card with no day brings its own lane, so it has one to go to.
      keeps: [...new Set(ids.map((id) => stage.keyOf(stage.byId.get(id)!)))],
      move: (mx, my) => {
        drag.x = mx;
        drag.y = my;
        this.aim(drag, x, from, grip);
      },
      drop: () => {
        end();
        this.drop(ids, drag);
        stage.relayout();
        stage.catchUp();
      },
      cancel: () => {
        end();
        stage.relayout();
        stage.catchUp();
      },
    };
    this.bars = drag;
    stage.drag = drag;
    list.forEach(({ card }) => {
      card.k = 620;
      card.c = 44;
      card.el.classList.add("up");
    });
    body.classList.add("map-bars");
    body.classList.toggle("map-row", part === "row");
    stage.relayout();
    stage.loop.jobs.add((_, dt) => {
      if (stage.drag !== drag) return false;
      this.scrollDays(drag, dt);
      const dx = drag.x - x;
      const dy = drag.y - y + stage.places.scroller.scrollTop - top;
      this.fly(drag, dx, dy, (from - time.from) * time.dayW, grip);
      stage.scrollAtEdges(drag);
      return true;
    });
    stage.loop.wake();
    return true;
  }

  /** The days and the lane under the hand. */
  private aim(drag: Bars, x0: number, from: number, grip: number): void {
    const { time } = this;
    const { stage } = time;
    const { part, was, home, list } = drag;
    const said = JSON.stringify([drag.lane, ...drag.now]);
    const p = stage.toWorld(drag.x, drag.y);
    drag.by =
      part === "row"
        ? 0
        : Math.round((drag.x - x0) / time.dayW + time.from - from);
    const list0 = stage.at.boxes[NO_DAYS];
    const inList = list0 && p.x >= list0.x && p.y >= list0.y;
    if (part === "both") drag.lane = inList ? NO_DAYS : ownLane(drag);
    if (part === "row") {
      const over = Object.entries(stage.at.boxes).find(
        ([key, r]) =>
          key !== NO_DAYS && p.y >= r.y - 4 && p.y < r.y + r.h + 4,
      );
      drag.lane = over?.[0] ?? drag.lane;
    }
    const { lane: box } = drag;
    const other = otherLane(drag) !== null || (box !== home && box === NO_DAYS);
    stage.over = other ? { box, index: 0 } : null;
    const now = new Map<string, Span | null>();
    list.forEach(({ id }, i) => {
      now.set(id, this.spanUnder(drag, id, i, p.x - grip));
    });
    const along = time.pushedBy([...was.keys()], now);
    for (const [id, span] of along) now.set(id, span);
    drag.now = now;
    drag.pushed = [...along.keys()];
    if (said !== JSON.stringify([drag.lane, ...now])) stage.relayout();
    this.say(drag);
  }

  private spanUnder(drag: Bars, id: string, i: number, x: number): Span | null {
    const { time } = this;
    const { part, lane, was, by } = drag;
    const span = was.get(id);
    // The day it was finished is not moved by hand.
    const done = time.stage.byId.get(id)!.status === "done";
    if (done && span && part !== "first") return span;
    if (part === "both" && lane === NO_DAYS) return null;
    if (part === "row") return span ?? null;
    if (!span) {
      // Several with no day yet go one after the other.
      const a = Math.floor(time.dayAtX(x)) + i;
      const { subs } = time.stage.byId.get(id)!;
      return { a, b: a + daysGuessed(subs) - 1 };
    }
    const { a, b } = span;
    if (part === "first") return { a: Math.min(b, a + by), b };
    if (part === "last") return { a, b: Math.max(a, b + by) };
    return { a: a + by, b: b + by };
  }

  /** What letting go now would do. */
  private say(drag: Bars): void {
    const { time } = this;
    const { stage } = time;
    const { part, home, list, now } = drag;
    const { id, card } = list[0];
    const along = drag.pushed.length;
    const more = along ? `<em>moves ${along} more</em>` : "";
    const r = card.el.getBoundingClientRect();
    const color = stage.boxColor(home);
    if (part === "row") {
      const other = otherLane(drag);
      const to = stage.boxName(other ?? home);
      const html = `<b>${esc(to)}</b><p>${other === null ? "Where it is now" : tasksSaid(list.length)}</p>`;
      const at = around(drag.x, drag.y, 16);
      return time.tip.show(html, at, stage.boxColor(other ?? home), true);
    }
    const span = now.get(id);
    if (!span) return time.tip.show("<b>No days</b>", r, color, true);
    const several = list.length > 1 ? `<em>${tasksSaid(list.length)}</em>` : "";
    const first = time.links.find(([before, then]) => {
      const task = stage.byId.get(before)!;
      if (then !== id || drag.held.has(before)) return false;
      const end = time.spanOf(task);
      return task.status !== "done" && end && end.b >= span.a;
    });
    const title = first && esc(short(stage.byId.get(first[0])!.title, 30));
    const early = title
      ? `<p class="bad">Starts before "${title}" ends</p>`
      : "";
    time.tip.show(
      `<b>${time.spanName(span)}</b><p>${daysSaid(daysIn(span))}${several}${more}</p>${early}`,
      r,
      color,
      true,
    );
  }

  /** Held at a side of the page, the days go by under it. */
  private scrollDays(drag: Bars, dt: number): void {
    const { time } = this;
    const { stage } = time;
    if (drag.part === "row" || drag.lane === NO_DAYS) return;
    const W = time.right;
    const { x } = stage.toWorld(drag.x, drag.y);
    const near = time.left + 26;
    // Coming from the list, it has not been over the days yet.
    if (x > W && drag.home === NO_DAYS) return;
    const right = x > W - SIDE ? x - W + SIDE : 0;
    const by = x < near ? x - near : right;
    if (!by) return;
    const step = (clamp(by, -SIDE, SIDE) * dt * 9) / time.dayW;
    time.show(time.from + step);
    drag.move(drag.x, drag.y);
  }

  private fly(
    drag: Bars,
    dx: number,
    dy: number,
    panned: number,
    grip: number,
  ): void {
    const { time } = this;
    const { stage } = time;
    const { part, list, was, now } = drag;
    const { x: px } = stage.toWorld(drag.x, drag.y);
    list.forEach(({ id, card, x, y, w }, i) => {
      if (part === "last") {
        const wide = Math.max(8, w + dx - panned);
        return card.to({ x: x + panned, w: wide }, { snap: true });
      }
      if (part === "first") {
        const end = x + w + panned;
        const at = Math.min(end - 8, x + dx);
        return card.to({ x: at, w: end - at }, { snap: true });
      }
      if (part === "row") return card.to({ x: x + panned, y: y + dy + i * 3 });
      // Up and down it stays on its line, until it is over the list of what has no days.
      if (was.get(id)) {
        const up = drag.lane === NO_DAYS ? y + dy : (stage.at.cards[id]?.y ?? y);
        return card.to({ x: x + dx, y: up, s: 1.03 });
      }
      // No bar yet: under the hand, as long as it will be.
      const span = now.get(id);
      const wide = span ? daysIn(span) * time.dayW - 3 : w;
      card.to({ x: px - grip, y: y + dy + i * 3, w: wide, s: 1.03 });
    });
  }

  /** The empty places of what is in the hand. */
  drawSlots(): void {
    const { slots, time } = this;
    const { stage } = time;
    const { bars } = this;
    const moves = bars?.part === "both";
    const ids = moves ? bars.list.slice(0, 40).map(({ id }) => id) : [];
    const there = ids.filter((id) => stage.at.cards[id]);
    while (slots.children.length > there.length) slots.lastChild!.remove();
    while (slots.children.length < there.length) slots.append(make("bslot"));
    there.forEach((id, i) => {
      const r = stage.at.cards[id];
      const { style } = slots.children[i] as HTMLElement;
      const color = stage.colorOf(stage.byId.get(id)!.labels[0]);
      style.cssText =
        `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;` +
        `opacity:${r.hidden ? 0 : 1};--tc:${color}`;
    });
  }

  private drop(ids: string[], drag: Bars): void {
    const { time } = this;
    const { stage } = time;
    const { divide } = stage.choices;
    const { part, was, now, pushed: along, by } = drag;
    const to = otherLane(drag);
    // Another step can be somebody else's to say.
    const asked = ids.filter(
      (id) => to !== null && stage.keyOf(stage.byId.get(id)!) !== to,
    );
    const free = new Set(stage.allowed(asked, divide === "step"));
    const changes: CardChange[] = [];
    for (const [id, span] of now) {
      const task = stage.byId.get(id)!;
      const before = time.savedSpan(task);
      const stays = before?.a === span?.a && before?.b === span?.b;
      const change: CardChange = {
        ...(stays ? { id } : time.toSpan(id, span)),
        ...(free.has(id)
          ? boxChange(task, to!, divide, stage.data.ranks)
          : {}),
      };
      if (Object.keys(change).length > 1) changes.push(change);
    }
    if (!changes.length) return;

    const first = ids[0];
    const span = now.get(first);
    const some = tasksSaid(ids.length);
    const lane = free.size ? ` to ${stage.boxName(to!)}` : "";
    const days = `${daysSaid(Math.abs(by))} ${by > 0 ? "later" : "sooner"}`;
    const what = !span
      ? `${some} with no days`
      : part === "first" || part === "last"
        ? `${daysSaid(daysIn(span))} now`
        : !was.get(first)
          ? `${some}${lane} from ${time.dayName(span.a).replace(/^To/, "to")}`
          : lane
            ? some + lane
            : by
              ? `${some} ${days}`
              : "Room made";
    stage.change(changes, what + alongSaid(along.length));
    stage.letPickedGo();
    if (ids.length < 12) {
      // Once they are drawn where they landed.
      requestAnimationFrame(() => ids.forEach((id) => stage.land(id)));
    }
  }

  // ── The day it is due ──────────────────────────────────────────────────

  /** Only the flag moves: the days it is worked on stay. */
  private holdFlag(id: string, x: number, y: number): boolean {
    const { time } = this;
    const { stage, flags } = time;
    const day = flags.dayOf(id);
    if (day === null || !stage.allowed([id]).length) return false;
    const { body } = document;
    const { from } = time;
    time.stopGliding();
    const end = () => {
      flags.held = null;
      stage.drag = null;
      body.classList.remove("map-bars");
      time.leaveIt();
      stage.relayout();
      stage.catchUp();
    };
    const drag: Drag = {
      ...{ kind: "flag", x, y, held: new Set<string>(), keeps: [] },
      move: (mx, my) => {
        const by = Math.round((mx - x) / time.dayW + time.from - from);
        flags.held = { id, day: day + by };
        flags.draw();
        const { title } = stage.byId.get(id)!;
        const name = time.dayName(day + by).replace(/^To/, "to");
        time.sayAt(`<b>Due ${name}</b><p>${esc(short(title))}</p>`, mx, my);
      },
      drop: () => {
        const to = flags.held?.day ?? day;
        flags.held = null;
        if (to !== day) {
          const { due } = stage.byId.get(id)!;
          const name = time.dayName(to).replace(/^To/, "to");
          stage.change(
            [{ id, due: onDay(stage.dayAt(to), due) }],
            `Due ${name}`,
          );
        }
        end();
      },
      cancel: end,
    };
    stage.drag = drag;
    body.classList.add("map-bars");
    return true;
  }

  // ── A new arrow ─────────────────────────────────────────────────────────

  /** From a dot of a bar to the line of the one that comes next, or before. */
  private tie(from: string, back: boolean, x: number, y: number): boolean {
    const { time } = this;
    const { stage, arrows, tip } = time;
    if (!stage.allowed([from]).length) return false;
    const { body } = document;
    const g = document.createElementNS(SVG, "g");
    const line = document.createElementNS(SVG, "path");
    const head = document.createElementNS(SVG, "path");
    g.setAttribute("class", "wire live on");
    line.setAttribute("class", "ln2");
    head.setAttribute("class", "tipp");
    g.append(line, head);
    const { title, labels } = stage.byId.get(from)!;
    g.style.setProperty("--tc", stage.colorOf(labels[0]));
    arrows.el.append(g);
    body.classList.add("map-tying");
    time.light(new Set([from]));

    let to: string | null = null;
    let no: string | null = null;
    const over = (id: string | null) => {
      if (to) stage.cards.get(to)?.el.classList.remove("aimed", "no");
      to = id;
      no = id && (back ? arrows.refusal(id, from) : arrows.refusal(from, id));
      const el = id ? stage.cards.get(id)?.el : null;
      el?.classList.add("aimed");
      el?.classList.toggle("no", no !== null);
      g.classList.toggle("bad", no !== null);
      time.light(new Set(id ? [from, id] : [from]));
    };
    const end = () => {
      over(null);
      g.remove();
      body.classList.remove("map-tying");
      stage.drag = null;
      time.leaveIt();
    };
    const drag: Drag = {
      ...{ kind: "arrow", x, y, held: new Set<string>(), keeps: [] },
      move: (mx, my) => {
        drag.x = mx;
        drag.y = my;
        // The whole line of a task takes it, its name too.
        const p = stage.toWorld(mx, my);
        const id = p.x < time.right ? time.names.rowAt(p.y) : null;
        const next = id && id !== from ? id : null;
        if (next !== to) over(next === DRAFT_ID ? null : next);
        time.names.point(to);
        const html = !to
          ? `<b>${esc(short(title))}</b><p>Drop it on the line of the task that comes ${back ? "before" : "next"}</p>`
          : no
            ? `<b>${no}</b>`
            : `<b>${esc(short(stage.byId.get(to)!.title))}</b><p>comes ${back ? "before" : "after"} ${esc(short(title))}</p>`;
        time.sayAt(html, mx, my);
      },
      drop: () => {
        const [then, refused] = [to, no];
        end();
        if (refused) stage.host.say(refused);
        else if (then) arrows.join(back ? then : from, back ? from : then);
        stage.catchUp();
      },
      cancel: () => {
        end();
        stage.catchUp();
      },
    };
    stage.drag = drag;
    tip.hide();
    stage.loop.jobs.add(() => {
      if (stage.drag !== drag) return false;
      const own = arrows.edge(from, !back);
      const other =
        (to && arrows.edge(to, back)) || stage.toWorld(drag.x, drag.y);
      if (!own) return true;
      const [s, e] = back ? [other, own] : [own, other];
      line.setAttribute("d", curve(s, e));
      head.setAttribute("d", point(e));
      return true;
    });
    stage.loop.wake();
    return true;
  }
}
