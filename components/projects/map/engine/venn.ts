// The Venn: a circle for every category, in it the tags it holds, and in each tag a dot for every task.
//
// Where they stand is worked out in lib/project-venn.ts. While something is in
// the hand those rules go on a few steps every frame, so the rest makes room.

import {
  CATEGORIES_MAX,
  categoriesOf,
  nextColor,
  sortedInto,
} from "@/lib/project-categories";
import { TO_SORT, type CardChange } from "@/lib/project-map";
import type { Box, Rect } from "@/lib/project-map-layout";
import {
  cellSize,
  circlesAt,
  dotIn,
  dotUnder,
  emptyPicture,
  fitted,
  freeSpot,
  mend,
  size,
  step,
  type Cell,
  type Picture,
} from "@/lib/project-venn";
import { oid } from "@/lib/date";
import type { ProjectCategory } from "@/lib/schemas";
import { paint } from "@/lib/themes";
import { esc, make } from "./dom";
import { clamp } from "./spring";
import {
  newTagKey,
  tasksSaid,
  write,
  type LayOptions,
  type OwnBox,
  type Point,
  type Press,
  type Stage,
  type View,
} from "./stage";
import { around, Tip } from "./tip";
import type { MapTask } from "./types";
import { Circles } from "./venn-circles";
import { VennHand } from "./venn-hand";
import { Threads } from "./venn-threads";

/** Several circles do not fit across a phone: there it is a wider page to slide. */
const NARROWEST = 880;
/** How long it may look for a picture that is true, in milliseconds. */
const PATIENCE = 260;
/** A tag's name: its letters and the line it stands on. */
const NAME = 13;
const HEAD = 28;

const STATUS: Record<MapTask["status"], string> = {
  todo: "To do",
  doing: "Doing",
  done: "Done",
};

export const and = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

export class Venn implements View {
  readonly name = "venn";
  readonly divide = "tag";
  readonly lasso = true;
  readonly cover = 0;
  readonly tip: Tip;
  readonly circles: Circles;
  readonly threads: Threads;
  picture = emptyPicture(0, 0);
  /** The tag in the hand, and the circles it is over. */
  over: { key: string; inside: string[] } | null = null;

  private readonly hand: VennHand;
  private readonly hint = make("no-circles", "", "p");
  private off = new AbortController();
  /** The size of the page and what the picture was made of, to know when to make it again. */
  private frame = "";
  private done = false;
  private made = "";
  private lit: string | null = null;
  private pointed: string | null = null;
  /** The dot a finger tapped. */
  private tapped: string | null = null;
  /** The category whose name was just pressed, until the click that follows. */
  private pressed: string | null = null;
  /** The tag waiting for its new category to get a name. */
  private waiting: string | null = null;

  /** `put` gives a card to another tag, as a drop does. */
  constructor(
    readonly stage: Stage,
    private readonly put: (id: string, key: string) => void,
  ) {
    this.tip = new Tip(stage.air);
    this.threads = new Threads(this);
    this.circles = new Circles(this, this.threads.el);
    this.hand = new VennHand(this);
  }

  // ── Categories ──────────────────────────────────────────────────────────

  private category(id: string): ProjectCategory | undefined {
    return this.stage.categories.find((c) => c.id === id);
  }

  categoryName(id: string): string {
    return this.category(id)?.name ?? "";
  }

  categoryColor(id: string): string {
    return paint(this.category(id)?.color ?? "");
  }

  /** Sorted another way: everything finds its place first, and is saved where it then stands. */
  sort(next: ProjectCategory[], said: string | null): void {
    const { stage } = this;
    const before = stage.categories;
    stage.categories = next;
    this.settle();
    stage.categories = before;
    stage.sort(this.placed(next), said);
    stage.relayout();
  }

  private keysOf(tag: string): string[] {
    return categoriesOf(this.stage.categories, tag);
  }

  /** A new one, with this tag in it, once it has a name. */
  nameFor(tag: string, beside: DOMRect): void {
    this.waiting = tag;
    this.stage.host.askCategory(null, beside);
  }

