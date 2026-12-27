// The Venn: two or three circles that cross, each one a tag, and a dot for every task.
//
// A dot stands inside the circles whose tags it has, so where two cross are the
// tasks with both. A dot carried to another part of the picture takes on the
// tags of that part. Beside it is a list of the titles in the part last clicked.
// Where it all goes is worked out in lib/project-venn.ts.

import type { CardChange } from "@/lib/project-map";
import type { Placement, Rect } from "@/lib/project-map-layout";
import {
  circlesFor,
  circlesIn,
  depthOf,
  dotsIn,
  regionAt,
  regionOf,
  type Circle,
} from "@/lib/project-venn";
import { esc, make, one, svg } from "./dom";
import { Thing } from "./spring";
import {
  DRAFT_ID,
  tasksSaid,
  type Drag,
  type LayOptions,
  type OwnBox,
  type Press,
  type Stage,
  type View,
} from "./stage";
import { around, Tip } from "./tip";
import type { MapTask } from "./types";

/** The list beside the circles. */
const LIST_W = 340;
/** Over and under the circles, for their names. */
const MARGIN = 46;

const and = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

type Ring = { g: SVGElement; thing: Thing<SVGElement> };

export class Venn implements View {
  readonly name = "venn";
  readonly divide = "tag";
  readonly lasso = true;
  readonly cover = 0;
  private readonly tip: Tip;
  private off = new AbortController();

  /** The tags that are circles, and where those stand. */
  private tags: string[] = [];
  private circles: Circle[] = [];
  private readonly rings = new Map<string, Ring>();
  /** The part whose titles are listed. Null until one was clicked: then it is the one where the most circles cross. */
  private asked: number | null = null;
  private pointed = "";
  /** The dot a finger tapped. */
  private tapped: string | null = null;

  private readonly picture = svg("svg", "venn-lines");
  private readonly under = svg("g");
  private readonly shape = svg("g", "venn-shape");
  private readonly list = make(
    "vlist",
    '<div class="vl-head"></div><div class="vl-rows"></div>',
  );
  private readonly outside = make("venn-out", "", "button");
  private readonly hint = make("no-circles", "", "p");

  constructor(readonly stage: Stage) {
    this.tip = new Tip(stage.air);
    this.picture.append(this.under, this.shape);
    (this.outside as HTMLButtonElement).type = "button";
  }

  // ── What is in which part ───────────────────────────────────────────────

  private tagsOf(task: MapTask): string[] {
    return [...task.labels, ...task.rest];
  }

  private regionOf(task: MapTask): number {
    return regionOf(this.tagsOf(task), this.tags);
  }

  /** The picked ones that are still there, else the ones that say the most. */
  private pick(tasks: MapTask[]): string[] {
    const { data, tags } = this.stage;
    const picked = (data.layout.circles ?? []).filter((id) => tags.has(id));
    if (picked.length) return picked;
    return circlesFor(
      tasks.map((task) => this.tagsOf(task)),
      data.ranks,
    );
  }

  /** The circles on the page now, for the window that picks others. */
  get shown(): string[] {
    return this.tags;
  }

  private inside(region: number): string[] {
    return this.tags.filter((_, i) => region & (1 << i));
  }

  private nameOf(region: number): string {
    const names = (ids: string[]) => ids.map((id) => this.stage.tagName(id));
    const mine = this.inside(region);
    if (mine.length) return and(names(mine));
    return `Not in ${names(this.tags).join(" or ")}`;
  }

  // ── Coming and going ────────────────────────────────────────────────────

  enter(): void {
    const { stage } = this;
    const { signal } = (this.off = new AbortController());
    const { world, scroller } = stage.places;
    world.append(this.picture, this.outside, this.list, this.hint);
    scroller.addEventListener("pointermove", this.point, { signal });
    scroller.addEventListener(
      "pointerleave",
      (e) => {
        // A finger leaves with every tap.
        if (e.pointerType !== "touch" && !stage.drag) this.leaveIt();
      },
      { signal },
    );
    this.outside.addEventListener("click", () => this.ask(0), { signal });
    this.asked = null;
  }

  leave(): void {
    this.off.abort();
    this.leaveIt();
    this.tapped = null;
    for (const { g, thing } of this.rings.values()) {
      this.stage.loop.live.delete(thing);
      g.remove();
    }
    this.rings.clear();
    for (const el of [this.picture, this.outside, this.list, this.hint]) {
      el.remove();
    }
  }

