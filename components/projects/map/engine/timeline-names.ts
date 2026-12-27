// The names of the timeline: every task has a line of its own, its whole name at the left of it and its bar on the right.
//
// A name is a handle as well: dragged up or down it takes the task to another
// lane. It goes up and down with its bar, so the two are never apart.

import { isLate } from "@/lib/task-dates";
import { esc, make } from "./dom";
import { DRAFT_ID } from "./stage";
import type { Timeline } from "./timeline";
import type { MapTask } from "./types";

/** Heights of a line: a name of one line of words, and one of two. */
const LINE = 27;
const TWO = 39;
/** Height of a bar inside its line. */
export const BAR = 20;
const WEIGHT = 500;
const SIZE = 12.5;

/** Where a line is on the page. */
export type Row = { y: number; h: number };

export class Names {
  readonly el = make("tns");
  /** The line under the mouse, all the way across. */
  private readonly band = make("rowl");
  private readonly names = new Map<string, HTMLElement>();
  rows = new Map<string, Row>();
  private pointed: string | null = null;

  constructor(private readonly time: Timeline) {
    this.el.append(this.band);
  }

  clear(): void {
    for (const el of this.names.values()) el.remove();
    this.names.clear();
    this.rows.clear();
    this.point(null);
    this.el.remove();
  }

  /** Room for the words, between the edge and the bars. */
  private get room(): number {
    const { left, side, few } = this.time;
    return left - side - (few ? 26 : 58);
  }

  heightOf({ title, id }: MapTask): number {
    const { letters } = this.time.stage;
    const font = letters.font(WEIGHT, SIZE);
    const words = title || (id === DRAFT_ID ? " " : "Untitled");
    return letters.lines(words, this.room, font) > 1 ? TWO : LINE;
  }

  rowAt(y: number): string | null {
    for (const [id, row] of this.rows) {
      if (y >= row.y && y < row.y + row.h) return id;
    }
    return null;
  }

  /** After the bars have got their places. */
  write(): void {
    const { stage, left, side } = this.time;
    this.el.style.setProperty("--nw", `${left - side - 10}px`);
    this.el.style.setProperty("--rw", `${this.time.right}px`);
    for (const [id, row] of this.rows) {
      const task = stage.byId.get(id)!;
      let el = this.names.get(id);
      if (!el) {
        el = make("tn");
        el.dataset.id = id;
        this.names.set(id, el);
        this.el.append(el);
      }
      const { title, subs, subsDone, status } = task;
      const steps = subs ? `<small>${subsDone}/${subs}</small>` : "";
      const html = `<i></i><span>${esc(title) || "&nbsp;"}</span>${steps}`;
      if (el.dataset.said !== html) {
        el.dataset.said = html;
        el.innerHTML = html;
      }
      el.style.height = `${row.h}px`;
      el.style.setProperty("--tc", stage.colorOf(task.labels[0]));
      const { classList: cl } = el;
      cl.toggle("doing", status === "doing");
      cl.toggle("done", status === "done");
      cl.toggle("late", isLate(task, stage.data.today));
      cl.toggle("sel", stage.picked.has(id));
      cl.toggle("phantom", id === DRAFT_ID);
      cl.toggle("up", Boolean(stage.drag?.held.has(id)));
    }
    for (const [id, el] of this.names) {
      if (this.rows.has(id)) continue;
      el.remove();
      this.names.delete(id);
    }
    if (this.pointed && !this.rows.has(this.pointed)) this.point(null);
    else this.point(this.pointed);
  }

  /** Beside their bars, wherever those are on this frame. */
  draw(): void {
    const { stage } = this.time;
    for (const [id, el] of this.names) {
      const card = stage.cards.get(id);
      const row = this.rows.get(id);
      if (!card || !row) continue;
      const y = card.p.y - (row.h - BAR) / 2;
      el.style.transform = `translateY(${y.toFixed(1)}px)`;
    }
  }

  point(id: string | null): void {
    const row = id && this.rows.get(id);
    if (this.pointed && this.pointed !== id) {
      this.names.get(this.pointed)?.classList.remove("at");
    }
    this.pointed = row ? id : null;
    this.band.style.opacity = row ? "1" : "0";
    if (!row) return;
    this.band.style.transform = `translateY(${row.y}px)`;
    this.band.style.height = `${row.h}px`;
    this.names.get(id)?.classList.add("at");
  }

  /** Only what belongs together stays bright. */
  light(ids: ReadonlySet<string> | null): void {
    for (const [id, el] of this.names) {
      el.classList.toggle("on", Boolean(ids?.has(id)));
    }
  }
}
