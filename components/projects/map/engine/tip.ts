// The small window that says what is under the mouse. It never takes the mouse itself.

import { keepInside, make } from "./dom";

type Beside = { left: number; right: number; top: number; bottom: number };

export class Tip {
  private readonly el = make("tip");
  private timer = 0;
  private said = "";
  private w = 0;
  private h = 0;

  constructor(air: HTMLElement) {
    this.el.setAttribute("aria-hidden", "true");
    air.append(this.el);
  }

  /** Beside this place, over it when there is room. `now`: without the short wait of a first look. */
  show(html: string, at: Beside, color = "var(--ink)", now = false): void {
    clearTimeout(this.timer);
    if (now || this.el.classList.contains("show")) {
      return this.draw(html, at, color);
    }
    this.timer = window.setTimeout(() => this.draw(html, at, color), 160);
  }

  private draw(html: string, at: Beside, color: string): void {
    const { el } = this;
    if (this.said !== html) {
      this.said = html;
      el.innerHTML = html;
      this.w = el.offsetWidth;
      this.h = el.offsetHeight;
    }
    el.style.setProperty("--tc", color);
    const above = at.top - this.h - 10;
    const y =
      above > 8 ? above : Math.min(innerHeight - this.h - 8, at.bottom + 10);
    const x = keepInside((at.left + at.right - this.w) / 2, this.w);
    el.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px)`;
    el.classList.add("show");
  }

  hide(): void {
    clearTimeout(this.timer);
    this.el.classList.remove("show");
  }
}

/** A point, for what is said beside the mouse itself. */
export const around = (x: number, y: number, far = 4): Beside => ({
  left: x,
  right: x,
  top: y - far,
  bottom: y + far,
});
