"use client";

import { Component, useLayoutEffect, useRef, type ReactNode } from "react";
import { inPlace, planMoves, type Row } from "@/lib/calm-moves";
import { useTagMenu } from "@/components/tags/TagMenuProvider";

/** Holds a list as it stood while the right-click menu is open, so nothing moves under it. */
export function useStillUnderMenu<T extends { id: string }>(list: T[]): T[] {
  const held = useTagMenu().activeId !== null;
  const stood = useRef(list);
  const shown = held ? inPlace(stood.current, list) : list;
  useLayoutEffect(() => {
    if (!held) stood.current = list;
  });
  return shown;
}

type Seen = { rows: Row<HTMLElement>[]; boxes: Map<HTMLElement, DOMRect> };

/** Every task row on the page, and the cards that hold them (`data-calm`), which slide as one. */
function look(leaving: ReadonlySet<string>): Seen {
  const rows: Row<HTMLElement>[] = [];
  const boxes: Seen["boxes"] = new Map();
  for (const el of document.querySelectorAll<HTMLElement>(
    "[data-task-id], [data-calm]",
  )) {
    const box = el.getBoundingClientRect();
    if (!box.height) continue;
    const task = el.dataset.taskId ?? null;
    rows.push({
      key: el,
      task,
      place: { left: box.left, top: box.top },
      inside: el.parentElement?.closest<HTMLElement>("[data-calm]") ?? null,
    });
    if (task && leaving.has(task) && inFullView(el, box)) boxes.set(el, box);
  }
  return { rows, boxes };
}

/** A row half scrolled away would fade on top of what hides it. */
function inFullView(el: HTMLElement, box: DOMRect): boolean {
  for (let up = el.parentElement; up; up = up.parentElement) {
    if (!/auto|scroll/.test(getComputedStyle(up).overflowY)) continue;
    const view = up.getBoundingClientRect();
    if (box.top < view.top || box.bottom > view.bottom) return false;
  }
  return box.top >= 0 && box.bottom <= window.innerHeight;
}

const WASH = "color-mix(in oklab, var(--primary) 14%, transparent)";

function play(before: Seen, changed: ReadonlySet<string>) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const { key: el, how, from } of planMoves(
    before.rows,
    look(changed).rows,
    changed,
  )) {
    if (how === "glide") {
      el.animate(
        [
          { transform: `translate(${from.left}px, ${from.top}px)` },
          { transform: "none" },
        ],
        { duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      );
      continue;
    }
    if (how === "leave") {
      const box = before.boxes.get(el);
      if (box) fadeCopy(el, box);
      continue;
    }
    el.animate(
      [
        { opacity: 0, transform: "scale(0.985)" },
        { opacity: 0, transform: "scale(0.985)", offset: 0.25 },
        { opacity: 1, transform: "none" },
      ],
      { duration: 420, easing: "ease-out" },
    );
    el.animate(
      [
        { boxShadow: `inset 0 0 0 100vmax ${WASH}` },
        { boxShadow: `inset 0 0 0 100vmax ${WASH}`, offset: 0.5 },
        { boxShadow: "inset 0 0 0 100vmax transparent" },
      ],
      { duration: 1800, easing: "ease-out" },
    );
  }
}

/** React has taken the row off the page already, so a copy of it fades where it stood. */
function fadeCopy(el: HTMLElement, box: DOMRect) {
  const copy = el.cloneNode(true) as HTMLElement;
  copy.removeAttribute("data-task-id");
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  Object.assign(copy.style, {
    position: "fixed",
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    margin: "0",
    pointerEvents: "none",
    zIndex: "40",
  });
  document.body.append(copy);
  const fade = copy.animate([{ opacity: 0.4 }, { opacity: 0 }], {
    duration: 200,
    easing: "ease-out",
    fill: "forwards",
  });
  void fade.finished.catch(() => {}).then(() => copy.remove());
}

type Props = {
  /** The tasks whose change is in what is about to be drawn, empty at any other time. */
  landed: ReadonlySet<string>;
  onLanded: () => void;
  children: ReactNode;
};

/** A class, because only `getSnapshotBeforeUpdate` sees the page right before React changes it. */
export class CalmRows extends Component<Props> {
  getSnapshotBeforeUpdate(was: Props): Seen | null {
    const { landed } = this.props;
    return landed.size && landed !== was.landed ? look(landed) : null;
  }

  componentDidUpdate(_was: Props, _state: unknown, before: Seen | null) {
    if (!before) return;
    const { landed, onLanded } = this.props;
    // The project board takes the new tasks in a layout effect: one microtask later it is drawn too, still before the paint.
    queueMicrotask(() => play(before, landed));
    onLanded();
  }

  render() {
    return this.props.children;
  }
}
