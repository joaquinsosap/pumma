// The strip under the timeline: how many tasks run on each day, and which days show above.

import { busyDays } from "@/lib/project-timeline";
import { TO_SORT } from "@/lib/project-map";
import { esc, make, one } from "./dom";
import { clamp } from "./spring";
import { MONTHS } from "./stage";
import type { Timeline } from "./timeline";
import { around } from "./tip";

/** The most tags a day's list names. */
const NAMED = 7;

export class Strip {
  private readonly el = make(
    "mini",
    '<svg preserveAspectRatio="none" aria-hidden="true"></svg><div class="mm"></div><div class="mwin"><i></i><i></i></div>',
  );
  private days = new Map<number, Map<string, number>>();
  private drawn = "";

  constructor(private readonly time: Timeline) {}

  enter(signal: AbortSignal): void {
    this.time.stage.places.week.append(this.el);
    this.el.addEventListener("pointerdown", this.onDown, { signal });
    this.el.addEventListener("pointermove", this.onPoint, { signal });
    this.el.addEventListener("pointerleave", () => this.time.tip.hide(), {
      signal,
    });
  }

  leave(): void {
    this.el.remove();
  }

  draw(): void {
    const { stage, bars, low, high } = this.time;
    const running = [...bars].flatMap(([id, { a, b }]) => {
      const task = stage.byId.get(id)!;
      if (task.status === "done") return [];
      const span = { a: Math.max(a, low), b: Math.min(b, high) };
      return [{ ...span, key: task.labels[0] ?? TO_SORT }];
    });
    this.days = busyDays(running);
    const many = [...this.days.values()].map(total);
    const top = Math.max(4, ...many);
    let html = "";
    for (const [n, day] of this.days) {
      let y = top;
      for (const key of stage.boxKeys) {
        const count = day.get(key);
        if (!count) continue;
        y -= count;
        html += `<rect x="${n - low + 0.08}" y="${y}" width=".84" height="${count}" style="fill:${stage.colorOf(key)}"/>`;
      }
    }
    const { today } = stage.data;
    const drawn = [today, low, high, top, html].join();
    if (this.drawn === drawn) return;
    this.drawn = drawn;
    const picture = one<SVGElement>(this.el, "svg");
    picture.setAttribute("viewBox", `0 0 ${high - low} ${top}`);
    picture.innerHTML = html;
    one(this.el, ".mm").innerHTML = this.months();
  }

  private months(): string {
    const { stage, low, high } = this.time;
    const long = high - low > 500;
    let html = "";
    for (let n = low; n <= high; n++) {
      const [, month, day] = stage.dayAt(n).split("-").map(Number);
      if (n && (day !== 1 || (long && month % 3 !== 1))) continue;
      const at = ((n - low) / (high - low)) * 100;
      // Its name would be written over the month's.
      const close = n && Math.abs(n) < (high - low) * 0.05;
      if (close) continue;
      html += `<span class="${n ? "" : "now"}" style="left:${at.toFixed(2)}%">${n ? MONTHS[month - 1] : "Today"}</span>`;
    }
    return html;
  }

  /** The frame around the days that show. */
  place(): void {
    const { low, high, from, showing } = this.time;
    const part = (day: number) => ((day - low) / (high - low)) * 100;
    const { style } = one(this.el, ".mwin");
    style.left = `${clamp(part(from), 0, 98)}%`;
    style.right = `${clamp(100 - part(from + showing), 0, 98)}%`;
  }

  private dayAt(x: number): number {
    const r = this.el.getBoundingClientRect();
    const { low, high } = this.time;
    return low + ((x - r.left) / r.width) * (high - low);
  }

  dayHtml(n: number): string {
    const { time } = this;
    const { stage } = time;
    const day = this.days.get(n);
    const name = `<b>${time.dayName(n)}</b>`;
    if (!day) return `${name}<p>Nothing that day</p>`;
    const lines = [...day]
      .sort(([, a], [, b]) => b - a)
      .slice(0, NAMED)
      .map(([key, count]) => {
        const color = stage.colorOf(key);
        return `<span style="--k:${color}"><i></i>${esc(stage.tagName(key))}<em>${count}</em></span>`;
      });
    return `${name}<p>${total(day)} going</p><div class="tl">${lines.join("")}</div>`;
  }

  private onPoint = (e: PointerEvent) => {
    const { time } = this;
    if (e.buttons || e.pointerType === "touch" || time.stage.drag) return;
    const { top, bottom } = this.el.getBoundingClientRect();
    const html = this.dayHtml(Math.floor(this.dayAt(e.clientX)));
    const at = { ...around(e.clientX, 0), top, bottom };
    time.tip.show(html, at, "var(--life-now)", true);
  };

  /** The frame is dragged to other days, or by one of its ends to more or fewer of them. */
  private onDown = (e: PointerEvent) => {
    if (e.button) return;
    e.preventDefault();
    const { time, el } = this;
    const { stage } = time;
    time.tip.hide();
    time.stopGliding();
    el.setPointerCapture(e.pointerId);
    const target = e.target as Element;
    const end = target.closest(".mwin i");
    const side = !end ? null : end.previousElementSibling ? "last" : "first";
    const at = this.dayAt(e.clientX);
    let off = at - time.from;
    if (!target.closest(".mwin")) {
      off = time.showing / 2;
      time.glide({ from: at - off });
    }
    const move = (ev: PointerEvent) => {
      time.stopGliding();
      const day = this.dayAt(ev.clientX);
      if (!side) return time.show(day - off);
      if (stage.choices.zoom) stage.host.choose({ zoom: "" });
      const { from, showing, dayW } = time;
      const room = showing * dayW;
      if (side === "last") {
        return time.show(from, room / Math.max(5, day - from));
      }
      const last = from + showing;
      const wide = clamp(room / Math.max(5, last - day), 7, 150);
      time.show(last - room / wide, wide);
    };
    const done = new AbortController();
    const { signal } = done;
    const up = () => {
      done.abort();
      stage.relayout();
    };
    el.addEventListener("pointermove", move, { signal });
    el.addEventListener("pointerup", up, { signal });
    el.addEventListener("pointercancel", up, { signal });
  };
}

const total = (day: ReadonlyMap<string, number>): number =>
  [...day.values()].reduce((a, b) => a + b, 0);
