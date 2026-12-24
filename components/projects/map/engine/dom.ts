// The few pieces of page the engine builds by hand.

import { clamp, type Loop } from "./spring";

export function make(cls: string, html = "", tag = "div"): HTMLElement {
  const el = document.createElement(tag);
  el.className = cls;
  el.innerHTML = html;
  return el;
}

const SVG = "http://www.w3.org/2000/svg";
export function svg<T extends SVGElement = SVGElement>(
  name: string,
  className = "",
): T {
  const el = document.createElementNS(SVG, name) as T;
  if (className) el.setAttribute("class", className);
  return el;
}

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};
/** Words somebody typed, before they go in as HTML. */
export const esc = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ENTITIES[c]);

export const one = <T extends Element = HTMLElement>(
  root: ParentNode,
  selector: string,
) => root.querySelector<T>(selector)!;

const line = (d: string, width: number) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

export const ICON = {
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12-7.5z"/></svg>',
  pause:
    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  day: line(
    '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M8 3v4M16 3v4M3.5 10.5h17"/>',
    2.2,
  ),
  fold: line('<path d="m6 9 6 6 6-6"/>', 2.6),
  wide: line('<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>', 2.4),
  back: line('<path d="M20 10h-6V4M4 14h6v6M14 10l7-7M10 14l-7 7"/>', 2.4),
};

/** Sparks where something was finished. */
export function burst(
  loop: Loop,
  air: HTMLElement,
  x: number,
  y: number,
  color: string,
): void {
  if (loop.still) return;
  for (let i = 0; i < 12; i++) {
    const spark = make("spark");
    spark.style.cssText = `left:${x - 3}px;top:${y - 3}px;background:${i % 4 ? color : "var(--life-now)"}`;
    air.append(spark);
    const turn = (i / 12) * 6.283 + Math.random() * 0.5;
    const far = 24 + Math.random() * 40;
    const to = `translate(${Math.cos(turn) * far}px,${Math.sin(turn) * far * 0.8 + 14}px)`;
    const { finished } = spark.animate(
      [
        { transform: "scale(1)" },
        { transform: `${to} rotate(${turn * 90}deg) scale(0)` },
      ],
      {
        duration: 560 + Math.random() * 240,
        easing: "cubic-bezier(.12,.8,.3,1)",
      },
    );
    void finished.finally(() => spark.remove()).catch(() => {});
  }
}

/** Inside the window, with a margin. */
export const keepInside = (x: number, width: number) =>
  clamp(x, 8, innerWidth - width - 8);
