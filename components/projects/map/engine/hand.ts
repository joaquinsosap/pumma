// The hand: pressing, dragging cards, dragging a whole box by its name, and drawing around several.

import { ordersAt, relabel, TO_SORT, type CardChange } from "@/lib/project-map";
import { insideShape, placeInBox } from "@/lib/project-map-layout";
import { burst, make, one } from "./dom";
import { clamp } from "./spring";
import {
  DRAFT_ID,
  tasksSaid,
  write,
  type BoxThing,
  type CardThing,
  type Drag,
  type Point,
  type Stage,
} from "./stage";
import type { Peek } from "./peek";
import type { MapTask } from "./types";
import type { Week } from "./week";

type Press = Point & {
  id?: string;
  box?: string;
  /** It began on the checkbox, so letting go is not a click on the card. */
  tick: boolean;
  touch: boolean;
  /** With a key that picks several. */
  keys: boolean;
  timer?: number;
};

type Ghost = ReturnType<Stage["ghostOf"]> & { id: string; n: number };

/** A finger rests this long before it takes something; before that it scrolls. */
const HOLD_MS = 260;
/** Over another name this long, the two boxes join. */
const JOIN_MS = 650;
/** Over another box this long, that one makes way. */
const MAKE_WAY_MS = 150;

export class Hand {
  private press: Press | null = null;
  /** A drag that began on a checkbox ends without ticking it. */
  private mute = -Infinity;
  /** Hanging beside the well while their tag gets a name. */
  private hanging: { ids: string[]; ghosts: Ghost[] } | null = null;
  private readonly off = new AbortController();

  constructor(
    private readonly stage: Stage,
    private readonly week: Week,
    private readonly peek: Peek,
  ) {
    const { signal } = this.off;
    const { scroller } = stage.places;
    scroller.addEventListener("pointerdown", this.onDown, { signal });
    scroller.addEventListener("click", this.onClick, { signal });
    scroller.addEventListener("dblclick", this.onDouble, { signal });
    window.addEventListener("pointermove", this.onMove, { signal });
    window.addEventListener("pointerup", this.onUp, { signal });
    window.addEventListener("pointercancel", this.onUp, { signal });
    window.addEventListener("click", this.onAnyClick, {
      signal,
      capture: true,
    });
    window.addEventListener(
      "touchmove",
      (e) => {
        if (stage.drag) e.preventDefault();
      },
      { signal, passive: false },
    );
    // Going to another window with the button down: the button comes up over there.
    window.addEventListener("blur", () => stage.drag?.cancel(), { signal });
  }

  destroy(): void {
    clearTimeout(this.press?.timer);
    this.off.abort();
  }

  /** Something is being pressed or carried, so the page does not answer to being pointed at. */
  get busy(): boolean {
    return Boolean(this.press || this.stage.drag);
  }

  // ── Pressing ────────────────────────────────────────────────────────────

  private onDown = (e: PointerEvent) => {
    const { stage } = this;
    if (e.button || stage.drag || this.press) return;
    const target = e.target as Element;
    if (target.closest(".acts, .zh button")) return;
    const card = target.closest<HTMLElement>(".mc");
    const head = target.closest(".zh");
    const touch = e.pointerType === "touch";
    const press: Press = {
      x: e.clientX,
      y: e.clientY,
      id: card?.dataset.id,
      box: head?.closest<HTMLElement>(".zone")?.dataset.box,
      tick: Boolean(target.closest(".tick")),
      touch,
      keys: e.metaKey || e.ctrlKey || e.shiftKey,
    };
    this.press = press;
    if (touch) {
      press.timer = window.setTimeout(() => {
        if (this.press !== press) return;
        this.press = null;
        if (this.begin(press)) navigator.vibrate?.(12);
      }, HOLD_MS);
      return;
    }
    // No text is selected by dragging, so the browser does not move the focus either: the bar is left by hand.
    e.preventDefault();
    const { activeElement } = document;
    if (activeElement instanceof HTMLElement) activeElement.blur();
  };

  private onMove = (e: PointerEvent) => {
    const { press, stage } = this;
    if (press) {
      const far = Math.hypot(e.clientX - press.x, e.clientY - press.y);
      if (press.touch) {
        if (far > 9) this.letPressGo();
      } else if (far > 5) {
        this.press = null;
        if (press.tick) this.mute = Infinity;
        this.begin(press);
      }
    }
    stage.drag?.move(e.clientX, e.clientY);
  };

