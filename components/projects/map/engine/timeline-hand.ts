// What a hand does on the timeline: bars to other days or another lane, their ends, a whole lane, new arrows, and the days themselves.

import { daysGuessed, daysIn, type Span } from "@/lib/project-timeline";
import { boxChange, type CardChange } from "@/lib/project-map";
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
import { curve, point } from "./timeline-arrows";
import type { MapTask } from "./types";

/** "both" moves the whole bar, "days" a whole lane of them, which stays where it is up and down. */
type Part = "first" | "last" | "both" | "days";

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

/** The lane the first card in the hand belongs to. One with no days belongs to the lane it would have. */
const ownLane = ({ home, keeps }: Bars): string =>
  home === NO_DAYS ? keeps[0] : home;

/** The lane it is over when that is another one, so everything in the hand goes to it. */
const otherLane = (bars: Bars): string | null =>
  bars.part !== "both" || bars.lane === NO_DAYS || bars.lane === ownLane(bars)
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

  /** Something is in the hand that could lose its days, or get some. */
  get carries(): boolean {
    return this.bars?.part === "both";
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
    if (!id && box === undefined) return this.pan(press);
    if (!stage.data.canEdit) {
      if (!id) return this.pan(press);
      return stage.allowed([id]).length > 0;
    }
    if (id) {
      // Too small to hit by accident: a finger taps the bar first.
      if (!touch && el.closest(".tie")) return this.tie(id, x, y);
      const end = !touch && el.closest(".end");
      if (end) {
        return this.hold([id], end.matches(".first") ? "first" : "last", x, y);
      }
      const { picked } = stage;
      if (!picked.has(id)) stage.letPickedGo();
      const rest = [...picked].filter((o) => o !== id && stage.at.cards[o]);
      return this.hold([id, ...rest], "both", x, y);
    }
    if (box === NO_DAYS) return false;
    const all = [...this.time.bars.keys()].filter(
      (one) => stage.at.cards[one].box === box && one !== DRAFT_ID,
    );
    return this.hold(all, "days", x, y);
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
      Math.max(0, time.dayW * 0.8),
    );
    const { from } = time;
    const top = stage.places.scroller.scrollTop;
    const home = stage.at.cards[ids[0]].box;
    const { body } = document;

    const end = () => {
      stage.drag = null;
      stage.over = null;
      this.bars = null;
      body.classList.remove("map-bars");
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
    stage.relayout();
    stage.loop.jobs.add((_, dt) => {
      if (stage.drag !== drag) return false;
      this.scrollDays(drag, dt);
      const dx = drag.x - x;
      const dy = drag.y - y + stage.places.scroller.scrollTop - top;
      this.fly(drag, dx, dy, (from - time.from) * time.dayW, grip);
      if (part !== "days") stage.scrollAtEdges(drag);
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
    drag.by = Math.round((drag.x - x0) / time.dayW + time.from - from);
    if (part === "both") {
      const over = Object.entries(stage.at.boxes).find(
        ([, r]) => p.y >= r.y - 3 && p.y < r.y + r.h + 3,
      );
      const lane = over?.[0] ?? ownLane(drag);
      // Joined by arrows is not somewhere a card can be put.
      const bound = stage.choices.arrows && lane !== NO_DAYS;
      drag.lane = bound ? ownLane(drag) : lane;
      const { lane: box } = drag;
      const other = otherLane(drag) ?? (box !== home && box === NO_DAYS);
      stage.over = other ? { box, index: 0 } : null;
    }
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
    if (!span) {
      // Several with no day yet go one after the other.
      const a = Math.round(time.dayAtX(x)) + i;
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
    const { part, home, by, list, now } = drag;
    const { id, card } = list[0];
    const along = drag.pushed.length;
    const more = along ? `<em>moves ${along} more</em>` : "";
    const r = card.el.getBoundingClientRect();
    const color = stage.boxColor(home);
    if (part === "days") {
      const how = by
        ? `${daysSaid(Math.abs(by))} ${by > 0 ? "later" : "sooner"}`
        : "Same days";
      const html = `<b>${esc(stage.boxName(home))}</b><p>${how}${more}</p>`;
      const name = stage.boxes.get(stage.boxId(home))?.el.firstElementChild;
      return time.tip.show(html, name!.getBoundingClientRect(), color, true);
    }
    const span = now.get(id);
    if (!span) return time.tip.show("<b>No days</b>", r, color, true);
    const other = otherLane(drag);
    const where = other === null ? "" : ` in ${esc(stage.boxName(other))}`;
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
      `<b>${time.spanName(span)}</b><p>${daysSaid(daysIn(span))}${where}${several}${more}</p>${early}`,
      r,
      color,
      true,
    );
  }

  /** Held at a side of the page, the days go by under it. */
  private scrollDays(drag: Bars, dt: number): void {
    const { time } = this;
    const { stage } = time;
    const W = stage.places.scroller.clientWidth;
    const { x } = stage.toWorld(drag.x, drag.y);
    const near = time.left + 26;
    const right = x > W - SIDE ? x - W + SIDE : 0;
    const by = x < near && drag.part !== "days" ? x - near : right;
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
      if (part === "days") {
        const { y: row } = stage.at.cards[id] ?? { y };
        return card.to({ x: x + dx, y: row });
      }
      if (was.get(id)) return card.to({ x: x + dx, y: y + dy, s: 1.03 });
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
    const moves = bars && (bars.part === "both" || bars.part === "days");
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
        ...(free.has(id) ? boxChange(task, to!, divide) : {}),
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

  /** From the dot of a bar to the one that comes next. */
  private tie(from: string, x: number, y: number): boolean {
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
      no = id && arrows.refusal(from, id);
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
        const el = document.elementFromPoint(mx, my);
        const id = el?.closest<HTMLElement>(".mc")?.dataset.id ?? null;
        const next = id && id !== from && time.bars.has(id) ? id : null;
        if (next !== to) over(next === DRAFT_ID ? null : next);
        const html = !to
          ? `<b>${esc(short(title))}</b><p>Drop it on the task that comes next</p>`
          : no
            ? `<b>${no}</b>`
            : `<b>${esc(short(stage.byId.get(to)!.title))}</b><p>comes after ${esc(short(title))}</p>`;
        time.sayAt(html, mx, my);
      },
      drop: () => {
        const [then, refused] = [to, no];
        end();
        if (refused) stage.host.say(refused);
        else if (then) arrows.join(from, then);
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
      const s = arrows.edge(from, true);
      const e = (to && arrows.edge(to, false)) || stage.toWorld(drag.x, drag.y);
      if (!s) return true;
      line.setAttribute("d", curve(s, e));
      head.setAttribute("d", point(e));
      return true;
    });
    stage.loop.wake();
    return true;
  }
}
