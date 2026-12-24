// Dragging in the Venn: a tag into other categories, and a circle to another place.
//
// The tasks in it are carried by the page's own hand, as on the map.

import {
  categoriesOf,
  NOT_YOURS_TO_SORT,
  sortedInto,
} from "@/lib/project-categories";
import { TO_SORT } from "@/lib/project-map";
import { circlesAt, leanFor, putBack, standing } from "@/lib/project-venn";
import { esc } from "./dom";
import { clamp, Thing } from "./spring";
import type { Drag, Point, Press } from "./stage";
import { and, type Venn } from "./venn";

/** Held tightly while they are in the hand. Answers what lets them go. */
function firm(things: Thing<HTMLElement | SVGElement>[]): () => void {
  const was = things.map(({ k, c }) => ({ k, c }));
  for (const thing of things) Object.assign(thing, { k: 520, c: 38 });
  return () => things.forEach((thing, i) => Object.assign(thing, was[i]));
}

export class VennHand {
  constructor(private readonly venn: Venn) {}

  take({ el, x, y }: Press): boolean {
    const { venn } = this;
    const { stage, picture } = venn;
    const at = stage.toWorld(x, y);
    const key = el.closest<HTMLElement>(".zone")?.dataset.box;
    if (key === TO_SORT) return false;
    const name = el.closest<SVGElement>(".catname")?.dataset.key;
    // Where some cross, the one whose middle is the nearest.
    const deep = (circle: string) => {
      const c = picture.circles.get(circle)!;
      return Math.hypot(at.x - c.x, at.y - c.y) / c.r;
    };
    const [circle] = name
      ? [name]
      : circlesAt(picture, at.x, at.y).sort((a, b) => deep(a) - deep(b));
    if (key === undefined && !circle) return false;
    if (!stage.data.canTag) {
      stage.host.say(NOT_YOURS_TO_SORT);
      return false;
    }
    if (key !== undefined) this.takeTag(key, at);
    else this.takeCircle(circle, at);
    return true;
  }

  /** The place on the page under the hand, or the nearest one that shows. */
  private onPage(x: number, y: number): Point {
    const { scroller } = this.venn.stage.places;
    const r = scroller.getBoundingClientRect();
    return this.venn.stage.toWorld(
      clamp(x, r.left + 2, r.left + scroller.clientWidth - 2),
      clamp(y, r.top + 2, r.bottom - 2),
    );
  }

