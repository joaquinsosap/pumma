// The circles of the Venn, the names along their edges, and the piece where some of them cross.

import type { Circle, Picture } from "@/lib/project-venn";
import { one, svg } from "./dom";
import { clamp, Thing, type Pose } from "./spring";
import type { Venn } from "./venn";

type Drawn = {
  thing: Thing<SVGElement>;
  body: SVGGElement;
  name: SVGGElement;
  /** Its edge, what it cuts out, and the hole it leaves in what is not in it. */
  rounds: { circle: SVGElement; clip: SVGElement; hole: SVGElement };
  clipPath: SVGElement;
  /** The line its name stands on. */
  path: SVGElement;
  /** Where on the edge the name is, and how long it is. */
  angle: number;
  length: number;
  said: string;
};

const TOP = -Math.PI / 2;
const MASK = "map-venn-mask";
const clipId = (key: string) => `map-venn-${key}`;

export class Circles {
  readonly el = svg("svg", "venn-lines");
  private readonly defs = svg("defs");
  private readonly bodies = svg("g");
  private readonly region = svg("g", "region");
  private readonly names = svg("g");
  private readonly drawn = new Map<string, Drawn>();
  private lit = "";

  /** `threads` go over the circles and under the names. */
  constructor(
    private readonly venn: Venn,
    threads: SVGElement,
  ) {
    this.el.append(this.defs, this.bodies, this.region, threads, this.names);
  }

  /** Every circle to where the picture has it. */
  draw(snap?: boolean): void {
    const { picture } = this.venn;
    const { style } = this.el;
    style.width = `${picture.W}px`;
    style.height = `${picture.H}px`;
    let i = 0;
    for (const circle of picture.circles.values()) {
      let drawn = this.drawn.get(circle.key);
      const isNew = !drawn;
      if (!drawn) {
        drawn = this.make(circle);
        this.drawn.set(circle.key, drawn);
      }
      this.dress(circle.key, drawn);
      const angle = nameAngle(circle, picture);
      // While things move under the hand it walks along the edge instead of jumping.
      drawn.angle =
        isNew || !this.venn.stage.drag
          ? angle
          : drawn.angle + clamp(angle - drawn.angle, -0.05, 0.05);
      const { x, y, r: w } = circle;
      const wait = isNew && !snap ? i * 60 : 0;
      drawn.thing.to({ x, y, w, o: 1 }, { snap, wait });
      i++;
    }
    for (const [key, drawn] of this.drawn) {
      if (picture.circles.has(key)) continue;
      this.venn.stage.drop(drawn.thing);
      for (const el of [drawn.body, drawn.name, drawn.clipPath, drawn.path])
        el.remove();
      drawn.rounds.hole.remove();
      this.drawn.delete(key);
    }
  }

  clear(): void {
    this.light([]);
    for (const { thing } of this.drawn.values()) {
      this.venn.stage.loop.live.delete(thing);
    }
    this.drawn.clear();
    for (const el of [this.defs, this.bodies, this.names]) el.replaceChildren();
    this.el.remove();
  }

  private make({ key, x, y, r }: Circle): Drawn {
    const { stage } = this.venn;
    const rounds = {
      circle: svg("circle"),
      clip: svg("circle"),
      hole: svg("circle"),
    };
    const body = svg<SVGGElement>("g", "cat");
    body.append(rounds.circle);
    const clipPath = svg("clipPath");
    clipPath.id = clipId(key);
    clipPath.append(rounds.clip);
    const path = svg("path");
    path.id = `${clipId(key)}-edge`;
    const name = svg<SVGGElement>("g", "catname");
    name.dataset.key = key;
    if (stage.data.canTag) {
      name.setAttribute("role", "button");
      name.tabIndex = 0;
    }
    name.innerHTML = `<text><textPath href="#${path.id}" startOffset="50%" text-anchor="middle"><tspan class="nm"></tspan><tspan class="n" dx="8"></tspan></textPath></text>`;
    this.defs.append(clipPath, path);
    this.bodies.append(body);
    this.names.append(name);
    const parts = {
      ...{ body, name, rounds, clipPath, path },
      ...{ angle: TOP, length: 100, said: "" },
    };
    const at = { x, y, w: r * 0.6, o: 0 };
    const draw = ({ p }: { p: Pose }) => place(parts, p);
    const springy = { k: 170, c: 21, draw };
    const thing = new Thing<SVGElement>(stage.loop, rounds.circle, at, springy);
    return Object.assign(parts, { thing });
  }

