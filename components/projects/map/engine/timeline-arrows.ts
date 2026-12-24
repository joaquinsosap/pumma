// The arrows of the timeline: from the end of a bar to the start of the one that waits for it.

import { AFTER_MAX, chainOf, closesCircle } from "@/lib/project-timeline";
import type { CardChange } from "@/lib/project-map";
import { esc } from "./dom";
import { DRAFT_ID, type Point } from "./stage";
import { short, type Timeline } from "./timeline";
import { around } from "./tip";

const SVG = "http://www.w3.org/2000/svg";

function svg(name: string, className: string): SVGElement {
  const el = document.createElementNS(SVG, name);
  el.setAttribute("class", className);
  return el;
}

type Wire = { g: SVGElement; wide: Element; line: Element; tip: Element };

const keyOf = (before: string, then: string) => `${before}>${then}`;
const ends = (key: string) => key.split(">") as [string, string];
const n = (v: number) => v.toFixed(1);

/** From one place to another, leaving and arriving flat. */
export function curve(s: Point, e: Point): string {
  const dx = e.x - s.x;
  const from = `M${n(s.x)} ${n(s.y)}`;
  if (Math.abs(e.y - s.y) < 2 && dx < 16)
    return `${from}L${n(e.x - 3)} ${n(e.y)}`;
  const k = Math.max(13, Math.min(80, Math.abs(dx) * 0.5));
  return (
    `${from}C${n(s.x + k)} ${n(s.y)} ` +
    `${n(e.x - k - 5)} ${n(e.y)} ${n(e.x - 5)} ${n(e.y)}`
  );
}

export const point = ({ x, y }: Point): string =>
  `M${n(x - 8)} ${n(y - 4.5)}L${n(x - 0.5)} ${n(y)}L${n(x - 8)} ${n(y + 4.5)}Z`;

export class Arrows {
  readonly el = svg("svg", "wires");
  private readonly wires = new Map<string, Wire>();
  private lit: ReadonlySet<string> | null = null;
  /** The one just made, which runs for a moment. */
  private born = "";

  constructor(private readonly time: Timeline) {}

  enter(signal: AbortSignal): void {
    this.el.addEventListener("click", this.onClick, { signal });
  }

  clear(): void {
    this.el.replaceChildren();
    this.wires.clear();
    this.el.remove();
  }

  size(width: number, height: number, head: number, left: number): void {
    this.el.style.cssText =
      `width:${width}px;height:${height}px;` +
      `clip-path:inset(${head}px 0 0 ${left}px)`;
  }

  /** Where a bar ends or begins, the way it stands on this frame. Also when that is off the screen. */
  edge(id: string, end: boolean): Point | null {
    const { time } = this;
    const { stage } = time;
    const card = stage.cards.get(id);
    const bar = time.bars.get(id);
    const r = stage.at.cards[id];
    if (!card || !bar || !r) return null;
    const { p } = card;
    const seen = stage.drag?.held.has(id) || (!r.hidden && (end || !bar.cut));
    const x = seen ? p.x + (end ? p.w : 0) : time.x(end ? bar.b + 1 : bar.a);
    return { x, y: p.y + p.h / 2 };
  }

  draw(): void {
    const { time } = this;
    const { stage } = time;
    if (stage.view !== time) return;
    const seen = new Set<string>();
    for (const [before, then] of time.links) {
      const s = this.edge(before, true);
      const e = this.edge(then, false);
      if (!s || !e) continue;
      const key = keyOf(before, then);
      seen.add(key);
      const wire = this.wires.get(key) ?? this.make(key);
      const d = curve(s, e);
      wire.wide.setAttribute("d", d);
      wire.line.setAttribute("d", d);
      wire.tip.setAttribute("d", point(e));
      const task = stage.byId.get(before)!;
      wire.g.style.setProperty("--tc", stage.colorOf(task.labels[0]));
      wire.g.classList.toggle("bad", this.early(before, then));
    }
    for (const [key, { g }] of this.wires) {
      if (seen.has(key)) continue;
      g.remove();
      this.wires.delete(key);
    }
  }

