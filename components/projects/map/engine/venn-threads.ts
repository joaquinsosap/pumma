// The lines between tags that have tasks in common, and how many those are.

import { pairOf } from "@/lib/project-venn";
import { one, svg } from "./dom";
import type { Venn } from "./venn";

type Thread = { el: SVGElement; a: string; b: string; n: number };

export class Threads {
  readonly el = svg("g");
  private readonly drawn = new Map<string, Thread>();

  constructor(private readonly venn: Venn) {}

  /** Counts again. Where they run is for `draw`. */
  count(): void {
    const { stage } = this.venn;
    const pairs = new Map<string, { a: string; b: string; n: number }>();
    for (const task of stage.byId.values()) {
      if (!stage.shows(task)) continue;
      task.labels.forEach((a, i) => {
        for (const b of task.labels.slice(i + 1)) {
          const pair = pairOf(a, b);
          const n = (pairs.get(pair)?.n ?? 0) + 1;
          pairs.set(pair, { a, b, n });
        }
      });
    }
    for (const [pair, { a, b, n }] of pairs) {
      let thread = this.drawn.get(pair);
      if (!thread) {
        const el = svg("g", "thread");
        el.innerHTML =
          '<path/><circle r="10"/><text text-anchor="middle" dy="4"/>';
        this.el.append(el);
        thread = { el, a, b, n: 0 };
        this.drawn.set(pair, thread);
      }
      if (thread.n === n) continue;
      thread.n = n;
      one(thread.el, "text").textContent = String(n);
      const width = 1.2 + Math.min(5, n) * 0.9;
      one(thread.el, "path").style.strokeWidth = String(width);
    }
    for (const [pair, { el }] of this.drawn) {
      if (pairs.has(pair)) continue;
      el.remove();
      this.drawn.delete(pair);
    }
  }

  /** From the middle of one tag to the middle of the other, wherever they are on their way. */
  draw(): void {
    const { stage } = this.venn;
    for (const { el, a, b } of this.drawn.values()) {
      const from = stage.boxes.get(stage.boxId(a))?.p;
      const to = stage.boxes.get(stage.boxId(b))?.p;
      if (!from || !to) continue;
      const x0 = from.x + from.w / 2;
      const y0 = from.y + from.h / 2;
      const x1 = to.x + to.w / 2;
      const y1 = to.y + to.h / 2;
      const qx = (x0 + x1) / 2 - (y1 - y0) * 0.2;
      const qy = (y0 + y1) / 2 + (x1 - x0) * 0.2;
      const x = ((x0 + 2 * qx + x1) / 4).toFixed(1);
      const y = ((y0 + 2 * qy + y1) / 4).toFixed(1);
      const [path, circle, text] = el.children;
      const point = (px: number, py: number) =>
        `${px.toFixed(1)} ${py.toFixed(1)}`;
      path.setAttribute(
        "d",
        `M${point(x0, y0)}Q${point(qx, qy)} ${point(x1, y1)}`,
      );
      circle.setAttribute("cx", x);
      circle.setAttribute("cy", y);
      text.setAttribute("x", x);
      text.setAttribute("y", y);
    }
  }

  /** The tags this one has tasks in common with, the most first. */
  of(key: string): { key: string; n: number }[] {
    return [...this.drawn.values()]
      .filter(({ a, b }) => a === key || b === key)
      .map(({ a, b, n }) => ({ key: a === key ? b : a, n }))
      .sort((one, two) => two.n - one.n);
  }

  /** Only this tag's own stay bright. */
  light(key: string | null): void {
    for (const { el, a, b } of this.drawn.values()) {
      el.classList.toggle("on", key !== null && (a === key || b === key));
    }
  }

  clear(): void {
    this.drawn.clear();
    this.el.replaceChildren();
  }
}
