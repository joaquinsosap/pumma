// The links of the timeline: an arrow from the end of a bar to the start of the one that waits for it.

import {
  AFTER_MAX,
  chainOf,
  closesCircle,
  daysGuessed,
  flipped,
  inARow,
  type Span,
} from "@/lib/project-timeline";
import type { CardChange } from "@/lib/project-map";
import { esc, svg } from "./dom";
import { alongSaid, DRAFT_ID, tasksSaid, type Point } from "./stage";
import { short, type Timeline } from "./timeline";
import { around } from "./tip";
import type { MapTask } from "./types";

/** The line of a link, and its point. */
type Drawn = { d: string; head: string };
type Wire = { g: SVGElement; wide: Element; line: Element; tip: Element };

const keyOf = (before: string, then: string) => `${before}>${then}`;
const ends = (key: string) => key.split(">") as [string, string];
const n = (v: number) => v.toFixed(1);

/** While it is being drawn: from one place to another, leaving and arriving flat. */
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

/** How far in from its last day a link leaves a bar. */
const IN = 9;

/**
 * A link that is there: out of the bottom of one bar near its end, straight
 * down, and into the start of the next. So the words beside a bar stay clear,
 * and all that go to the same task meet on its line. `wide` is how wide the
 * first bar is. To one that begins too early it goes back between the lines.
 */