  /** The second one starts before the first one ends. */
  private early(before: string, then: string): boolean {
    const { bars, stage } = this.time;
    if (stage.byId.get(before)?.status === "done") return false;
    return bars.get(then)!.a <= bars.get(before)!.b;
  }

  private make(key: string): Wire {
    const g = svg("g", this.born === key ? "wire born" : "wire");
    g.dataset.key = key;
    const [wide, line, tip] = ["fat", "ln2", "tipp"].map((c) => svg("path", c));
    g.append(wide, line, tip);
    this.el.append(g);
    const wire = { g, wide, line, tip };
    this.wires.set(key, wire);
    this.dress(key, wire);
    return wire;
  }

  private dress(key: string, { g }: Wire): void {
    const [before, then] = ends(key);
    const on = this.lit?.has(before) && this.lit.has(then);
    g.classList.toggle("on", Boolean(on));
  }

  light(ids: ReadonlySet<string> | null): void {
    this.lit = ids;
    for (const [key, wire] of this.wires) this.dress(key, wire);
  }

  chain(id: string): Set<string> {
    return chainOf(id, this.time.links);
  }

  pointAt(wire: HTMLElement, x: number, y: number): void {
    const { stage, tip } = this.time;
    const [before, then] = ends(wire.dataset.key!);
    const name = (id: string) =>
      esc(short(stage.byId.get(id)?.title ?? "", 50));
    const early = wire.classList.contains("bad")
      ? "It starts before the other one ends. "
      : "";
    const cut = stage.data.canEdit ? "Click to cut this arrow." : "";
    this.time.light(new Set([before, then]));
    tip.show(
      `<b>${name(before)}</b><p>then</p><b>${name(then)}</b><p>${early}${cut}</p>`,
      around(x, y),
      stage.colorOf(stage.byId.get(before)?.labels[0]),
    );
  }

  private onClick = (e: Event) => {
    const wire = (e.target as Element).closest<SVGElement>(".wire");
    const { stage } = this.time;
    if (!wire?.dataset.key || stage.drag) return;
    const [before, then] = ends(wire.dataset.key);
    if (!stage.allowed([then]).length) return;
    this.time.leaveIt();
    const after = this.waitsFor(then).filter((id) => id !== before);
    stage.change([{ id: then, after }], "Arrow cut");
    stage.relayout();
  };

  /** What it comes after, without the ones that are gone. */
  private waitsFor(id: string): string[] {
    const { byId } = this.time.stage;
    return byId.get(id)!.after.filter((o) => byId.has(o) && o !== DRAFT_ID);
  }

  /** Why these two can't be joined, or null when they can. */
  refusal(before: string, then: string): string | null {
    const waits = this.waitsFor(then);
    if (waits.includes(before)) return "They are connected already";
    if (closesCircle(this.time.links, before, then)) {
      return "That would go round in a circle";
    }
    return waits.length < AFTER_MAX
      ? null
      : `A task can wait for ${AFTER_MAX} others at most`;
  }

  /** The second comes after the first from now on, and makes room for it when it has to. */
  join(before: string, then: string): void {
    const { time } = this;
    const { stage } = time;
    if (!stage.allowed([then]).length) return;
    const after = [...this.waitsFor(then), before];
    const link: CardChange = { id: then, after };
    const links = [...time.links, [before, then] as const];
    const moved = time.pushedBy([before], new Map(), links);
    const days = [...moved].map(([id, span]) => time.toSpan(id, span));
    const own = days.find(({ id }) => id === then);
    const rest = days.filter((c) => c !== own);
    this.born = keyOf(before, then);
    const name = (id: string) => `"${short(stage.byId.get(id)!.title, 26)}"`;
    const more = moved.size ? `, ${moved.size} moved` : "";
    stage.change(
      [{ ...own, ...link }, ...rest],
      `${name(then)} comes after ${name(before)}${more}`,
    );
    stage.relayout();
  }
}
