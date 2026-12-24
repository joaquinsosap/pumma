// The flags of the timeline: the day each task is due, apart from the days it is worked on.
//
// They stand over the bars and not inside them, because a bar that is dragged
// leaves its flag where it is. The red stripes are here too: the part of a bar
// that runs past its flag, or past the day the whole project is due.

import { isLate } from "@/lib/task-dates";
import { make, one } from "./dom";
import { HEAD, type Timeline } from "./timeline";
import { DRAFT_ID } from "./stage";

/** A bar lower than this is in a folded lane, too thin for a flag. */
const LOW = 15;
/** Room for the flag itself, right of its day. */
export const FLAG_W = 12;

type Flag = { el: HTMLElement; drawn: string };

export class Flags {
  readonly el = make("flags");
  private readonly flags = new Map<string, Flag>();
  /** The one in the hand, and the day it is over. */
  held: { id: string; day: number } | null = null;

  constructor(private readonly time: Timeline) {}

  clear(): void {
    this.el.replaceChildren();
    this.flags.clear();
    this.el.remove();
    this.held = null;
  }

  size(width: number, height: number, left: number): void {
    this.el.style.cssText =
      `width:${width}px;height:${height}px;` +
      `clip-path:inset(${HEAD}px 0 0 ${left}px)`;
  }

  /** The day a task is due, counted from today. In the hand it is where the hand says. */
  dayOf(id: string): number | null {
    if (this.held?.id === id) return this.held.day;
    const { stage } = this.time;
    const task = stage.byId.get(id);
    return task?.due && task.status !== "done" ? stage.away(task.due) : null;
  }

  /** The last day this task may run without a stripe. */
  lastOf(id: string): number {
    const { stage } = this.time;
    if (stage.byId.get(id)?.status === "done") return Infinity;
    const { due } = stage.data;
    const project = due ? stage.away(due) : Infinity;
    return Math.min(this.dayOf(id) ?? Infinity, project);
  }

  draw(): void {
    const { time } = this;
    const { stage } = time;
    if (stage.view !== time) return;
    const seen = new Set<string>();
    for (const [id, bar] of time.bars) {
      const card = stage.cards.get(id);
      const r = stage.at.cards[id];
      if (!card || !r || r.h < LOW) continue;
      const day = this.dayOf(id);
      const last = this.lastOf(id);
      if (day === null && bar.b <= last) continue;
      seen.add(id);
      const { p } = card;
      const shown = stage.drag?.held.has(id) || !r.hidden;
      const from = shown ? p.x : time.x(bar.a);
      const to = shown ? p.x + p.w : time.x(bar.b + 1);
      // The line to the flag begins after the words, when those are longer than the bar.
      const line = Math.max(to, from + time.wordsEnd(id) + 5);
      const past = Math.max(from, time.x(last + 1));
      const x = day === null ? null : time.x(day + 1);
      const late = isLate(stage.byId.get(id)!, stage.data.today);
      this.put(id, {
        y: p.y,
        h: p.h,
        x,
        red: late || (day !== null && bar.b > day),
        lead: x !== null && x - line > 4 ? { x: line, w: x - line } : null,
        past: to - past > 2 ? { x: past, w: to - past } : null,
      });
    }
    for (const [id, { el }] of this.flags) {
      if (seen.has(id)) continue;
      el.remove();
      this.flags.delete(id);
    }
  }

  private put(
    id: string,
    at: {
      y: number;
      h: number;
      x: number | null;
      red: boolean;
      lead: { x: number; w: number } | null;
      past: { x: number; w: number } | null;
    },
  ): void {
    const drawn = JSON.stringify(at, (_, v) =>
      typeof v === "number" ? Math.round(v * 10) / 10 : v,
    );
    let flag = this.flags.get(id);
    if (!flag) {
      const el = make("fl", "<s></s><i></i><b></b>");
      flag = { el, drawn: "" };
      this.flags.set(id, flag);
      this.el.append(el);
    }
    if (flag.drawn === drawn) return;
    flag.drawn = drawn;
    const { el } = flag;
    el.classList.toggle("red", at.red);
    el.style.transform = `translateY(${at.y.toFixed(1)}px)`;
    el.style.height = `${at.h.toFixed(1)}px`;
    const piece = (name: string, box: { x: number; w?: number } | null) => {
      const { style } = one(el, name);
      style.display = box ? "" : "none";
      if (!box) return;
      style.transform = `translateX(${box.x.toFixed(1)}px)`;
      if (box.w !== undefined) style.width = `${box.w.toFixed(1)}px`;
    };
    piece("s", at.past);
    piece("i", at.lead);
    piece("b", at.x === null ? null : { x: at.x });
    const pole = one(el, "b");
    if (id !== DRAFT_ID) pole.dataset.flag = id;
  }

  /** Only what belongs together stays bright. */
  light(ids: ReadonlySet<string> | null): void {
    for (const [id, { el }] of this.flags) {
      el.classList.toggle("on", Boolean(ids?.has(id)));
    }
  }
}