  /** The name for a new one, or null when they thought better of it. */
  add(name: string | null): void {
    const { stage, waiting } = this;
    this.waiting = null;
    if (!name) return;
    const all = stage.categories;
    if (all.length >= CATEGORIES_MAX) {
      return stage.host.say(`A project holds ${CATEGORIES_MAX} categories`);
    }
    const id = oid();
    const { x, y } = freeSpot(this.picture);
    const color = nextColor(all);
    const next = [...all, { id, name, color, x, y, tagIds: [] }];
    this.sort(
      waiting === null
        ? next
        : sortedInto(next, waiting, [...this.keysOf(waiting), id]),
      `New category: ${name}`,
    );
  }

  change(id: string, some: Partial<Pick<ProjectCategory, "name" | "color">>) {
    const { stage } = this;
    stage.sort(
      stage.categories.map((c) => (c.id === id ? { ...c, ...some } : c)),
      null,
    );
    stage.relayout();
  }

  remove(id: string): void {
    const { stage } = this;
    const name = this.categoryName(id);
    this.sort(
      stage.categories.filter((c) => c.id !== id),
      `${name} is gone. Its tags are still here`,
    );
  }

  private edit(id: string): void {
    const { stage } = this;
    this.leaveIt();
    if (!stage.data.canTag) return;
    stage.host.askCategory(id, this.circles.nameRect(id));
  }

  // ── Coming and going ────────────────────────────────────────────────────

  enter(): void {
    const { stage } = this;
    const { signal } = (this.off = new AbortController());
    const { world, scroller } = stage.places;
    world.append(this.circles.el, this.hint);
    scroller.addEventListener("pointermove", this.point, { signal });
    scroller.addEventListener(
      "pointerleave",
      (e) => {
        // A finger leaves with every tap.
        if (e.pointerType !== "touch" && !stage.drag) this.leaveIt();
      },
      { signal },
    );
    document.addEventListener(
      "pointerdown",
      (e) => {
        this.pressed = null;
        const card = (e.target as Element).closest<HTMLElement>(".mc");
        if (card?.dataset.id !== this.tapped) this.tapped = null;
        if (e.pointerType === "touch") this.leaveIt();
      },
      { signal },
    );
    // Walked to with the keys, it talks until something else has the keys.
    document.addEventListener(
      "focusin",
      (e) => {
        if (!scroller.contains(e.target as Node)) this.leaveIt();
      },
      { signal },
    );
    this.circles.el.addEventListener("keydown", this.onKey, { signal });
    // The focus moves between the two after a tap, and would close the window at once.
    this.circles.el.addEventListener(
      "click",
      () => {
        if (this.pressed) this.edit(this.pressed);
        this.pressed = null;
      },
      { signal },
    );
    stage.loop.after = () => this.threads.draw();
    this.frame = "";
  }

  leave(): void {
    const { stage } = this;
    this.off.abort();
    this.leaveIt();
    this.tapped = null;
    stage.loop.after = null;
    this.circles.clear();
    this.threads.clear();
    this.hint.remove();
    stage.places.world.style.width = "";
    stage.places.scroller.scrollLeft = 0;
  }

