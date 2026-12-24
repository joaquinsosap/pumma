// Springs: every card and box on a project's page is a thing with weight.
//
// They write to the element's style and never to React. A card keeps one
// element for its whole life, so it can travel from any place to any other.

const CHANNELS = ["x", "y", "w", "h", "s", "o"] as const;
/** Place, size, scale and how much of it shows. */
export type Pose = Record<(typeof CHANNELS)[number], number>;

/** Runs on every frame until it answers false. */
type Job = (now: number, dt: number) => boolean;

export const clamp = (v: number, low: number, high: number) =>
  Math.min(high, Math.max(low, v));

/** The one clock of a page. It stops by itself when nothing moves. */
export class Loop {
  readonly live = new Set<Thing<HTMLElement | SVGElement>>();
  readonly jobs = new Set<Job>();
  /** After everything has moved, on each frame. */
  after: (() => void) | null = null;
  private raf = 0;
  private last = 0;
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)");

  constructor() {
    document.addEventListener("visibilitychange", this.onHidden);
  }

  /** Nothing should travel: motion is turned off, or nobody is looking. */
  get still(): boolean {
    return this.calm.matches || document.hidden;
  }

  wake(): void {
    if (this.raf || (!this.live.size && !this.jobs.size)) return;
    if (performance.now() - this.last > 60) this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.live.clear();
    this.jobs.clear();
    document.removeEventListener("visibilitychange", this.onHidden);
  }

  private onHidden = () => {
    if (!document.hidden) return;
    for (const thing of this.live) thing.to(thing.wait?.pose ?? thing.t);
  };

  private frame = (now: number) => {
    this.raf = 0;
    // A frame can carry a time from before the thing was set moving: no time passed is still a frame, never the end.
    const dt = clamp((now - this.last) / 1000, 0.001, 0.034);
    this.last = Math.max(this.last, now);
    for (const job of [...this.jobs]) {
      if (!job(now, dt)) this.jobs.delete(job);
    }
    for (const thing of this.live) {
      if (thing.advance(now, dt)) continue;
      this.live.delete(thing);
      thing.rest?.();
    }
    this.after?.();
    this.wake();
  };
}

type Springy<E> = {
  /** Stiffness and damping. */
  k?: number;
  c?: number;
  /** Instead of writing place, size and opacity. */
  draw?: (thing: { el: E; p: Pose }) => void;
};

export class Thing<E extends HTMLElement | SVGElement = HTMLElement> {
  /** Where it is, how fast it goes, where it is going. */
  readonly p: Pose;
  readonly v: Pose = { x: 0, y: 0, w: 0, h: 0, s: 0, o: 0 };
  readonly t: Pose;
  /** Tilt, in degrees. */
  r = 0;
  k: number;
  c: number;
  wait: { at: number; pose: Partial<Pose> } | null = null;
  /** Once, when it gets there. */
  rest: (() => void) | null = null;
  private readonly custom?: () => void;
  private was = { w: NaN, h: NaN, o: NaN };

  constructor(
    readonly loop: Loop,
    readonly el: E,
    at: Partial<Pose>,
    { k = 230, c = 25, draw }: Springy<E> = {},
  ) {
    this.p = { x: 0, y: 0, w: 0, h: 0, s: 1, o: 1, ...at };
    this.t = { ...this.p };
    this.k = k;
    this.c = c;
    this.custom = draw && (() => draw(this));
    this.draw();
  }

  to(
    pose: Partial<Pose>,
    { snap, wait }: { snap?: boolean; wait?: number } = {},
  ): void {
    if (snap || this.loop.still) {
      Object.assign(this.t, pose);
      Object.assign(this.p, pose);
      for (const k in pose) this.v[k as keyof Pose] = 0;
      this.wait = null;
      this.draw();
      // Still on the clock, so what waits for it to arrive hears of it.
      if (this.rest) this.loop.live.add(this);
      this.loop.wake();
      return;
    }
    if (wait) {
      const at = performance.now() + wait;
      this.wait = { at, pose: { ...this.wait?.pose, ...pose } };
    } else {
      Object.assign(this.t, this.wait?.pose, pose);
      this.wait = null;
    }
    this.loop.live.add(this);
    this.loop.wake();
  }

  /** One frame. False once it stands still. */
  advance(now: number, dt: number): boolean {
    if (this.wait && now >= this.wait.at) {
      Object.assign(this.t, this.wait.pose);
      this.wait = null;
    }
    const steps = Math.ceil(dt / 0.0085);
    let busy = false;
    for (let i = 0; i < steps; i++) busy = this.step(dt / steps) || busy;
    this.draw();
    return busy || this.wait !== null;
  }

  private step(dt: number): boolean {
    let busy = false;
    for (const k of CHANNELS) {
      const far = this.t[k] - this.p[k];
      const near = k === "s" || k === "o" ? 0.002 : 0.06;
      if (Math.abs(far) < near && Math.abs(this.v[k]) < near * 12) {
        this.p[k] = this.t[k];
        this.v[k] = 0;
        continue;
      }
      busy = true;
      this.v[k] += (this.k * far - this.c * this.v[k]) * dt;
      this.p[k] += this.v[k] * dt;
    }
    return busy;
  }

  draw(): void {
    if (this.custom) return this.custom();
    const { x, y, w, h, s, o } = this.p;
    const { style } = this.el;
    style.transform =
      `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)` +
      (this.r ? ` rotate(${this.r.toFixed(2)}deg)` : "") +
      (s !== 1 ? ` scale(${Math.max(0, s).toFixed(3)})` : "");
    if (w !== this.was.w) style.width = `${w.toFixed(1)}px`;
    if (h !== this.was.h) style.height = `${h.toFixed(1)}px`;
    if (o !== this.was.o) {
      style.opacity = String(clamp(o, 0, 1));
      style.visibility = o < 0.02 ? "hidden" : "";
    }
    this.was = { w, h, o };
  }
}