  private letPressGo(): void {
    clearTimeout(this.press?.timer);
    this.press = null;
  }

  /** The press became a drag. */
  private begin(press: Press): boolean {
    const { stage } = this;
    const { id, box, x, y } = press;
    this.peek.close();
    if (id) {
      if (id === DRAFT_ID) return false;
      return this.takeCards(id, x, y);
    }
    if (box !== undefined) return stage.data.canEdit && this.takeBox(box, x, y);
    if (press.touch) return false;
    this.startLasso(x, y, press.keys);
    return true;
  }

  private onUp = (e: PointerEvent) => {
    const { stage, press } = this;
    if (press) {
      this.letPressGo();
      if (e.type === "pointerup" && !press.tick) this.clicked(press);
      return;
    }
    if (!stage.drag) return;
    if (e.type === "pointercancel") stage.drag.cancel();
    else stage.drag.drop(e.clientX, e.clientY);
    if (this.mute === Infinity) this.mute = performance.now();
  };

  private onAnyClick = (e: MouseEvent) => {
    if (performance.now() - this.mute > 60) return;
    e.stopPropagation();
    e.preventDefault();
  };

  private clicked({ id, box, keys }: Press): void {
    const { stage } = this;
    const { picked } = stage;
    if (id === DRAFT_ID) return;
    if (id) {
      if (!keys) return stage.host.open(id);
      if (!picked.delete(id)) picked.add(id);
      return stage.relayout();
    }
    if (box !== undefined) {
      if (stage.focus !== null && box !== stage.focus) stage.focusOn(box);
      return;
    }
    if (picked.size || stage.lens !== null) this.unpick();
  }

  unpick(): void {
    this.stage.letPickedGo();
    this.stage.lens = null;
    this.stage.relayout();
  }

  /** The buttons on a box's name and on a card. */
  private onClick = (e: MouseEvent) => {
    const { stage } = this;
    const target = e.target as Element;
    const button = target.closest<HTMLElement>(".zh button");
    if (button) {
      const key = button.closest<HTMLElement>(".zone")!.dataset.box!;
      const alone = button.classList.contains("wide") || stage.focus !== null;
      return alone ? stage.focusOn(key) : stage.fold(key);
    }
    const id = target.closest<HTMLElement>(".mc")?.dataset.id;
    const task = id && stage.byId.get(id);
    if (!task || id === DRAFT_ID) return;
    const act = target.closest<HTMLElement>(".acts button");
    if (act) {
      this.peek.close();
      if (act.dataset.a === "step") return this.toggleStep(task);
      if (!stage.allowed([id]).length) return;
      return stage.host.askDay([id], act.getBoundingClientRect());
    }
    if (target.closest(".tick")) {
      this.peek.close();
      if (task.status === "done") stage.setStep(id, "todo");
      else stage.finish([id]);
    }
  };

  toggleStep(task: MapTask): void {
    this.stage.setStep(task.id, task.status === "doing" ? "todo" : "doing");
  }

  private onDouble = (e: MouseEvent) => {
    const target = e.target as Element;
    if (target.closest("button")) return;
    const box = target.closest(".zh")?.closest<HTMLElement>(".zone");
    if (box) this.stage.focusOn(box.dataset.box!);
  };

  // ── Cards ───────────────────────────────────────────────────────────────

