// The keyboard: arrows walk from card to card, and on one of them a few letters act.
//
// Typing anywhere on a page goes to the bar at the top, and here too. So the
// letters mean something only once an arrow has put the focus on a card.

import { isEditableTarget } from "@/lib/is-editable-target";
import { isTutorialActive } from "@/lib/tutorial-lock";
import type { Hand } from "./hand";
import { DRAFT_ID, type Stage } from "./stage";

const STEPS: Record<string, [number, number]> = {
  ArrowDown: [0, 1],
  ArrowUp: [0, -1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

export class Keys {
  /** The card Tab would reach, and where the arrows go on from. */
  private at: string | null = null;
  private walking = false;
  private readonly off = new AbortController();

  constructor(
    private readonly stage: Stage,
    private readonly hand: Hand,
  ) {
    const { signal } = this.off;
    // Ahead of the bar, which takes any letter it is left.
    window.addEventListener("keydown", this.onKey, { signal, capture: true });
    window.addEventListener("pointerdown", () => (this.walking = false), {
      signal,
      capture: true,
    });
    stage.around.push(() => this.keepOne());
  }

  destroy(): void {
    this.off.abort();
  }

  /** One card can always be reached with Tab. */
  private keepOne(): void {
    if (this.at && this.stage.cards.has(this.at)) return;
    const first = this.stage.cards.keys().next().value;
    this.at = null;
    if (first) this.stand(first, false);
  }

  private stand(id: string, focus = true): void {
    const { cards } = this.stage;
    const was = this.at && cards.get(this.at)?.el;
    if (was) was.tabIndex = -1;
    this.at = id;
    const el = cards.get(id)?.el;
    if (!el) return;
    el.tabIndex = 0;
    if (focus) el.focus({ preventScroll: true });
  }

  private onKey = (e: KeyboardEvent) => {
    const { stage } = this;
    if (e.defaultPrevented || e.isComposing || isTutorialActive()) return;
    if (e.key === "Escape" && stage.drag) {
      e.preventDefault();
      e.stopPropagation();
      stage.drag.cancel();
      return;
    }
    if (isEditableTarget(document.activeElement)) return;
    const open = '[role="dialog"], [data-radix-popper-content-wrapper]';
    if (document.querySelector(open) || stage.drag) return;
    if (this.act(e)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  /** True when the key was for the page. */
  private act(e: KeyboardEvent): boolean {
    const { stage } = this;
    const key = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && key === "z" && !e.shiftKey) {
      stage.host.undo();
      return true;
    }
    if (e.metaKey || e.ctrlKey) return false;
    if (e.key === "Escape") {
      if (stage.picked.size || stage.lens !== null) this.hand.unpick();
      else if (stage.focus !== null) stage.focusOn(stage.focus);
      else return false;
      return true;
    }
    const step = STEPS[e.key];
    const card = document.activeElement?.closest<HTMLElement>(".mc");
    const onPage = !document.activeElement?.closest("button, a, [tabindex]");
    if (step && (card || onPage)) {
      if (!this.walking || !card) {
        this.walking = true;
        if (this.at) this.stand(this.at);
        if (this.at) stage.reveal(this.at);
        if (!card) return true;
      }
      if (!e.altKey) this.walk(step);
      else if (stage.view) stage.view.nudge(this.at!, step, e.shiftKey);
      else this.nudge(step);
      return true;
    }
    if (!card || !this.walking || e.altKey || !this.at) return false;
    return this.letter(key, this.at);
  }

  private letter(key: string, id: string): boolean {
    const { stage } = this;
    const task = stage.byId.get(id);
    if (!task || id === DRAFT_ID) return false;
    const ids = stage.picked.size ? [...stage.picked] : [id];
    if (key === "enter") stage.host.open(id);
    else if (key === "t") stage.setDay(ids, stage.dayAt(0));
    else if (key === "m") stage.setDay(ids, stage.dayAt(1));
    else if (key === "d") this.hand.toggleStep(task);
    else if (key === " ") stage.finish(ids);
    else return false;
    return true;
  }

  /** To the nearest card that way. */
  private walk([dx, dy]: [number, number]): void {
    const { view, at } = this.stage;
    const { cards } = at;
    const place = (id: string) =>
      view ? view.rectOf(id) : cards[id].hidden ? null : cards[id];
    const from = this.at && cards[this.at] && place(this.at);
    if (!from) return;
    let best: string | null = null;
    let least = Infinity;
    for (const id of Object.keys(cards)) {
      const r = id === this.at ? null : place(id);
      if (!r) continue;
      const x = r.x + r.w / 2 - from.x - from.w / 2;
      const y = r.y + r.h / 2 - from.y - from.h / 2;
      const along = x * dx + y * dy;
      if (along < 4) continue;
      const far = along + 2.4 * (Math.abs(x * dy) + Math.abs(y * dx));
      if (far < least) {
        least = far;
        best = id;
      }
    }
    if (!best) return;
    this.stand(best);
    this.stage.reveal(best);
    view?.stood(best);
  }

  /** Option and an arrow move the card itself: up or down in its box, or into the next one. */
  private nudge([dx, dy]: [number, number]): void {
    const { stage } = this;
    const id = this.at!;
    const task = stage.byId.get(id);
    if (!task || !stage.allowed([id], false).length) return;
    const key = stage.keyOf(task);
    if (dy) {
      const list = stage.idsIn(key).filter((o) => o !== DRAFT_ID);
      const i = list.indexOf(id);
      const other = stage.byId.get(list[i + dy]);
      if (!other || (other.status === "done") !== (task.status === "done")) {
        return;
      }
      this.hand.putInBox([id], key, i + dy);
    } else {
      const here = stage.at.boxes[key];
      const y = stage.at.cards[id].y;
      const [next] = Object.entries(stage.at.boxes)
        .filter(([k, r]) => k !== key && (r.x - here.x) * dx > 5)
        .sort(
          ([, a], [, b]) =>
            Math.abs(a.x - here.x) - Math.abs(b.x - here.x) ||
            Math.abs(a.y - y) - Math.abs(b.y - y),
        );
      if (!next) return;
      this.hand.putInBox([id], next[0], 0);
    }
    stage.relayout();
    stage.land(id);
    this.stand(id);
  }
}