  // ── Where everything goes ───────────────────────────────────────────────

  lay(options: LayOptions): void {
    const { stage } = this;
    const { clientWidth: W, clientHeight: H } = stage.places.scroller;
    const few = W < 760;
    const tasks = [...stage.byId.values()].filter((t) => stage.shows(t));
    this.tags = this.pick(tasks.filter((t) => t.id !== DRAFT_ID));

    const w = few ? W : W - LIST_W - 16;
    const h = few ? Math.min(H - 20, W + 90) : H - 8;
    this.circles = circlesIn(this.tags.length, w, h, MARGIN);
    const parts = new Map<number, MapTask[]>();
    for (const task of tasks) {
      const region = this.regionOf(task);
      parts.set(region, [...(parts.get(region) ?? []), task]);
    }
    const counts = new Map([...parts].map(([r, list]) => [r, list.length]));
    const { pitch, at } = dotsIn(this.circles, counts);
    const size = Math.round(pitch * 0.72);
    const cards: Placement["cards"] = {};
    for (const [region, places] of at) {
      const mine = parts.get(region)!;
      // One tag next to its own kind, so a part reads as patches and not as confetti.
      mine.sort((a, b) => stage.tagRank(a) - stage.tagRank(b) || 0);
      mine.forEach(({ id }, i) => {
        const { x, y } = places[i];
        cards[id] = {
          ...{ x: x - size / 2, y: y - size / 2, w: size, h: size },
          ...{ box: "", hidden: false },
        };
      });
    }

    this.list.classList.toggle("few", few);
    Object.assign(this.list.style, {
      left: few ? "0px" : `${W - LIST_W}px`,
      top: few ? `${h + 12}px` : "0px",
      width: few ? `${W}px` : `${LIST_W}px`,
      height: few ? "auto" : `${H - 8}px`,
    });
    stage.at = {
      ...{ width: W, height: H, used: H, size: 0 },
      ...{ boxes: {}, cards, runs: {} },
    };
    stage.draw([], "world z0 venn", options);
    this.drawCircles(w, h, options.snap);
    this.drawOutside(counts.get(0) ?? 0, h);
    this.drawList(parts);
    if (few) {
      const height = h + 24 + this.list.offsetHeight;
      stage.at.height = height;
      stage.places.world.style.height = `${height}px`;
    }
    this.hint.hidden = this.tags.length > 0;
    this.hint.textContent =
      "No tags here yet. Give the tasks some, and they show up as circles.";
  }

  private drawCircles(w: number, h: number, snap?: boolean): void {
    const { stage, picture } = this;
    picture.style.cssText = `width:${w}px;height:${h}px`;
    this.tags.forEach((tag, i) => {
      const c = this.circles[i];
      let ring = this.rings.get(tag);
      if (!ring) {
        const g = svg("g", "cat");
        const name =
          '<g class="catname" tabindex="0" role="button"><text class="nm"></text><text class="n"></text></g>';
        g.innerHTML = `<circle/>${name}`;
        g.dataset.tag = tag;
        this.under.append(g);
        const circle = g.querySelector("circle")!;
        const label = one<SVGElement>(g, ".catname");
        const thing = new Thing(
          stage.loop,
          g,
          { x: c.x, y: c.y, w: c.r * 0.8, h: 0, o: 0 },
          {
            ...{ k: 170, c: 22 },
            draw: ({ p }) => {
              circle.setAttribute("cx", p.x.toFixed(1));
              circle.setAttribute("cy", p.y.toFixed(1));
              circle.setAttribute("r", Math.max(0, p.w).toFixed(1));
              // `h` is which side of the circle its name stands on: over it or under it.
              const y = p.y + (p.w + (p.h > 0 ? 25 : 15)) * p.h;
              label.setAttribute(
                "transform",
                `translate(${p.x.toFixed(1)} ${y.toFixed(1)})`,
              );
              g.style.opacity = String(p.o);
            },
          },
        );
        ring = { g, thing };
        this.rings.set(tag, ring);
      }
      const { g, thing } = ring;
      g.style.setProperty("--cc", stage.colorOf(tag));
      const name = stage.tagName(tag);
      const n = stage.tasks.filter(
        (t) => stage.shows(t) && this.tagsOf(t).includes(tag),
      ).length;
      const [nm, count] = g.querySelectorAll("text");
      nm.textContent = name;
      count.textContent = String(n);
      const wide = stage.letters.width(name, stage.letters.font(700, 18));
      nm.setAttribute("x", (-wide / 2 - 8).toFixed(1));
      count.setAttribute("x", (wide / 2).toFixed(1));
      const label = one<SVGElement>(g, ".catname");
      label.setAttribute("aria-label", `${name}, ${n}. Pick other circles`);
      thing.to(
        { x: c.x, y: c.y, w: c.r, h: i === 2 ? 1 : -1, o: 1 },
        { snap },
      );
    });
    for (const [tag, { g, thing }] of this.rings) {
      if (this.tags.includes(tag)) continue;
      stage.loop.live.delete(thing);
      g.remove();
      this.rings.delete(tag);
    }
  }