  private takeCards(first: string, x: number, y: number): boolean {
    const { stage } = this;
    const { picked, at } = stage;
    let ids = [first];
    if (picked.has(first)) {
      const place = (id: string) => at.cards[id];
      const rest = [...picked]
        .filter((id) => id !== first && place(id) && !place(id).hidden)
        .sort((a, b) => place(a).x - place(b).x || place(a).y - place(b).y);
      ids = [first, ...rest];
    } else {
      stage.letPickedGo();
    }
    ids = stage.allowed(ids);
    // The one under the hand is the one being carried.
    if (ids[0] !== first) return false;

    const rects = ids.map((id) =>
      stage.cards.get(id)!.el.getBoundingClientRect(),
    );
    const gx = Math.min(250, clamp(x - rects[0].left, 0, rects[0].width));
    const gy = clamp(y - rects[0].top, 0, rects[0].height);
    const ghosts = ids.slice(0, 16).map((id, n) => {
      const ghost = stage.ghostOf(stage.cards.get(id)!, rects[n]);
      const { copy, el, thing } = ghost;
      copy.style.transformOrigin = `${gx}px ${gy}px`;
      el.style.zIndex = String(40 - n);
      if (n) {
        thing.k = 330;
        thing.c = 30;
      }
      thing.to({ w: Math.min(rects[n].width, 320) });
      return { ...ghost, id, n };
    });
    if (ids.length > 1) {
      ghosts[0].copy.append(make("cnt", String(ids.length), "span"));
    }

    const home = stage.keyOf(stage.byId.get(first)!);
    const trail = [{ t: performance.now(), x, y }];
    const { body } = document;
    const end = () => {
      stage.drag = null;
      stage.over = null;
      body.classList.remove("map-carrying");
      stage.places.well.classList.remove("on");
    };
    const drag: Drag = {
      kind: "cards",
      x,
      y,
      held: new Set(ids),
      keeps: [...new Set(ids.map((id) => stage.keyOf(stage.byId.get(id)!)))],
      move: (mx, my) => {
        drag.x = mx;
        drag.y = my;
        trail.push({ t: performance.now(), x: mx, y: my });
        if (trail.length > 90) trail.shift();
        if (this.findUnder(mx, my)) stage.relayout();
      },
      drop: (dx, dy) => {
        this.throwOn(trail, dx, dy);
        const { over } = stage;
        const day = this.week.letGo();
        end();
        if (over && "well" in over) return this.hang(ids, ghosts);
        if (day !== null) return this.dropOnDay(ids, ghosts, day);
        if (over && "box" in over) {
          this.putInBox(ids, over.box, over.index, home);
        }
        ghosts.forEach((g) => this.flyHome(g));
        if (ids.length > 1) stage.letPickedGo();
        stage.relayout();
        stage.catchUp();
      },
      cancel: () => {
        this.week.letGo();
        end();
        ghosts.forEach((g) => this.flyHome(g));
        stage.relayout();
        stage.catchUp();
      },
    };
    stage.drag = drag;
    body.classList.add("map-carrying");
    this.findUnder(x, y);
    stage.relayout();
    stage.loop.jobs.add((now) => {
      if (stage.drag !== drag) return false;
      this.follow(ghosts, trail, now, gx, gy);
      this.scrollAtEdges(drag);
      return true;
    });
    stage.loop.wake();
    return true;
  }

  /** Several follow the road the hand took, one behind the other, and close up into a pile when it stops. */
  private follow(
    ghosts: Ghost[],
    trail: { t: number; x: number; y: number }[],
    now: number,
    gx: number,
    gy: number,
  ): void {
    const small = this.week.rise > 0.6 ? 0.82 : 1.04;
    for (const { n, thing } of ghosts) {
      const at = now - n * 36;
      const p = trail.findLast((q) => !n || q.t <= at) ?? trail[0];
      thing.to({ x: p.x - gx + n * 4, y: p.y - gy + n * 6, s: small });
      thing.r = clamp(thing.v.x * 0.0045, -9, 9);
    }
  }

  private scrollAtEdges(drag: Drag): void {
    const { stage } = this;
    const { scroller } = stage.places;
    if (stage.at.height <= scroller.clientHeight + 1) return;
    const { top, bottom } = scroller.getBoundingClientRect();
    let by = 0;
    if (drag.y < top + 46) by = -(top + 46 - drag.y) / 4;
    else if (drag.y > bottom - 46 && drag.y < bottom) {
      by = (drag.y - bottom + 46) / 4;
    }
    if (!by) return;
    const was = scroller.scrollTop;
    scroller.scrollTop += clamp(by, -16, 16);
    if (scroller.scrollTop !== was) drag.move(drag.x, drag.y);
  }