  private onKey = (e: KeyboardEvent) => {
    const name = (e.target as Element).closest<SVGElement>(".catname");
    if (!name || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    e.stopPropagation();
    this.edit(name.dataset.key!);
  };

  // ── Where everything goes ───────────────────────────────────────────────

  /** A cell for every tag that a task on the page has, also when that task shows under another one. */
  private cells(): Box[] {
    const { stage } = this;
    const boxes = new Map(
      stage.boxList().map(({ key, ids }) => [key, { key, ids }]),
    );
    for (const task of stage.byId.values()) {
      if (!stage.shows(task)) continue;
      for (const key of task.labels) {
        if (!boxes.has(key)) boxes.set(key, { key, ids: [] });
      }
    }
    return [...boxes.values()];
  }

  /** The picture these make at this size. What was in the one before stays where it stands. */
  private pictureOf(
    boxes: Box[],
    W: number,
    H: number,
    dot: number,
    was?: Picture,
  ): Picture {
    const { stage } = this;
    const { letters } = stage;
    const p = was ?? emptyPicture(W, H);
    const circles = new Map(p.circles);
    const cells = new Map(p.cells);
    p.circles.clear();
    p.cells.clear();
    for (const { id, x, y } of stage.categories) {
      const home = { x, y };
      const old = circles.get(id);
      const at = old ?? { key: id, x: x * W, y: y * H, r: 58, home };
      p.circles.set(id, Object.assign(at, { home }));
    }
    for (const { key, ids } of boxes) {
      const name = letters.width(stage.tagName(key), letters.font(650, NAME));
      // A tag that was just made goes by its name until the server has given it an id.
      const old = cells.get(key) ?? cells.get(newTagKey(stage.tagName(key)));
      const now = {
        ...cellSize(ids.length, name, dot),
        keys: this.keysOf(key),
      };
      if (old) {
        p.cells.set(key, Object.assign(old, now, { key }));
        continue;
      }
      const mine = now.keys.map((id) => p.circles.get(id)!);
      const middle = (of: "x" | "y") =>
        mine.reduce((sum, c) => sum + c[of], 0) / mine.length;
      const at = mine.length
        ? { x: middle("x"), y: middle("y") }
        : { x: W * 0.9, y: H * 0.88 };
      p.cells.set(key, { key, ...at, ...now });
    }
    return p;
  }

  private get dot(): number {
    const [cell] = this.picture.cells.values();
    return cell?.dot ?? 19;
  }

  /** A picture from nothing. `stay`: with the circles as near as can be to where they are now. */
  private fit(boxes: Box[], W: number, room: number, stay = false) {
    const start = performance.now();
    const now = this.picture;
    const found = fitted(
      (dot, H) => {
        const p = this.pictureOf(boxes, W, H, dot);
        if (!stay) return p;
        for (const circle of p.circles.values()) {
          const at = now.circles.get(circle.key);
          if (at) circle.home = { x: at.x / now.W, y: at.y / now.H };
        }
        return p;
      },
      room,
      () => performance.now() - start > PATIENCE,
    );
    for (const { id, x, y } of this.stage.categories) {
      found.picture.circles.get(id)!.home = { x, y };
    }
    return found;
  }

  /** The same categories, each where its circle stands now, so the page opens as it was left. */
  placed(categories: ProjectCategory[]): ProjectCategory[] {
    const { circles, W, H } = this.picture;
    const part = (n: number) => Math.round(clamp(n, 0, 1) * 1e4) / 1e4;
    return categories.map((category) => {
      const at = circles.get(category.id);
      if (!at) return category;
      return { ...category, x: part(at.x / W), y: part(at.y / H) };
    });
  }

  lay(options: LayOptions): void {
    const { stage } = this;
    const { scroller } = stage.places;
    const W = Math.max(scroller.clientWidth, NARROWEST);
    const room = scroller.clientHeight;
    const boxes = this.cells();
    const frame = [W, room].join();
    const { done } = stage.choices;
    const same = frame === this.frame;
    if (!same || done !== this.done) {
      this.frame = frame;
      this.done = done;
      this.picture = this.fit(boxes, W, room, same).picture;
      this.made = signature(this.picture);
    } else {
      const { picture, dot } = this;
      this.pictureOf(boxes, W, picture.H, dot, picture);
      this.refresh(boxes, W, room);
    }
    this.draw(boxes, options);
  }

  /** What changed finds its place, and the rest makes a little room. */
  private refresh(boxes: Box[], W: number, room: number): void {
    const { picture } = this;
    const made = signature(picture);
    if (made === this.made) return;
    // Under a hand only the sizes follow. The rest waits for the drop.
    if (this.stage.drag) return size(picture);
    this.made = made;
    const bad = mend(picture);
    if (!bad) return;
    const again = this.fit(boxes, W, room);
    if (again.bad < bad) this.picture = again.picture;
  }

  /** Look for its places again, also when nothing it is made of changed. */
  settle(): void {
    this.made = "";
    this.stage.relayout();
  }

  private draw(boxes: Box[], options: LayOptions): void {
    const { stage, picture } = this;
    const { world, scroller } = stage.places;
    world.style.width =
      picture.W > scroller.clientWidth ? `${picture.W}px` : "";
    this.spread(boxes);
    const fixed = stage.data.canTag ? "" : " fixed";
    stage.draw(boxes, `world z0 venn${fixed}`, options);
    this.dressCells();
    this.threads.count();
    this.circles.draw(options.snap);
    this.light(this.lit);
    this.writeHint();
    this.threads.draw();
  }

  private ids = new Map<string, string[]>();

  /** The picture in the terms the stage draws in. */
  private spread(boxes?: Box[]): void {
    const { picture } = this;
    if (boxes) this.ids = new Map(boxes.map(({ key, ids }) => [key, ids]));
    const at = {
      ...{ width: picture.W, height: picture.H, used: picture.H },
      ...{ size: 0, boxes: {}, cards: {}, runs: {} },
    } as Stage["at"];
    for (const cell of picture.cells.values()) {
      const { key, x, y, hw, hh } = cell;
      const rect = { x: x - hw, y: y - hh, w: hw * 2, h: hh * 2 };
      at.boxes[key] = {
        ...rect,
        ...{ k: 1, c: 0, head: HEAD, font: NAME, folded: false },
      };
      this.ids.get(key)?.forEach((id, i) => {
        const dot = dotIn(cell, i);
        const card = { x: dot.x, y: dot.y, w: dot.size, h: dot.size };
        at.cards[id] = { ...card, box: key, hidden: false };
      });
    }
    this.stage.at = at;
  }

  /** The rules go on a little, and everything follows. On every frame, while something is in the hand. */
  stir(steps: number): void {
    const { stage, picture } = this;
    for (let i = 0; i < steps; i++) step(picture, { by: 0.8 });
    this.spread();
    for (const [key, { x, y, w, h }] of Object.entries(stage.at.boxes)) {
      stage.boxes.get(stage.boxId(key))?.to({ x, y, w, h });
    }
    for (const [id, { x, y }] of Object.entries(stage.at.cards)) {
      stage.cards.get(id)?.to({ x, y });
    }
    this.circles.draw();
  }

  /** What only a cell here has: its dots after its name, and the colours of the circles that share it. */
  dressCells(): void {
    const { stage, over } = this;
    for (const { key, keys, line } of this.picture.cells.values()) {
      const el = stage.boxes.get(stage.boxId(key))?.el;
      if (!el) continue;
      const circles = over?.key === key ? over.inside : keys;
      const part = 100 / circles.length;
      el.classList.toggle("line", line);
      el.classList.toggle("shared", circles.length > 1);
      if (circles.length < 2) continue;
      const colors = circles.map(
        (id, i) => `${this.categoryColor(id)} ${i * part}% ${(i + 1) * part}%`,
      );
      el.style.setProperty(
        "--share",
        `conic-gradient(from 45deg, ${colors.join(", ")})`,
      );
    }
  }

  private writeHint(): void {
    const { stage, picture } = this;
    const none = !picture.circles.size && picture.cells.size > 0;
    const how = stage.data.canTag
      ? 'No categories yet. Make the first one with "New category", or drag a tag up there.'
      : "Nobody has sorted these tags into categories yet.";
    write(this.hint, none ? how : "");
  }

  /** It lights up for a moment: it was put here. */
  land(key: string): void {
    const el = this.stage.boxes.get(this.stage.boxId(key))?.el;
    if (!el) return;
    el.classList.add("landed");
    setTimeout(() => el.classList.remove("landed"), 1100);
  }

  // ── What the stage asks a view ──────────────────────────────────────────

  onCard(): string {
    return "";
  }

  boxOf(): null {
    return null;
  }

  own(): OwnBox | null {
    return null;
  }

  hotOf(draft: MapTask): string {
    return draft.labels[0] ?? TO_SORT;
  }

  along(): CardChange[] {
    return [];
  }

  swipe(): void {}

  wheel(): boolean {
    return false;
  }

  rectOf(id: string): Rect | null {
    return this.stage.at.cards[id] ?? null;
  }

  reveal(id: string): void {
    const { scroller } = this.stage.places;
    const { scrollLeft: left, clientWidth: W } = scroller;
    const r = this.rectOf(id);
    if (r && (r.x < left || r.x + r.w > left + W)) {
      scroller.scrollLeft = r.x - W / 2;
    }
  }

  placeIn(key: string, { x, y }: Point): number {
    return dotUnder(this.picture.cells.get(key)!, x, y);
  }

  take(press: Press): boolean {
    return this.hand.take(press);
  }

  /** Only this tag, with its cards. */
  open(key: string): void {
    const { host, choices } = this.stage;
    if (choices.divide !== "tag") host.choose({ divide: "tag" });
    host.look("map", key);
  }

  /** Into the nearest tag that way. */
  nudge(id: string, [dx, dy]: readonly [number, number]): void {
    const { stage, picture } = this;
    const task = stage.byId.get(id);
    const from = task && picture.cells.get(stage.keyOf(task));
    if (!from || !stage.allowed([id]).length) return;
    let next: Cell | null = null;
    let least = Infinity;
    for (const cell of picture.cells.values()) {
      const x = cell.x - from.x;
      const y = cell.y - from.y;
      const along = x * dx + y * dy;
      if (along < 4) continue;
      const far = along + 2 * Math.abs(x * dy + y * dx);
      if (far >= least) continue;
      least = far;
      next = cell;
    }
    if (!next) return;
    this.put(id, next.key);
    stage.relayout();
    stage.land(id);
    this.reveal(id);
    this.stood(id);
  }

  // ── Pointing at things ──────────────────────────────────────────────────

  /** This tag bright, with its categories and the tags it has tasks in common with. */
  private light(key: string | null): void {
    const { stage, threads, circles } = this;
    this.lit = key;
    stage.places.world.classList.toggle("hush", key !== null);
    const near = new Set(
      key === null ? [] : [key, ...threads.of(key).map((t) => t.key)],
    );
    threads.light(key);
    circles.mark(key === null ? [] : this.keysOf(key), "mine");
    for (const box of stage.boxes.values()) {
      box.el.classList.toggle("on", near.has(box.key));
    }
    for (const [id, { el }] of stage.cards) {
      const box = stage.at.cards[id]?.box;
      el.classList.toggle("on", box !== undefined && near.has(box));
    }
  }

  /** Nothing is pointed at any more. */
  leaveIt(): void {
    this.pointed = null;
    if (this.lit !== null) this.light(null);
    this.circles.light([]);
    this.tip.hide();
  }

  private point = (e: PointerEvent) => {
    if (e.pointerType === "touch" || this.stage.drag || e.buttons) return;
    this.pointAt(e.target as Element, e.clientX, e.clientY);
  };

  private pointAt(el: Element, x: number, y: number): void {
    const { stage, circles, tip } = this;
    const id = el.closest<HTMLElement>(".mc")?.dataset.id;
    const cell = el.closest<HTMLElement>(".zone")?.dataset.box;
    const name = el.closest<SVGElement>(".catname")?.dataset.key;
    const at = stage.toWorld(x, y);
    const inside = circlesAt(this.picture, at.x, at.y);
    const what =
      id ?? (cell !== undefined ? `tag:${cell}` : (name ?? inside.join()));
    if (what === this.pointed) return;
    this.pointed = what;
    const over = id !== undefined || cell !== undefined || name !== undefined;
    this.light(cell ?? null);
    circles.light(over ? [] : inside);
    circles.mark(name ? [name] : [], "held");
    if (id !== undefined) this.sayTask(id);
    else if (cell !== undefined) this.sayTag(cell);
    else if (name !== undefined) this.sayCategory(name, x, y);
    else if (inside.length) this.sayRegion(inside, x, y);
    else tip.hide();
  }

  private sayTask(id: string, more = ""): void {
    const { stage } = this;
    const task = stage.byId.get(id);
    const card = stage.cards.get(id);
    if (!task || !card) return;
    const { labels, title, status, due, subs, subsDone } = task;
    const tags = labels.map((label) => stage.tagName(label)).join(", ");
    const date = stage.dueName(task);
    const day = date && `, ${due ? "due " : ""}${date}`;
    const steps = subs ? `<em>${subsDone} of ${subs} steps</em>` : "";
    this.tip.show(
      `<small>${esc(tags || "To sort")}</small><b>${esc(title)}</b>` +
        `<p>${STATUS[status]}${day}${steps}</p>${more}`,
      card.el.getBoundingClientRect(),
      stage.colorOf(labels[0]),
    );
  }

  private sayTag(key: string): void {
    const { stage } = this;
    const box = stage.boxes.get(stage.boxId(key));
    if (!box) return;
    const names = this.keysOf(key).map((id) => this.categoryName(id));
    const where =
      key === TO_SORT
        ? "Tasks with no tag"
        : names.length
          ? `In ${and(names)}`
          : "In no category";
    const common = this.threads
      .of(key)
      .slice(0, 6)
      .map(
        (other) =>
          `<span style="--k:${stage.colorOf(other.key)}"><i></i>${esc(stage.tagName(other.key))} ${other.n}</span>`,
      )
      .join("");
    this.tip.show(
      `<b>${esc(stage.tagName(key))}</b><p>${esc(`${this.holds([key])}. ${where}`)}</p>` +
        (common && `<dl><dt>Tasks in common with</dt><dd>${common}</dd></dl>`),
      box.el.getBoundingClientRect(),
      stage.colorOf(key),
    );
  }

  private sayCategory(id: string, x: number, y: number): void {
    const can = this.stage.data.canTag;
    const n = [...this.picture.cells.values()].filter((c) =>
      c.keys.includes(id),
    ).length;
    const holds = n === 1 ? "1 tag" : `${n} tags`;
    this.tip.show(
      `<b>${esc(this.categoryName(id))}</b><p>${can ? "Click for another name or color" : holds}</p>`,
      around(x, y, 14),
      this.categoryColor(id),
    );
  }

  /** What stands exactly where these cross. */
  private sayRegion(inside: string[], x: number, y: number): void {
    const { stage } = this;
    const names = inside.map((id) => this.categoryName(id));
    const here = [...this.picture.cells.values()]
      .filter(
        ({ keys }) =>
          keys.length === inside.length &&
          inside.every((id) => keys.includes(id)),
      )
      .map((cell) => cell.key);
    const tags = here.map((key) => stage.tagName(key)).join(", ");
    const empty = stage.data.canTag
      ? "Nothing here yet. Drag a tag in."
      : "Nothing here yet";
    const shared = inside.length > 1;
    this.tip.show(
      `<b>${esc(`${shared ? "Shared by" : "Only in"} ${and(names)}`)}</b>` +
        `<p>${here.length ? `${esc(tags)}<em>${esc(this.holds(here))}</em>` : empty}</p>`,
      around(x, y, 16),
      shared ? "var(--ink)" : this.categoryColor(inside[0]),
    );
  }

  /** How many tasks these tags have. A task is one dot, under its first tag: when that is another one, it says which. */
  private holds(keys: string[]): string {
    const { stage } = this;
    const tasks = [...stage.byId.values()].filter(
      (task) =>
        stage.shows(task) &&
        (task.labels.length ? task.labels : [TO_SORT]).some((label) =>
          keys.includes(label),
        ),
    );
    const away = tasks.filter((task) => !keys.includes(stage.keyOf(task)));
    if (!away.length) return tasksSaid(tasks.length);
    const where = [
      ...new Set(away.map((task) => stage.boxName(stage.keyOf(task)))),
    ];
    const some = away.length < tasks.length ? `${away.length} of them ` : "";
    return `${tasksSaid(tasks.length)}, ${some}shown in ${and(where.slice(0, 3))}`;
  }

  stood(id: string): void {
    this.leaveIt();
    this.pointed = id;
    this.sayTask(id);
  }

  /** A finger shows a dot, a tag or a piece first, and opens a dot with a second tap. */
  clicked({ el, id, touch, x, y }: Press): boolean {
    const name = el.closest<SVGElement>(".catname")?.dataset.key;
    if (name) {
      this.pressed = name;
      return true;
    }
    const tag = el.closest(".zone") !== null;
    if (!touch) return tag;
    if (id !== undefined && id === this.tapped) {
      this.tapped = null;
      this.leaveIt();
      return false;
    }
    this.pointAt(el, x, y);
    if (id === undefined) return tag;
    this.tapped = id;
    this.sayTask(id, "<p>Tap it again to open it.</p>");
    return true;
  }
}

/** Everything that says where things should stand. */
const signature = ({ circles, cells }: Picture): string =>
  JSON.stringify([
    [...circles.values()].map(({ key, home }) => [key, home.x, home.y]),
    [...cells.values()].map(({ key, hw, hh, keys }) => [key, hw, hh, keys]),
  ]);