  /** How many are in no circle at all. They have no dot, or they would drown the ones that do. */
  private drawOutside(n: number, h: number): void {
    const { outside } = this;
    outside.hidden = !n || !this.tags.length;
    outside.style.top = `${h - 40}px`;
    outside.innerHTML = `<b>${n}</b> in none of them`;
  }

  private get listed(): number {
    return this.asked ?? 0;
  }

  private drawList(parts: Map<number, MapTask[]>): void {
    // A part that is gone with its circle is no part.
    if (this.asked !== null && this.asked >= 1 << this.tags.length) {
      this.asked = null;
    }
    if (this.asked === null) {
      const full = [...parts.keys()].filter((region) => region);
      full.sort(
        (a, b) =>
          depthOf(b) - depthOf(a) ||
          parts.get(b)!.length - parts.get(a)!.length,
      );
      this.asked = full[0] ?? 0;
    }
    const region = this.listed;
    const mine = [...(parts.get(region) ?? [])].sort(
      (a, b) =>
        Number(a.status === "done") - Number(b.status === "done") ||
        a.order - b.order,
    );
    this.list.hidden = !this.tags.length;
    const said = this.inside(region).length > 1 ? "Both in " : "Only in ";
    const lead = region === 0 ? "" : region === 7 ? "In all of " : said;
    one(this.list, ".vl-head").innerHTML =
      `<b>${esc(lead + this.nameOf(region))}</b><small>${tasksSaid(mine.length)}</small>`;
    one(this.list, ".vl-rows").innerHTML = mine.length
      ? mine.map((task) => this.rowHtml(task)).join("")
      : `<p>None. Drag a dot here and it gets ${region ? "these tags" : "none of these tags"}.</p>`;
    this.paint(region, "asked");
  }

  private rowHtml(task: MapTask): string {
    const { stage } = this;
    const { id, title, status, labels } = task;
    const others = this.tagsOf(task)
      .filter((tag) => !this.tags.includes(tag))
      .map((tag) => `<em>${esc(stage.tagName(tag))}</em>`)
      .join("");
    const sel = stage.picked.has(id) ? " sel" : "";
    return (
      `<div class="vrow ${status}${sel}" data-id="${id}" role="button" tabindex="0" style="--tc:${stage.colorOf(labels[0])}">` +
      `<i></i><span>${esc(title) || "&nbsp;"}</span>${others && `<small>${others}</small>`}</div>`
    );
  }

  /** List the titles of this part. */
  private ask(region: number): void {
    this.asked = region;
    this.stage.relayout();
  }