  /** What is under the hand: a day, the well for a new tag, or a place in a box. True when it changed. */
  private findUnder(x: number, y: number): boolean {
    const { stage, week } = this;
    const { well, scroller } = stage.places;
    const was = JSON.stringify(stage.over);
    const day = week.follow(x, y);
    stage.over = null;
    const w = well.getBoundingClientRect();
    const inWell =
      stage.data.canTag &&
      x > w.left &&
      x < w.right &&
      y > w.top - 10 &&
      y < w.bottom;
    if (week.aim !== null) {
      // Over the days nothing in the boxes opens.
    } else if (inWell) {
      stage.over = { well: true };
    } else {
      const r = scroller.getBoundingClientRect();
      const p = stage.toWorld(x, y);
      const key =
        y > r.top - 6 && y < r.bottom + 30 ? this.boxUnder(p, 5) : null;
      if (key !== null) {
        const box = {
          key,
          ids: stage.idsIn(key, true),
          runOf: stage.choices.divide === "tag" ? null : stage.runOf,
        };
        const { size, boxes } = stage.at;
        const index = placeInBox(
          boxes[key],
          box,
          size,
          stage.measure,
          p.x,
          p.y,
        );
        stage.over = { box: key, index };
      }
    }
    well.classList.toggle("on", Boolean(stage.over && "well" in stage.over));
    return day || was !== JSON.stringify(stage.over);
  }

  private boxUnder({ x, y }: Point, slack = 0): string | null {
    for (const [key, r] of Object.entries(this.stage.at.boxes)) {
      if (
        x >= r.x - slack &&
        x <= r.x + r.w + slack &&
        y >= r.y - slack &&
        y <= r.y + r.h + slack
      ) {
        return key;
      }
    }
    return null;
  }

  /** Thrown, it lands where it was heading. */
  private throwOn(
    trail: { t: number; x: number; y: number }[],
    x: number,
    y: number,
  ): void {
    const now = performance.now();
    const from = trail.find((p) => now - p.t < 90) ?? trail[trail.length - 1];
    const ms = Math.max(16, now - from.t);
    const vx = (x - from.x) / ms;
    const vy = (y - from.y) / ms;
    if (Math.hypot(vx, vy) < 1.1 || this.week.aim !== null) return;
    this.findUnder(
      clamp(x + vx * 170, 0, innerWidth),
      clamp(y + vy * 170, 0, innerHeight),
    );
  }

  private dropOnDay(ids: string[], ghosts: Ghost[], n: number): void {
    const { stage, week } = this;
    if (week.asks(n)) {
      ghosts.forEach((g) => this.flyHome(g));
      stage.relayout();
    } else {
      const r = week.rectOf(n);
      ghosts.forEach(({ el, thing }, i) => {
        thing.k = 260;
        thing.rest = () => el.remove();
        const x = r.left + r.width / 2 - thing.p.w / 2;
        thing.to({ x, y: r.top + 24, s: 0.08, o: 0.1 }, { wait: i * 45 });
      });
    }
    week.give(ids, n);
    stage.catchUp();
  }

  /** Cards take this place in a box, and what the box stands for. `home` is the box they were taken from. */
  putInBox(ids: string[], to: string, index: number, home?: string): void {
    const { stage } = this;
    const { divide } = stage.choices;
    let moving = ids;
    if (divide === "step") {
      const changes = ids.filter((id) => stage.byId.get(id)!.status !== to);
      const ok = stage.allowed(changes, true);
      moving = ids.filter((id) => !changes.includes(id) || ok.includes(id));
      if (!moving.length) return;
    }

    const changes = new Map<string, CardChange>();
    const change = (id: string, some: Omit<CardChange, "id">) =>
      changes.set(id, { ...changes.get(id), id, ...some });
    for (const id of moving) {
      const task = stage.byId.get(id)!;
      if (stage.keyOf(task) === to) continue;
      if (divide === "tag") change(id, { labels: relabel(task.labels, to) });
      else if (divide === "step") {
        change(id, { status: to as MapTask["status"] });
      } else change(id, { priority: to as MapTask["priority"] });
    }

    // The order the box would have, with the cards already of this box.
    const carried = new Set(moving);
    const others = stage
      .idsIn(to)
      .filter((id) => !carried.has(id) && id !== DRAFT_ID);
    others.splice(clamp(index, 0, others.length), 0, ...moving);
    const after = (id: string) => ({
      ...stage.byId.get(id)!,
      ...changes.get(id),
    });
    // Finished ones stand under the open ones, and a step or priority is split by tag:
    // a card only takes a number among those it can really stand between.
    const group = (id: string) => {
      const task = after(id);
      const tag = divide === "tag" ? "" : (task.labels[0] ?? TO_SORT);
      return `${task.status === "done"}|${tag}`;
    };
    for (const g of new Set(moving.map(group))) {
      const list = others.filter((id) => group(id) === g).map(after);
      const at = list.findIndex((t) => carried.has(t.id));
      const orders = ordersAt(
        list.filter((t) => !carried.has(t.id)),
        list.filter((t) => carried.has(t.id)),
        at,
      );
      for (const [id, order] of orders) change(id, { order });
    }

    const elsewhere = moving.some(
      (id) => stage.keyOf(stage.byId.get(id)!) !== to,
    );
    const said =
      elsewhere && (to !== home || moving.length > 1)
        ? `${tasksSaid(moving.length)} to ${stage.boxName(to)}`
        : null;
    if (!said && changes.size) stage.host.announce("Moved");
    if (divide === "step" && to === "done" && elsewhere) {
      const r = stage.boxes.get(stage.boxId(to))?.el.getBoundingClientRect();
      if (r) {
        burst(stage.loop, stage.air, r.left + 30, r.top + 20, "var(--habits)");
      }
    }
    stage.change([...changes.values()], said);
  }

