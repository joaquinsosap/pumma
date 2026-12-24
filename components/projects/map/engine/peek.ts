// Reading a card without opening it: the mouse rests on a cut title and the card shows all of it.

import type { Stage } from "./stage";

export class Peek {
  private card: HTMLElement | null = null;
  private timer = 0;
  private closedAt = -Infinity;
  private readonly off = new AbortController();
  /** Nothing opens while something is pressed or carried. */
  busy: () => boolean = () => false;

  constructor(private readonly stage: Stage) {
    const { signal } = this.off;
    const { scroller } = stage.places;
    scroller.addEventListener("pointerover", this.onOver, { signal });
    scroller.addEventListener("pointerleave", () => this.close(), { signal });
    scroller.addEventListener("scroll", () => this.close(), {
      signal,
      passive: true,
    });
  }

  destroy(): void {
    clearTimeout(this.timer);
    this.off.abort();
  }

  private onOver = (e: PointerEvent) => {
    if (e.pointerType === "touch" || this.busy()) return;
    const card = (e.target as Element).closest<HTMLElement>(".mc");
    if (card === this.card) return;
    this.close();
    // A large card hides nothing.
    if (!card || this.stage.at.size === 2 || this.stage.view) return;
    // From one to the next it opens at once.
    const soon = performance.now() - this.closedAt < 260;
    this.timer = window.setTimeout(() => this.open(card), soon ? 70 : 380);
  };

  private open(card: HTMLElement): void {
    const { stage } = this;
    const { classList: cl } = card;
    const r = stage.at.cards[card.dataset.id!];
    if (this.busy() || !card.isConnected || !r) return;
    if (cl.contains("slot") || cl.contains("dim")) return;
    const title = card.querySelector<HTMLElement>(".t")!;
    const whole =
      title.scrollWidth <= title.clientWidth + 1 &&
      title.scrollHeight <= title.clientHeight + 2;
    if (whole) return;
    const width = Math.min(Math.max(r.w, 316), stage.at.width);
    const left = r.x + width > stage.at.width;
    cl.add("peek");
    cl.toggle("left", left);
    card.style.setProperty("--ar", left ? "3px" : `${r.w - width + 3}px`);
    const inner = card.querySelector<HTMLElement>(".mc-in")!;
    inner.style.width = `${width}px`;
    const height = Math.max(inner.offsetHeight, r.h);
    if (!stage.loop.still) {
      inner.animate(
        [
          { height: `${r.h}px`, width: `${r.w}px` },
          { height: `${height}px`, width: `${width}px` },
        ],
        { duration: 230, easing: "cubic-bezier(.22,1,.36,1)" },
      );
    }
    this.card = card;
  }

  close(): void {
    clearTimeout(this.timer);
    const { card } = this;
    if (!card) return;
    this.card = null;
    this.closedAt = performance.now();
    card.classList.remove("peek", "left");
    const inner = card.querySelector<HTMLElement>(".mc-in");
    if (!inner) return;
    inner.style.width = "";
    inner.getAnimations().forEach((a) => a.cancel());
  }
}
