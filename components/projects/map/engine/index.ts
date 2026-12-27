// The engine of a project's own page, put together. React makes the places, hands it the project and does the saving.

import { DRAFT_ID, Stage, type Places } from "./stage";
import { clamp } from "./spring";
import { Hand } from "./hand";
import { Keys } from "./keys";
import { Peek } from "./peek";
import { Timeline } from "./timeline";
import type {
  Choices,
  Draft,
  Host,
  MapData,
  MapTask,
  ViewName,
} from "./types";
import { Venn } from "./venn";
import { Week } from "./week";

export type ProjectMap = ReturnType<typeof createProjectMap>;

/** A card that came from the bar flies in from where it was typed, if it shows up this soon. */
const FRESH_MS = 6000;

export function createProjectMap(
  places: Places,
  host: Host,
  data: MapData,
  choices: Choices,
  view: ViewName,
) {
  const stage = new Stage(places, host, data, choices);
  const timeline = new Timeline(stage);
  const venn = new Venn(stage);
  const views = { map: null, timeline, venn };
  const week = new Week(stage);
  const peek = new Peek(stage);
  const hand = new Hand(stage, week, peek);
  const keys = new Keys(stage, hand);
  peek.busy = () => hand.busy;

  let picked = "";
  stage.around.push(() => {
    const now = [...stage.picked].join();
    if (stage.drag || now === picked) return;
    picked = now;
    host.picked([...stage.picked]);
  });

  // Cards the bar has just made, and where it stood.
  const arrivals = new Map<string, { from: DOMRect | null; at: number }>();
  /** The ones already brought in, that the bar will still tell of. */
  const brought = new Set<string>();
  /** The bar was sent off with this draft, and the real card is on its way. */
  let sent: number | null = null;

  /** The project deals its cards out from its name. */
  const deal = () => {
    const title = places.page.querySelector("[data-map-title]");
    const r = title?.getBoundingClientRect();
    const from = r ? stage.toWorld(r.left + 20, r.top) : { x: 0, y: 0 };
    stage.relayout({
      from: () => ({ ...from, s: 0.2, o: 0 }),
      wait: (_t, at) => 60 + clamp(at.x * 0.16 + at.y * 0.4, 0, 620),
    });
  };

  const bringIn = (id: string): boolean => {
    const arrival = arrivals.get(id);
    if (!arrival) return false;
    arrivals.delete(id);
    return performance.now() - arrival.at < FRESH_MS;
  };

  const dropDraft = () => {
    if (sent !== null) clearTimeout(sent);
    sent = null;
    stage.setDraft(null);
  };

  /** The list can come in before the bar has said which card was the new one: then it is the one with the words that were sent. */
  const matchSent = (next: MapData) => {
    const { draft } = stage;
    if (sent === null || !draft) return;
    const isNew = (id: string) => !stage.byId.has(id);
    const made = next.tasks.find(
      (t) => isNew(t.id) && (arrivals.has(t.id) || t.title === draft.title),
    );
    if (!made) return;
    if (!arrivals.has(made.id)) {
      arrivals.set(made.id, { from: null, at: performance.now() });
      brought.add(made.id);
    }
    clearTimeout(sent);
    sent = null;
    stage.draft = null;
    stage.hot = null;
  };

  let resizing = 0;
  let sizeWas = "";
  const resized = new ResizeObserver(() => {
    clearTimeout(resizing);
    resizing = window.setTimeout(() => {
      const { clientWidth, clientHeight } = places.scroller;
      const size = `${clientWidth}x${clientHeight}`;
      if (size === sizeWas || stage.drag) return;
      sizeWas = size;
      stage.relayout();
    }, 40);
  });

  let wheelAt = -Infinity;
  const onWheel = (e: WheelEvent) => {
    if (stage.view) return void stage.view.wheel(e);
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const now = performance.now();
    if (now - wheelAt < 260 || Math.abs(e.deltaY) < 2) return;
    wheelAt = now;
    const size = clamp(stage.at.size + (e.deltaY < 0 ? 1 : -1), 0, 2);
    host.choose({ size: size as 0 | 1 | 2 });
  };
  places.scroller.addEventListener("wheel", onWheel, { passive: false });

  stage.view = views[view];
  stage.view?.enter();
  deal();
  const { clientWidth, clientHeight } = places.scroller;
  sizeWas = `${clientWidth}x${clientHeight}`;
  resized.observe(places.scroller);
  // Counted again when the page's own letters are in.
  void document.fonts.ready.then(() => {
    stage.letters.forget();
    if (!stage.drag) stage.relayout();
  });

  return {
    stage,

    setData(next: MapData) {
      const fresh: string[] = [];
      const typed = stage.cards.get(DRAFT_ID);
      const from = typed && { x: typed.p.x, y: typed.p.y };
      matchSent(next);
      stage.setData(next, {
        from: (task, at) => {
          const bar = arrivals.get(task.id)?.from;
          if (!bringIn(task.id)) return { y: at.y + 14, o: 0 };
          fresh.push(task.id);
          if (from) return { ...from, o: 1 };
          if (!bar) return { y: at.y - 40, o: 0 };
          return { ...stage.toWorld(bar.left, bar.top), s: 1.05, o: 1 };
        },
      });
      for (const id of fresh) {
        const card = stage.cards.get(id);
        card?.el.classList.add("up");
        stage.reveal(id);
        setTimeout(
          () => {
            card?.el.classList.remove("up");
            stage.land(id);
          },
          stage.loop.still ? 0 : 430,
        );
      }
    },

    /** The next cards are another part of the project: from the top, as on a first look. */
    startOver() {
      stage.startOver();
      timeline.startOver();
    },

    choose: (next: Choices) => stage.choose(next),

    /** Another way to look at the same cards, with only this box on the page when one is named. */
    look: (next: ViewName, only?: string) => stage.look(views[next], only),

    /** What is being typed. Once it was sent, its card waits for the real one. */
    setDraft(draft: Draft | null) {
      if (!draft && sent !== null) return;
      if (sent !== null) clearTimeout(sent);
      sent = null;
      stage.setDraft(draft);
    },

    draftSent() {
      if (!stage.draft) return;
      sent = window.setTimeout(dropDraft, FRESH_MS);
    },

    arrived(id: string, from: DOMRect | null) {
      if (brought.delete(id)) return;
      arrivals.set(id, { from, at: performance.now() });
      if (!stage.byId.has(id) || !bringIn(id)) return;
      dropDraft();
      stage.land(id);
    },

    setDay: (ids: string[], day: string | null) => stage.setDay(ids, day),
    finish: (ids: string[]) => stage.finish(ids),
    named: (name: string | null) => hand.named(name),
    unpick: () => hand.unpick(),

    setStep: (id: string, status: MapTask["status"]) =>
      stage.setStep(id, status),

    /** The second one comes after the first from now on, or does not any more, or the other way round. */
    join: (before: string, then: string) => timeline.arrows.tryJoin(before, then),
    cut: (before: string, then: string) => timeline.arrows.cut(before, then),
    flip: (before: string, then: string) => timeline.arrows.flip(before, then),
    /** Several, one after the other, linked. */
    inARow: (ids: string[]) => timeline.arrows.inARow(ids),

    destroy() {
      stage.view?.leave();
      clearTimeout(resizing);
      if (sent !== null) clearTimeout(sent);
      resized.disconnect();
      places.scroller.removeEventListener("wheel", onWheel);
      keys.destroy();
      hand.destroy();
      peek.destroy();
      places.week.replaceChildren();
      stage.destroy();
    },
  };
}