  /** The shape of one part, filled: what is in some circles and out of the others. */
  private paint(region: number, how: "asked" | "over"): void {
    const cls = `vs-${how}`;
    this.shape.querySelector(`.${cls}`)?.remove();
    if (!region) return;
    const { circles } = this;
    const at = ({ x, y, r }: Circle, fill = "") =>
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r - 1).toFixed(1)}" ${fill}/>`;
    const id = `${cls}-${region}`;
    const inside = circles.filter((_, i) => region & (1 << i));
    const outs = circles
      .filter((_, i) => !(region & (1 << i)))
      .map((c) => at(c, 'fill="#000"'))
      .join("");
    const g = svg("g", cls);
    // Inside all of these at once: each is cut by the next.
    const cuts = inside
      .map((c, i) => `<clipPath id="${id}-${i}">${at(c)}</clipPath>`)
      .join("");
    const open = inside
      .map((_, i) => `<g clip-path="url(#${id}-${i})">`)
      .join("");
    g.innerHTML =
      `<defs>${cuts}<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="5000" height="5000">` +
      `<rect width="5000" height="5000" fill="#fff"/>${outs}</mask></defs>` +
      `<g mask="url(#${id})">${open}<rect class="fillit" width="5000" height="5000"/>${"</g>".repeat(inside.length)}</g>`;
    this.shape.append(g);
  }

  // ── Pointing ────────────────────────────────────────────────────────────

  leaveIt(): void {
    this.pointed = "";
    this.tip.hide();
    this.paint(0, "over");
    this.lightRow(null);
  }

  private lightRow(id: string | null): void {
    for (const el of this.list.querySelectorAll<HTMLElement>(".vrow")) {
      el.classList.toggle("on", el.dataset.id === id);
    }
    for (const [key, { el }] of this.stage.cards) {
      el.classList.toggle("on", key === id);
    }
  }

  private point = (e: PointerEvent) => {
    const { stage } = this;
    if (e.pointerType === "touch" || stage.drag || e.buttons) return;
    const target = e.target as Element;
    const id = target.closest<HTMLElement>(".mc, .vrow")?.dataset.id;
    const beside = target.closest(".vlist, .venn-out");
    const at = stage.toWorld(e.clientX, e.clientY);
    const region = beside ? 0 : regionAt(this.circles, at);
    const now = `${id ?? ""}|${region}`;
    if (now === this.pointed) return;
    this.pointed = now;
    this.paint(region, "over");
    this.lightRow(id ?? null);
    if (id && !beside) this.pointAt(id);
    else if (region) {
      const n = Object.values(stage.at.cards).filter(
        (r) =>
          regionAt(this.circles, { x: r.x + r.w / 2, y: r.y + r.h / 2 }) ===
          region,
      ).length;
      this.tip.show(
        `<b>${esc(this.nameOf(region))}</b><p>${tasksSaid(n)}. Click to list them.</p>`,
        around(e.clientX, e.clientY, 18),
        "var(--ink)",
      );
    } else this.tip.hide();
  };

  private pointAt(id: string): void {
    const { stage } = this;
    const task = stage.byId.get(id);
    const el = stage.cards.get(id)?.el;
    if (!task || !el) return;
    const tags = this.tagsOf(task).map((tag) => stage.tagName(tag));
    const day = stage.dueName(task);
    this.tip.show(
      `<small>${esc(tags.join(", ") || "No tags")}</small><b>${esc(task.title)}</b>${day && `<p>${day}</p>`}`,
      el.getBoundingClientRect(),
      stage.colorOf(task.labels[0]),
    );
  }

  stood(id: string): void {
    this.pointAt(id);
    this.lightRow(id);
  }

  clicked({ el, id, touch, keys, x, y }: Press): boolean {
    const { stage } = this;
    if (id) {
      if (keys) return false;
      if (touch && el.closest(".mc") && this.tapped !== id) {
        this.tapped = id;
        this.pointAt(id);
        return true;
      }
      this.tapped = null;
      this.leaveIt();
      const from = el.closest(".mc, .vrow") ?? el;
      stage.host.card(id, from.getBoundingClientRect());
      return true;
    }
    this.tapped = null;
    this.tip.hide();
    const name = el.closest(".catname");
    if (name) {
      if (stage.data.canEdit) {
        stage.host.askCircles(name.getBoundingClientRect());
      }
      return true;
    }
    if (el.closest(".vlist, .venn-out")) return true;
    const region = regionAt(this.circles, stage.toWorld(x, y));
    if (region) this.ask(region);
    return Boolean(region);
  }

  // ── The hand ────────────────────────────────────────────────────────────

  /** A dot, or its line in the list, to another part: there it gets the tags of that part and loses the others. */
  take({ id, el, x, y }: Press): boolean {
    const { stage } = this;
    if (!id || !stage.data.canEdit) return false;
    const { picked } = stage;
    if (!picked.has(id)) stage.letPickedGo();
    const ids = stage.allowed([id, ...[...picked].filter((o) => o !== id)]);
    if (ids[0] !== id) return false;
    const { title, labels } = stage.byId.get(id)!;
    const color = stage.colorOf(labels[0]);
    const words = ids.length > 1 ? tasksSaid(ids.length) : title;
    const ghost = make("vghost", `<i></i><span>${esc(words)}</span>`);
    ghost.style.setProperty("--tc", color);
    stage.air.append(ghost);
    const { body } = document;
    body.classList.add("map-carrying");
    el.closest(".vrow")?.classList.add("held");
    let to: number | null = null;
    const follow = (mx: number, my: number) => {
      ghost.style.transform = `translate(${mx + 10}px, ${my - 14}px)`;
      const p = stage.toWorld(mx, my);
      const box = this.picture.getBoundingClientRect();
      const on =
        mx > box.left && mx < box.right && my > box.top && my < box.bottom;
      const next = on ? regionAt(this.circles, p) : null;
      if (next !== to || !ghost.dataset.said) {
        to = next;
        ghost.dataset.said = "1";
        this.paint(to ?? 0, "over");
        const said = to === null ? null : this.changeSaid(ids, to);
        ghost.lastElementChild!.textContent = said ?? words;
        ghost.classList.toggle("does", said !== null);
      }
    };
    const end = () => {
      stage.drag = null;
      ghost.remove();
      body.classList.remove("map-carrying");
      this.leaveIt();
    };
    const drag: Drag = {
      ...{ kind: "dot", x, y, held: new Set(ids), keeps: [] },
      move: follow,
      drop: () => {
        const where = to;
        end();
        if (where !== null) this.put(ids, where);
        stage.relayout();
        stage.catchUp();
      },
      cancel: () => {
        end();
        stage.relayout();
        stage.catchUp();
      },
    };
    stage.drag = drag;
    follow(x, y);
    return true;
  }

  /** What these gain and lose in this part, or null when nothing changes. */
  private changeSaid(ids: string[], region: number): string | null {
    const { stage } = this;
    const [plus, minus] = [new Set<string>(), new Set<string>()];
    for (const id of ids) {
      const had = this.regionOf(stage.byId.get(id)!);
      this.tags.forEach((tag, i) => {
        const bit = 1 << i;
        if (region & bit && !(had & bit)) plus.add(stage.tagName(tag));
        if (had & bit && !(region & bit)) minus.add(stage.tagName(tag));
      });
    }
    const parts = [
      ...[...plus].map((name) => `+ ${name}`),
      ...[...minus].map((name) => `− ${name}`),
    ];
    return parts.length ? parts.join("  ") : null;
  }

  private put(ids: string[], region: number): void {
    const { stage } = this;
    const lanes = stage.data.layout.lanes ?? [];
    const changes: CardChange[] = [];
    for (const id of ids) {
      const task = stage.byId.get(id)!;
      const had = this.regionOf(task);
      if (had === region) continue;
      let { labels, rest } = task;
      this.tags.forEach((tag, i) => {
        const bit = 1 << i;
        if (had & bit && !(region & bit)) {
          labels = labels.filter((t) => t !== tag);
          rest = rest.filter((t) => t !== tag);
        } else if (region & bit && !(had & bit)) {
          // With tags picked to divide the page, the others are kept apart.
          if (lanes.length && !lanes.includes(tag)) rest = [...rest, tag];
          else labels = [...labels, tag];
        }
      });
      changes.push({ id, labels, rest });
    }
    if (!changes.length) return;
    const said = this.changeSaid(ids, region)!;
    stage.change(changes, `${tasksSaid(changes.length)}: ${said}`);
    stage.letPickedGo();
    requestAnimationFrame(() => ids.forEach((id) => stage.land(id)));
  }

  /** Option and an arrow would have to know which circle is meant, so the window of the task does that. */
  nudge(): void {
    this.stage.host.say("Drag it to another part to change its tags");
  }

  // ── What a view has to answer ───────────────────────────────────────────

  onCard(): string {
    return "";
  }
  boxOf(): string | null {
    return null;
  }
  own(): OwnBox | null {
    return null;
  }
  hotOf(): string {
    return "";
  }
  swipe(): void {}
  wheel(): boolean {
    return false;
  }
  reveal(): void {}
  rectOf(id: string): Rect | null {
    return this.stage.at.cards[id] ?? null;
  }
  along(): CardChange[] {
    return [];
  }
}
