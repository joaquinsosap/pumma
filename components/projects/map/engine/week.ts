// The days along the bottom: where a card gets its day, and what each day holds.

import { make, one } from "./dom";
import { clamp, Thing } from "./spring";
import { dateOf, isAfter, isLate, isOn } from "@/lib/task-dates";
import { WEEKDAYS, write, type Stage } from "./stage";
import type { MapTask } from "./types";

/** Days shown, today first. After them comes "Pick a day", and before them "No day" while a card with one is in the hand. */
const SHOWN = 9;
const NO_DAY = -1;
const PICK = SHOWN;
const GAP = 7;
/** Height at rest, and what it gains with a card over it. */
const REST = 58;
const RISE = 78;

type Day = { n: number; el: HTMLElement; thing: Thing };

export class Week {
  private readonly strip: HTMLElement;
  private readonly days: Day[] = [];
  private readonly tall: Thing;
  private width = 0;
  /** How much the hand has raised it, 0 to 1. */
  rise = 0;
  /** The day under the hand. */
  aim: number | null = null;

  constructor(private readonly stage: Stage) {
    const { week } = stage.places;
    this.strip = make("week-in");
    week.append(this.strip);
    for (let n = NO_DAY; n <= PICK; n++) this.days.push(this.makeDay(n));
    this.tall = new Thing(
      stage.loop,
      this.strip,
      { h: REST },
      {
        k: 260,
        c: 27,
        draw: ({ el, p }) => (el.style.height = `${p.h.toFixed(1)}px`),
      },
    );
    this.strip.addEventListener("click", this.onClick);
    stage.around.push(() => this.draw());
  }

  private makeDay(n: number): Day {
    const el = make(
      "day",
      '<span class="in"><span class="l"><b></b><span></span><em></em></span><span class="pips"></span></span>',
      "button",
    );
    (el as HTMLButtonElement).type = "button";
    el.dataset.day = String(n);
    this.strip.append(el);
    const draw = ({ el: day, p }: Pick<Thing, "el" | "p">) => {
      day.style.transform = `translateX(${p.x.toFixed(1)}px)`;
      day.style.width = `${Math.max(0, p.w).toFixed(1)}px`;
      day.style.opacity = String(clamp(p.o, 0, 1));
      day.style.visibility = p.o < 0.02 ? "hidden" : "";
    };
    const pose = { w: 100, o: n === NO_DAY ? 0 : 1 };
    const spring = { k: 300, c: 28, draw };
    return { n, el, thing: new Thing(this.stage.loop, el, pose, spring) };
  }

  /** Whether a card belongs under this day. Late ones wait under today, far ones under "Pick a day". */
  private holds(n: number, task: MapTask): boolean {
    const { stage } = this;
    if (task.status === "done") return false;
    if (n === 0) return stage.isNow(task);
    return n === PICK
      ? isAfter(task, stage.dayAt(SHOWN - 1))
      : isOn(task, stage.dayAt(n));
  }

  private draw(): void {
    const { stage } = this;
    for (const { n, el } of this.days) {
      const day = stage.dayAt(n);
      const weekday = new Date(`${day}T12:00Z`).getUTCDay();
      const real = n >= 0 && n < PICK;
      const kind = n === NO_DAY ? "none" : n === PICK ? "pick" : "";
      const off = real && (weekday === 0 || weekday === 6);
      el.className = `day ${kind || (n === 0 ? "now" : off ? "off" : "")}`;
      const name =
        n === NO_DAY
          ? "No day"
          : n === PICK
            ? "Pick a day"
            : n > 6
              ? WEEKDAYS[weekday]
              : stage.dayName(day, true);
      const tasks = stage.tasks
        .filter((t) => this.holds(n, t))
        .sort((a, b) => stage.tagRank(a) - stage.tagRank(b));
      const late =
        n === 0 ? tasks.filter((t) => isLate(t, stage.data.today)).length : 0;
      const number = real ? String(Number(day.slice(8))) : "";
      write(one(el, "b"), name);
      write(one(el, "b + span"), late ? `${late} late` : number);
      write(one(el, "em"), tasks.length ? String(tasks.length) : "");
      this.drawPips(one(el, ".pips"), tasks);
      el.classList.toggle("on", stage.lens === n);
      el.classList.toggle("aim", this.aim === n);
      const holds = tasks.length === 1 ? "1 task" : `${tasks.length} tasks`;
      const said = n === PICK ? "Later days" : name;
      el.setAttribute(
        "aria-label",
        n === NO_DAY
          ? name
          : `${said}, ${holds}${late ? `, ${late} late` : ""}`,
      );
      el.setAttribute("aria-pressed", String(stage.lens === n));
      el.tabIndex = n === NO_DAY ? -1 : 0;
    }
    this.widen();
  }

