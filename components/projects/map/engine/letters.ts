// How tall a card is, counted from its words instead of measured on the page.
//
// A plan tries hundreds of widths, and asking the browser for each would stop
// the page. The widths of the words come from a canvas with the page's fonts.

import type { CardSize } from "@/lib/project-map-layout";
import type { MapTask } from "./types";

/** One letter of the small mono text, at 10.5px. */
const MONO = 6.32;

export class Letters {
  private readonly pen = document.createElement("canvas").getContext("2d")!;
  private readonly wide = new Map<string, number>();
  private readonly tall = new Map<string, number>();
  private readonly family =
    getComputedStyle(document.documentElement)
      .getPropertyValue("--font-plex")
      .trim() || "sans-serif";

  /** Again from nothing, once the fonts are really there. */
  forget(): void {
    this.wide.clear();
    this.tall.clear();
  }

  font(weight: number, px: number): string {
    return `${weight} ${px}px ${this.family}`;
  }

  width(word: string, font: string): number {
    const key = font + word;
    let w = this.wide.get(key);
    if (w === undefined) {
      this.pen.font = font;
      w = this.pen.measureText(word).width;
      this.wide.set(key, w);
    }
    return w;
  }

  /** How many lines these words take at this width. */
  lines(text: string, width: number, font: string): number {
    const space = this.width(" ", font);
    let n = 1;
    let x = 0;
    for (const word of text.split(/\s+/)) {
      let w = this.width(word, font);
      if (x && x + space + w > width) {
        n++;
        x = 0;
      }
      while (w > width && width > 0) {
        n++;
        w -= width;
      }
      x += (x ? space : 0) + w;
    }
    return n;
  }

  /** The height of a card this wide. `due` is its day as the card writes it. */
  card(task: MapTask, due: string, width: number, size: CardSize): number {
    if (size === 0) return 28;
    const w = Math.round(width);
    const meta = metaWidth(task, due);
    const doing = task.status === "doing";
    const key = `${size}|${w}|${Math.round(meta)}|${doing}|${task.title}`;
    let h = this.tall.get(key);
    if (h === undefined) {
      const weight = doing ? 600 : 500;
      const { title } = task;
      if (size === 1) {
        const n = this.lines(title, w - 39 - meta, this.font(weight, 13));
        h = 14 + 17 * Math.min(2, n);
      } else {
        const n = this.lines(title, w - 48, this.font(weight, 14));
        h = 20 + 19 * Math.min(6, n) + (meta ? 25 : 0);
      }
      this.tall.set(key, h);
    }
    return h;
  }
}

/** What stands to the right of the title: its day, its other tags as dots, its checklist. */
function metaWidth(task: MapTask, due: string): number {
  const parts = task.labels.slice(1, 4).map(() => 7);
  if (due) parts.push(due.length * MONO + 10);
  if (task.subs) parts.push(`${task.subsDone}/${task.subs}`.length * MONO);
  if (!parts.length) return 0;
  return 7 + parts.reduce((a, b) => a + b, 0) + 5 * (parts.length - 1);
}