  private takeTag(key: string, at: Point): void {
    const { venn } = this;
    const { stage, picture, circles, tip } = venn;
    const cell = picture.cells.get(key)!;
    const box = stage.boxes.get(stage.boxId(key))!;
    const was = standing(picture);
    const home = categoriesOf(stage.categories, key);
    const dx = at.x - cell.x;
    const dy = at.y - cell.y;
    const ids = stage.idsIn(key);
    const dots = ids.flatMap((id) => stage.cards.get(id) ?? []);
    const { well, scroller } = stage.places;
    const { body } = document;
    const loosen = firm([box, ...dots]);
    dots.forEach(({ el }) => el.classList.add("up"));
    box.el.classList.add("lifted");
    body.classList.add("map-carrying-tag");
    cell.free = true;
    let inWell = false;
    let inside: string[] | null = null;

    const end = () => {
      stage.drag = null;
      cell.free = false;
      picture.lean = null;
      venn.over = null;
      loosen();
      dots.forEach(({ el }) => el.classList.remove("up"));
      box.r = 0;
      box.el.classList.remove("lifted");
      body.classList.remove("map-carrying-tag");
      well.classList.remove("on");
      circles.light([]);
      tip.hide();
    };
    const drag: Drag = {
      kind: "tag",
      x: 0,
      y: 0,
      held: new Set(ids),
      keeps: [key],
      move(x, y) {
        drag.x = x;
        drag.y = y;
        const r = well.getBoundingClientRect();
        inWell = x > r.left && x < r.right && y > r.top - 10 && y < r.bottom;
        well.classList.toggle("on", inWell);
      },
      drop: () => {
        const to = inside ?? home;
        end();
        if (inWell) {
          putBack(picture, was);
          stage.relayout();
          venn.nameFor(key, well.getBoundingClientRect());
        } else if ([...to].sort().join() === [...home].sort().join()) {
          venn.settle();
        } else {
          const names = to.map((id) => venn.categoryName(id));
          const where = to.length ? `in ${and(names)}` : "in no category";
          venn.sort(
            sortedInto(stage.categories, key, to),
            `${stage.tagName(key)} is ${where}`,
          );
          venn.land(key);
        }
        stage.catchUp();
      },
      cancel: () => {
        end();
        putBack(picture, was);
        stage.relayout();
        stage.catchUp();
      },
    };
    stage.drag = drag;
    const start = stage.toView(at.x, at.y);
    drag.move(start.x, start.y);

    stage.loop.jobs.add(() => {
      if (stage.drag !== drag) return false;
      const p = this.onPage(drag.x, drag.y);
      // It stays whole on the page also when the hand goes up to the well.
      const { scrollTop: top, clientHeight } = scroller;
      cell.x = p.x - dx;
      cell.y = clamp(p.y - dy, top + cell.hh, top + clientHeight - cell.hh);
      picture.lean = inWell ? null : leanFor(picture, p.x, p.y, key);
      const now = inWell ? [] : circlesAt(picture, p.x, p.y);
      if (now.join() !== inside?.join()) {
        inside = now;
        venn.over = { key, inside };
        circles.light(inside);
        venn.dressCells();
      }
      venn.stir(4);
      box.r = clamp(box.v.x * 0.004, -5, 5);
      const names = now.map((id) => venn.categoryName(id));
      const words = now.length ? `In ${and(names)}` : "In no category";
      // Over the well, that says it.
      if (inWell) tip.hide();
      else {
        tip.show(
          `<b>${esc(stage.tagName(key))}</b><p>${esc(words)}</p>`,
          box.el.getBoundingClientRect(),
          stage.colorOf(key),
          true,
        );
      }
      stage.scrollAtEdges(drag);
      return true;
    });
    stage.loop.wake();
  }

  private takeCircle(key: string, at: Point): void {
    const { venn } = this;
    const { stage, picture, circles } = venn;
    const { W, H } = picture;
    const circle = picture.circles.get(key)!;
    const was = standing(picture);
    const homes = [...picture.circles.values()].map((c) => ({ c, at: c.home }));
    const dx = at.x - circle.x;
    const dy = at.y - circle.y;
    const from = { x: circle.x, y: circle.y };
    const { body } = document;
    const loosen = firm([circles.thing(key)]);
    // The others hold on to where they are now, not to where they once were put.
    for (const { c } of homes) c.home = { x: c.x / W, y: c.y / H };
    circle.pin = true;
    circles.mark([key], "held");
    body.classList.add("map-panning");
    const end = () => {
      stage.drag = null;
      circle.pin = false;
      loosen();
      circles.mark([], "held");
      body.classList.remove("map-panning");
    };
    const cancel = () => {
      end();
      for (const { c, at: home } of homes) c.home = home;
      putBack(picture, was);
      stage.relayout();
      stage.catchUp();
    };
    const drag: Drag = {
      kind: "circle",
      x: 0,
      y: 0,
      held: new Set(),
      keeps: [],
      move(x, y) {
        drag.x = x;
        drag.y = y;
      },
      drop: () => {
        const far = Math.hypot(circle.x - from.x, circle.y - from.y);
        if (far < 3) return cancel();
        end();
        stage.sort(venn.placed(stage.categories), null);
        stage.host.announce("Moved");
        venn.settle();
        stage.catchUp();
      },
      cancel,
    };
    stage.drag = drag;
    const start = stage.toView(at.x, at.y);
    drag.move(start.x, start.y);

    stage.loop.jobs.add(() => {
      if (stage.drag !== drag) return false;
      const p = this.onPage(drag.x, drag.y);
      // Half of it can go over the edge of the page while it is carried.
      const half = circle.r / 2;
      circle.x = clamp(p.x - dx, half, W - half);
      circle.y = clamp(p.y - dy, half, H - half);
      venn.stir(6);
      stage.scrollAtEdges(drag);
      return true;
    });
    stage.loop.wake();
  }
}