  /** One dot per card. A new one drops in. */
  private drawPips(pips: HTMLElement, tasks: MapTask[]): void {
    const { stage } = this;
    const list = tasks.slice(0, 40);
    const drawn = list.map((t) => t.id + stage.colorOf(t.labels[0])).join();
    if (pips.dataset.drawn === drawn) return;
    const had = new Set(pips.dataset.ids?.split(","));
    pips.dataset.drawn = drawn;
    pips.dataset.ids = list.map((t) => t.id).join();
    pips.innerHTML = list
      .map((t) => {
        const fresh = had.has(t.id) ? "" : "new";
        const color = stage.colorOf(t.labels[0]);
        return `<i class="${fresh}" style="--tc:${color}"></i>`;
      })
      .join("");
  }

  /** The days open up around the hand, measured from where they rest, so the one under it stays under it. */
  widen(px?: number): void {
    const { stage } = this;
    const W = this.strip.clientWidth;
    if (!W) return;
    const { drag } = stage;
    const dated =
      drag?.kind === "cards" &&
      [...drag.held].some((id) => {
        const task = stage.byId.get(id);
        return task && dateOf(task);
      });
    const narrow = W < 760;
    const share = this.days.map(({ n, el }) => {
      if (n === NO_DAY) return dated ? 0.8 : 0;
      if (narrow && n > 3 && n < PICK) return 0;
      if (narrow && n < PICK) return 1;
      if (n === PICK) return 0.85;
      return el.classList.contains("off") ? 0.72 : 1;
    });
    const room = W - GAP * (share.filter(Boolean).length - 1);
    const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
    const unit = room / sum(share);
    let x = 0;
    const middles = share.map((part) => {
      const middle = x + (part * unit) / 2;
      if (part) x += part * unit + GAP;
      return middle;
    });
    const near =
      px === undefined
        ? share
        : share.map((part, i) => {
            const far = (px - middles[i]) / (unit * 1.05);
            return part * (1 + 0.95 * this.rise * Math.exp(-(far ** 2)));
          });
    const wide = room / sum(near);
    const snap = this.width !== W && !drag;
    this.width = W;
    x = 0;
    this.days.forEach(({ thing }, i) => {
      const w = near[i] * wide;
      thing.to({ x, w, o: share[i] ? 1 : 0 }, { snap });
      if (share[i]) x += w + GAP;
    });
  }

  /** Up as the hand comes down to it. */
  raise(y: number | null): void {
    const { page, week } = this.stage.places;
    const r = page.getBoundingClientRect();
    this.rise = y === null ? 0 : clamp(1 - (r.bottom - 84 - y) / 170, 0, 1);
    this.tall.to({ h: REST + RISE * this.rise });
    week.style.setProperty("--rise", Math.min(1, this.rise * 2.2).toFixed(2));
  }

  /** Follow the hand. True when another day is under it than before. */
  follow(x: number, y: number): boolean {
    const was = this.aim;
    this.raise(y);
    const r = this.strip.getBoundingClientRect();
    this.widen(x - r.left);
    this.aim = this.dayUnder(x, y, r);
    return was !== this.aim;
  }

  private dayUnder(x: number, y: number, r: DOMRect): number | null {
    if (y < r.bottom - this.tall.t.h - 2) return null;
    if (x < r.left - 6 || x > r.right + 6) return null;
    let best: number | null = null;
    let least = Infinity;
    for (const { n, thing } of this.days) {
      if (thing.t.o < 0.5) continue;
      const left = r.left + thing.p.x;
      const far = Math.max(0, left - x, x - left - thing.p.w);
      if (far < least) {
        least = far;
        best = n;
      }
    }
    return best;
  }

  /** Down again, with nothing in the hand. The day that was under it, for the drop. */
  letGo(): number | null {
    const { aim } = this;
    this.aim = null;
    this.raise(null);
    return aim;
  }

  rectOf(n: number): DOMRect {
    return this.days.find((d) => d.n === n)!.el.getBoundingClientRect();
  }

  /** Cards let go on a day, or a day clicked with some picked. */
  give(ids: string[], n: number): void {
    const { stage } = this;
    if (n === PICK) stage.host.askDay(ids, this.rectOf(n));
    else stage.setDay(ids, n === NO_DAY ? null : stage.dayAt(n));
  }

  /** Whether the answer comes later, from a month to pick from. */
  asks(n: number): boolean {
    return n === PICK;
  }

  private onClick = (e: MouseEvent) => {
    const { stage } = this;
    const el = (e.target as Element).closest<HTMLElement>(".day");
    if (!el) return;
    const n = Number(el.dataset.day);
    if (stage.picked.size) return this.give([...stage.picked], n);
    if (n === PICK && !stage.tasks.some((t) => this.holds(n, t))) {
      return stage.host.say("Drop a card here to pick its day");
    }
    stage.lens = stage.lens === n ? null : n;
    stage.relayout();
  };
}