  /** The card in the air comes down on its place, wherever that place has moved to meanwhile. */
  private flyHome({ id, n, el, copy, thing }: Ghost): void {
    const { stage } = this;
    const { loop } = stage;
    const card = stage.cards.get(id);
    if (!card || loop.still) {
      el.remove();
      return;
    }
    card.flying = true;
    copy.style.transformOrigin = "";
    copy.querySelector(".cnt")?.remove();
    thing.k = 300;
    thing.c = 29;
    const start = performance.now() + n * 42;
    loop.jobs.add((now) => {
      if (now < start) return true;
      const to = stage.toView(card.t.x, card.t.y);
      thing.to({ ...to, w: card.t.w, h: card.t.h, s: 1, o: 1 });
      thing.r *= 0.82;
      const near =
        Math.hypot(thing.p.x - to.x, thing.p.y - to.y) < 1.5 &&
        Math.abs(thing.v.y) < 40;
      if (!near && now - start < 620) return true;
      el.remove();
      loop.live.delete(thing);
      this.settle(card);
      if (card.t.o) stage.land(id);
      return false;
    });
    loop.wake();
  }

  private settle(card: CardThing): void {
    card.flying = false;
    card.el.classList.remove("slot");
  }

  // ── A new tag ───────────────────────────────────────────────────────────

  /** Let go on the well: the cards hang beside it while the tag gets its name. */
  private hang(ids: string[], ghosts: Ghost[]): void {
    const { stage } = this;
    const r = stage.places.well.getBoundingClientRect();
    stage.hold();
    this.hanging = { ids, ghosts };
    ghosts.forEach(({ id, n, thing }) => {
      const card = stage.cards.get(id);
      if (card) card.flying = true;
      thing.r = 0;
      thing.to({ x: r.left - thing.p.w - 14, y: r.top + 2 + n * 5, s: 0.96 });
    });
    stage.relayout();
    stage.host.askName(r);
  }

  /** The name that was typed, or null when they thought better of it. */
  named(name: string | null): void {
    const { stage, hanging } = this;
    if (!hanging) return;
    this.hanging = null;
    const { ids, ghosts } = hanging;
    for (const id of ids) {
      const card = stage.cards.get(id);
      if (card) this.settle(card);
    }
    if (name) {
      const tag = [...stage.tags.values()].find((t) => t.name === name);
      const key = tag?.id ?? stage.addTag(name);
      const changes = ids.map((id) => ({
        id,
        labels: relabel(stage.byId.get(id)!.labels, key),
      }));
      const said = `${tasksSaid(ids.length)} to ${name}`;
      stage.save(changes, said, tag ? undefined : name);
      stage.apply(changes);
      stage.letPickedGo();
      if (stage.choices.divide !== "tag") stage.host.choose({ divide: "tag" });
    }
    stage.relayout();
    ghosts.forEach((g) => this.flyHome(g));
    stage.relayout();
    stage.release();
  }

  // ── A whole box ─────────────────────────────────────────────────────────