export function elbow(s: Point, e: Point, bar: number, wide: number): Drawn {
  const down = e.y > s.y ? 1 : -1;
  const x = s.x - Math.min(IN, wide / 2);
  const out = `M${n(x)} ${n(s.y + (down * bar) / 2)}`;
  const into = (at: number): string => {
    const y = e.y - down * (bar / 2 + 1);
    return (
      `M${n(at - 4.5)} ${n(y - down * 7.5)}L${n(at)} ${n(y)}` +
      `L${n(at + 4.5)} ${n(y - down * 7.5)}Z`
    );
  };
  if (Math.abs(e.y - s.y) < 2) {
    return { d: `M${n(s.x)} ${n(s.y)}H${n(e.x - 4)}`, head: point(e) };
  }
  const v = 5 * down;
  if (e.x - x > 11) {
    return {
      d: `${out}V${n(e.y - v)}q0 ${v} 5 ${v}H${n(e.x - 5)}`,
      head: point(e),
    };
  }
  const top = e.y - down * (bar / 2 + 6);
  // Its start is right under: straight down onto it.
  if (x >= e.x + 4 && x < e.x + 40) return { d: `${out}V${n(top)}`, head: into(x) };
  const at = e.x + 10;
  const mid = e.y - down * (bar / 2 + 12);
  const h = 4 * Math.sign(at - x);
  return {
    d:
      `${out}V${n(mid - 4 * down)}q0 ${4 * down} ${h} ${4 * down}` +
      `H${n(at - h)}q${h} 0 ${h} ${4 * down}V${n(top)}`,
    head: into(at),
  };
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

  size(
    width: number,
    height: number,
    head: number,
    left: number,
    right: number,
  ): void {
    this.el.style.cssText =
      `width:${width}px;height:${height}px;` +
      `clip-path:inset(${head}px ${right}px 0 ${left}px)`;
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
      const wide = stage.cards.get(before)!.p.w;
      const { d, head } = elbow(s, e, stage.at.cards[then].h, wide);
      wire.wide.setAttribute("d", d);
      wire.line.setAttribute("d", d);
      wire.tip.setAttribute("d", head);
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
    const cut = stage.data.canEdit ? "Click to turn it round or cut it." : "";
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
    const { clientX, clientY } = e as MouseEvent;
    stage.host.link(before, then, new DOMRect(clientX - 4, clientY - 4, 8, 8));
  };

  cut(before: string, then: string): void {
    const { stage } = this.time;
    if (!stage.byId.has(then) || !stage.allowed([then]).length) return;
    const after = this.waitsFor(then).filter((id) => id !== before);
    stage.change([{ id: then, after }], "Link cut");
    stage.relayout();
  }

  /** The other way round. The two trade places, unless one of them was started, is finished or has no days to work on it. */
  flip(before: string, then: string): void {
    const { time } = this;
    const { stage } = time;
    const [first, second] = [stage.byId.get(before), stage.byId.get(then)];
    if (!first || !second) return;
    if (stage.allowed([before, then]).length < 2) return;
    const links = time.links.filter(([a, b]) => a !== before || b !== then);
    if (closesCircle(links, then, before)) {
      return stage.host.say("Turned round, that would go in a circle");
    }
    links.push([then, before]);
    const cards = new Map<string, CardChange>([
      [
        then,
        { id: then, after: this.waitsFor(then).filter((o) => o !== before) },
      ],
      [before, { id: before, after: [...this.waitsFor(before), then] }],
    ]);
    const plan = (task: MapTask) =>
      time.kindOf(task) === "plan" ? time.savedSpan(task) : null;
    const [p, q] = [plan(first), plan(second)];
    let moved = 0;
    if (p && q) {
      const [a, b] = flipped(p, q);
      const to = new Map([
        [before, a],
        [then, b],
      ]);
      const more = time.pushedBy([before, then], to, links);
      moved = more.size;
      for (const [id, span] of [...to, ...more]) {
        cards.set(id, { ...cards.get(id), ...time.toSpan(id, span) });
      }
    }
    this.born = keyOf(then, before);
    stage.change(
      [...cards.values()],
      `${this.name(second.id)} comes first now${alongSaid(moved)}`,
    );
    stage.relayout();
    stage.land(then);
  }

  /** These, by the days they have, each one after the one before it. What has no days gets some. */
  inARow(ids: string[]): void {
    const { time } = this;
    const { stage } = time;
    const tasks = stage
      .allowed(ids)
      .map((id) => stage.byId.get(id)!)
      .filter((task) => task.status !== "done");
    if (tasks.length < 2) return stage.host.say("Pick two or more to link");
    const spans = tasks.map((task) => ({
      ...{ id: task.id, task, order: task.order },
      span: time.savedSpan(task),
    }));
    spans.sort(
      (p, q) =>
        (p.span?.a ?? Infinity) - (q.span?.a ?? Infinity) ||
        (p.span?.b ?? 0) - (q.span?.b ?? 0) ||
        p.order - q.order ||
        0,
    );
    let links = [...time.links];
    const cards = new Map<string, CardChange>();
    let linked = 0;
    spans.slice(1).forEach(({ id }, i) => {
      const before = spans[i].id;
      if (this.waitsFor(id).includes(before)) return;
      if (closesCircle(links, before, id)) return;
      links = [...links, [before, id] as const];
      cards.set(id, { id, after: [...this.waitsFor(id), before] });
      linked += 1;
    });
    const rows = inARow(
      spans.map(({ id, span, task }) => {
        return { id, span, days: daysGuessed(task.subs) };
      }),
      0,
    );
    const to = new Map<string, Span | null>();
    for (const { id, span, task } of spans) {
      const kind = time.kindOf(task);
      const next = rows.get(id)!;
      if (kind && kind !== "plan") continue;
      if (span?.a !== next.a || span.b !== next.b) to.set(id, next);
    }
    const more = time.pushedBy([...to.keys()], to, links);
    for (const [id, span] of [...to, ...more]) {
      cards.set(id, { ...cards.get(id), ...time.toSpan(id, span) });
    }
    if (!cards.size) return stage.host.say("They are in a row already");
    stage.change(
      [...cards.values()],
      `${tasksSaid(spans.length)} in a row, ${linked} linked`,
    );
    stage.letPickedGo();
    stage.relayout();
  }

  private name(id: string): string {
    return `"${short(this.time.stage.byId.get(id)!.title, 26)}"`;
  }

  /** What it comes after, without the ones that are gone. */
  private waitsFor(id: string): string[] {
    const { byId } = this.time.stage;
    return byId.get(id)!.after.filter((o) => byId.has(o) && o !== DRAFT_ID);
  }

  /** Why these two can't be joined, or null when they can. */
  refusal(before: string, then: string): string | null {
    const waits = this.waitsFor(then);
    if (waits.includes(before)) return "They are linked already";
    if (closesCircle(this.time.links, before, then)) {
      return "That would go round in a circle";
    }
    return waits.length < AFTER_MAX
      ? null
      : `A task can wait for ${AFTER_MAX} others at most`;
  }

  /** As `join`, or says why not. */
  tryJoin(before: string, then: string): void {
    const no = this.refusal(before, then);
    if (no) this.time.stage.host.say(no);
    else this.join(before, then);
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
    const more = moved.size ? `, ${moved.size} moved` : "";
    stage.change(
      [{ ...own, ...link }, ...rest],
      `${this.name(then)} comes after ${this.name(before)}${more}`,
    );
    stage.relayout();
  }
}