  /** Its colour, its name and how many tags it holds. Only when that changed: new words make the browser look at every style again. */
  private dress(key: string, drawn: Drawn): void {
    const { stage, picture } = this.venn;
    const color = this.venn.categoryColor(key);
    const name = this.venn.categoryName(key);
    const n = [...picture.cells.values()].filter((cell) =>
      cell.keys.includes(key),
    ).length;
    const said = [color, name, n].join("|");
    if (drawn.said === said) return;
    drawn.said = said;
    for (const el of [drawn.body, drawn.name]) {
      el.style.setProperty("--cc", color);
    }
    one(drawn.name, ".nm").textContent = name;
    one(drawn.name, ".n").textContent = String(n);
    const holds = n === 1 ? "1 tag" : `${n} tags`;
    const can = stage.data.canTag ? ". Its name, its color" : "";
    drawn.name.setAttribute("aria-label", `${name}, ${holds}${can}`);
    const { letters } = stage;
    drawn.length = letters.width(name, letters.font(700, 17)) + 30;
  }

  /** These with a thick edge. */
  mark(keys: readonly string[], how: "in" | "mine" | "held"): void {
    for (const [key, { body }] of this.drawn) {
      body.classList.toggle(how, keys.includes(key));
    }
  }

  thing(key: string): Thing<SVGElement> {
    return this.drawn.get(key)!.thing;
  }

  nameRect(key: string): DOMRect {
    return one(this.drawn.get(key)!.name, "text").getBoundingClientRect();
  }

  /** Exactly the piece where these cross and no other one does. */
  light(keys: readonly string[]): void {
    const said = keys.join();
    if (this.lit === said) return;
    this.lit = said;
    this.region.replaceChildren();
    this.mark(keys, "in");
    if (!keys.length) return;
    const { W, H } = this.venn.picture;
    const whole = () => {
      const rect = svg("rect");
      rect.setAttribute("width", String(W));
      rect.setAttribute("height", String(H));
      return rect;
    };
    const mask = svg("mask");
    mask.id = MASK;
    mask.setAttribute("maskUnits", "userSpaceOnUse");
    for (const [name, v] of Object.entries({ x: 0, y: 0, width: W, height: H }))
      mask.setAttribute(name, String(v));
    const all = whole();
    all.style.fill = "#fff";
    mask.append(all);
    for (const [key, { rounds }] of this.drawn) {
      if (!keys.includes(key)) mask.append(rounds.hole);
    }
    this.region.append(mask);
    let into: SVGElement = this.region;
    for (const key of keys) {
      const cut = svg("g");
      cut.setAttribute("clip-path", `url(#${clipId(key)})`);
      into.append(cut);
      into = cut;
    }
    const fill = whole();
    fill.setAttribute("mask", `url(#${MASK})`);
    fill.style.fill =
      keys.length > 1 ? "var(--ink)" : this.venn.categoryColor(keys[0]);
    into.append(fill);
  }
}

type Parts = Omit<Drawn, "thing">;

function place(parts: Parts, { x, y, w: r, o }: Pose): void {
  const { rounds, body, name, path, angle, length } = parts;
  for (const el of Object.values(rounds)) {
    el.setAttribute("cx", x.toFixed(1));
    el.setAttribute("cy", y.toFixed(1));
    el.setAttribute("r", Math.max(0, r).toFixed(1));
  }
  body.style.opacity = name.style.opacity = String(clamp(o, 0, 1));
  // Along the bottom it runs the other way, so it never stands on its head.
  const low = Math.sin(angle) > 0.25;
  const R = r + (low ? 19 : 7);
  const half = Math.min(2.8, (length + 60) / Math.max(40, R)) / 2;
  const point = (a: number) =>
    `${(x + Math.cos(a) * R).toFixed(1)} ${(y + Math.sin(a) * R).toFixed(1)}`;
  const from = point(low ? angle + half : angle - half);
  const to = point(low ? angle - half : angle + half);
  const size = R.toFixed(1);
  path.setAttribute("d", `M${from}A${size} ${size} 0 0 ${low ? 0 : 1} ${to}`);
}

/** Where along its edge a circle's name is not over another circle, over a tag or off the page. */
function nameAngle(circle: Circle, { W, H, circles, cells }: Picture): number {
  let best = TOP;
  let least = Infinity;
  for (let i = -8; i <= 8; i++) {
    const angle = TOP + (i * Math.PI) / 8.5;
    let cost = Math.abs(i) * 7;
    for (const aside of [-0.45, 0, 0.45]) {
      const x = circle.x + Math.cos(angle + aside) * (circle.r + 15);
      const y = circle.y + Math.sin(angle + aside) * (circle.r + 15);
      if (y < 4 || y > H - 4 || x < 24 || x > W - 24) cost += 160;
      for (const o of circles.values()) {
        if (o === circle) continue;
        cost += Math.max(0, o.r + 18 - Math.hypot(x - o.x, y - o.y));
      }
      for (const cell of cells.values()) {
        const near =
          Math.abs(x - cell.x) < cell.hw + 14 &&
          Math.abs(y - cell.y) < cell.hh + 12;
        if (near) cost += 70;
      }
    }
    if (cost < least) {
      least = cost;
      best = angle;
    }
  }
  return best;
}