  private takeBox(key: string, x: number, y: number): boolean {
    const { stage, week } = this;
    if (stage.focus !== null) return false;
    const box = stage.boxes.get(stage.boxId(key));
    const rect = stage.at.boxes[key];
    if (!box || !rect) return false;
    const byTag = stage.choices.divide === "tag";
    const p = stage.toWorld(x, y);
    const gx = p.x - rect.x;
    const gy = p.y - rect.y;
    const ids = stage.idsIn(key).filter((id) => id !== DRAFT_ID);
    const order = stage.order;
    const riders = ids.flatMap((id, i) => {
      const card = stage.cards.get(id);
      const r = stage.at.cards[id];
      if (!card || !r) return [];
      const k = card.k;
      // The ones at the end hold on more loosely.
      card.k = 420 - Math.min(230, i * 9);
      card.el.classList.add("up");
      return [{ card, k, dx: r.x - rect.x, dy: r.y - rect.y }];
    });
    const slot = make("zone-slot");
    stage.places.world.prepend(slot);
    box.el.classList.add("lifted");
    box.k = 420;
    box.c = 34;
    document.body.classList.add("map-carrying-box");

    const joining = this.joining(box, key);
    let lastOver = key;
    let wait: { on: string; x: number; y: number; timer: number } | null = null;
    const stopWaiting = () => {
      clearTimeout(wait?.timer);
      wait = null;
    };

    const drag: Drag = {
      kind: "box",
      x,
      y,
      held: new Set(ids),
      keeps: [key],
      move: (mx, my) => {
        drag.x = mx;
        drag.y = my;
        if (week.follow(mx, my)) stage.around.forEach((draw) => draw());
        if (week.aim !== null) {
          stopWaiting();
          return joining.over(null);
        }
        const q = stage.toWorld(mx, my);
        const on = byTag ? this.boxUnder(q) : null;
        if (on === null || on === key) {
          if (on === key) lastOver = key;
          stopWaiting();
          return joining.over(null);
        }
        const r = stage.at.boxes[on];
        const canJoin = stage.data.canTag && key !== TO_SORT && on !== TO_SORT;
        if (canJoin && q.y < r.y + r.head) {
          stopWaiting();
          return joining.over(on);
        }
        joining.over(null);
        if (on === lastOver) return;
        // The others make way when the hand rests there, not when it only passes on its way to somewhere else.
        if (wait?.on === on && Math.hypot(mx - wait.x, my - wait.y) < 46) {
          return;
        }
        stopWaiting();
        const timer = window.setTimeout(() => {
          wait = null;
          if (stage.drag !== drag) return;
          lastOver = on;
          const keys = stage.boxKeys;
          const from = keys.indexOf(key);
          const to = keys.indexOf(on);
          keys.splice(to, 0, ...keys.splice(from, 1));
          stage.order = stage.orderWith(keys);
          stage.replanStrictly();
          stage.relayout();
        }, MAKE_WAY_MS);
        wait = { on, x: mx, y: my, timer };
      },
      drop: () => {
        const into = joining.armed();
        const day = week.letGo();
        put();
        const moved = stage.order;
        stage.order = order;
        if (into !== null) {
          stage.forgetPlan();
          stage.relayout();
          stage.host.join(key, into);
        } else if (day !== null) {
          stage.forgetPlan();
          stage.relayout();
          if (ids.length) week.give(ids, day);
        } else {
          if (moved.join() !== order.join()) stage.arrange({ order: moved });
          stage.relayout();
        }
        stage.catchUp();
      },
      cancel: () => {
        week.letGo();
        put();
        stage.order = order;
        stage.relayout();
        stage.catchUp();
      },
    };
    const put = () => {
      stopWaiting();
      joining.over(null);
      stage.drag = null;
      slot.remove();
      box.el.classList.remove("lifted");
      box.r = 0;
      box.k = 190;
      box.c = 24;
      for (const { card, k } of riders) {
        card.k = k;
        card.el.classList.remove("up");
      }
      document.body.classList.remove("map-carrying-box");
    };

    stage.drag = drag;
    stage.loop.jobs.add(() => {
      if (stage.drag !== drag) return false;
      const q = stage.toWorld(drag.x, drag.y);
      box.to({ x: q.x - gx, y: q.y - gy, s: 1.012 });
      box.r = clamp(box.v.x * 0.0014, -2.2, 2.2);
      for (const { card, dx, dy } of riders) {
        card.to({ x: box.p.x + dx, y: box.p.y + dy });
      }
      const r = stage.at.boxes[key] ?? rect;
      Object.assign(slot.style, {
        left: `${r.x}px`,
        top: `${r.y}px`,
        width: `${r.w}px`,
        height: `${r.h}px`,
      });
      this.scrollAtEdges(drag);
      return true;
    });
    stage.loop.wake();
    return true;
  }

  /** Held over another one's name it fills up, and when it is full letting go joins the two. */
  private joining(box: BoxThing, key: string) {
    const { stage } = this;
    const mine = one(box.el, ".nm");
    let on: string | null = null;
    let full = false;
    let timer = 0;
    const elOf = (other: string) => stage.boxes.get(stage.boxId(other))?.el;
    const say = (nm: HTMLElement, text: string, back: string) => {
      write(nm, text);
      if (text === back) delete nm.dataset.said;
      else nm.dataset.said = "1";
    };
    return {
      armed: () => (full ? on : null),
      over: (next: string | null) => {
        if (next === on) return;
        clearTimeout(timer);
        const was = on === null ? null : elOf(on);
        if (was) {
          was.classList.remove("arming", "armed");
          say(one(was, ".nm"), stage.boxName(on!), stage.boxName(on!));
        }
        say(mine, stage.boxName(key), stage.boxName(key));
        on = next;
        full = false;
        const el = next === null ? null : elOf(next);
        if (!el || next === null) return;
        el.classList.add("arming");
        timer = window.setTimeout(() => {
          full = true;
          el.classList.add("armed");
          const [a, b] = [stage.boxName(next), stage.boxName(key)];
          say(one(el, ".nm"), `${a} + ${b}`, a);
          say(mine, `${b} joins ${a}`, b);
          navigator.vibrate?.(15);
        }, JOIN_MS);
      },
    };
  }

  // ── Drawing around several ──────────────────────────────────────────────

  private startLasso(x: number, y: number, add: boolean): void {
    const { stage } = this;
    const SVG = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(SVG, "svg");
    const line = document.createElementNS(SVG, "path");
    svg.setAttribute("class", "lasso");
    svg.style.width = `${stage.at.width}px`;
    svg.style.height = `${stage.at.height}px`;
    svg.append(line);
    stage.places.world.append(svg);
    const path = [stage.toWorld(x, y)];
    const had = new Set(add ? stage.picked : []);
    if (!add) stage.letPickedGo();
    const end = () => {
      svg.remove();
      stage.drag = null;
      stage.relayout();
      stage.catchUp();
    };
    const drag: Drag = {
      kind: "lasso",
      x,
      y,
      held: new Set(),
      keeps: [],
      move: (mx, my) => {
        const p = stage.toWorld(mx, my);
        const last = path[path.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) < 4) return;
        path.push(p);
        const points = path.map((q) => `${q.x.toFixed(0)} ${q.y.toFixed(0)}`);
        line.setAttribute("d", `M${points.join("L")}Z`);
        this.pickInside(path, had);
      },
      drop: end,
      cancel: () => {
        stage.picked = had;
        end();
      },
    };
    stage.drag = drag;
  }

  private pickInside(path: Point[], had: Set<string>): void {
    const { stage } = this;
    const now = new Set(had);
    const xs = path.map((p) => p.x);
    const ys = path.map((p) => p.y);
    const [left, right] = [Math.min(...xs), Math.max(...xs)];
    const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
    for (const [id, r] of Object.entries(stage.at.cards)) {
      if (r.hidden || id === DRAFT_ID) continue;
      if (r.y > bottom || r.y + r.h < top) continue;
      if (r.x > right || r.x + r.w < left) continue;
      // Touched counts: a card is wide and flat, so anywhere along its middle line.
      const touched = [0.12, 0.3, 0.5, 0.7, 0.88].some((part) =>
        insideShape(path, r.x + r.w * part, r.y + r.h / 2),
      );
      if (touched) now.add(id);
    }
    stage.picked = now;
    for (const [id, card] of stage.cards) {
      card.el.classList.toggle("sel", now.has(id));
    }
  }
}
