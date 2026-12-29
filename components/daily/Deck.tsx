"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { LETTERS } from "@/lib/improvements/rules";
import { isEditableTarget } from "@/lib/is-editable-target";
import { Unfold } from "./More";

/** Another press this soon is the second half of a double click, not an answer to the question that just opened. */
const ECHO_MS = 300;
/** By then a card has folded and the next one stands still. */
const FOLDED_MS = 380;

/** A list of questions with one of them open. An answer closes it and opens the next one that waits. */
export function useDeck(
  ids: string[],
  waits: (id: string) => boolean,
  /** Where the keyboard goes on once nothing is left to open. */
  end: RefObject<HTMLElement | null>,
  /** None opens before somebody opens one. */
  isShut = false,
) {
  const root = useRef<HTMLDivElement>(null);
  // Undefined until something is pressed: then it is whichever waits first.
  const [asked, ask] = useState<string | null>();
  const first = isShut ? null : (ids.find(waits) ?? null);
  const open =
    asked === undefined || (asked !== null && !ids.includes(asked))
      ? first
      : asked;
  // Letters answer only for somebody moving with the keyboard. After a click they start a capture, as anywhere else.
  const [byKeys, setByKeys] = useState(false);
  const answeredAt = useRef(-ECHO_MS);
  const moved = useRef<"keys" | "pointer" | null>(null);

  useEffect(() => {
    const how = moved.current;
    moved.current = null;
    if (!how) return;
    const card = open
      ? root.current?.querySelector<HTMLElement>(`[data-q="${open}"]`)
      : null;
    // After a click only the place is kept, so the arrows go on from there.
    const at =
      how === "pointer"
        ? card
        : card
          ? card.querySelector<HTMLElement>(".paper-opt:enabled, textarea")
          : end.current;
    at?.focus({ preventScroll: true });
    if (!card) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(
      () =>
        card.scrollIntoView({
          block: "nearest",
          behavior: calm ? "instant" : "smooth",
        }),
      FOLDED_MS,
    );
    return () => window.clearTimeout(timer);
  }, [open, end]);

  const to = (id: string | null, keys: boolean) => {
    if (id !== open) moved.current = keys ? "keys" : "pointer";
    ask(id);
  };
  // A press from the keyboard has no click count.
  const show = (id: string | null, e?: MouseEvent) => to(id, e?.detail === 0);
  /** Goes on from one that was answered to the next that waits. */
  const next = (id: string, keys = false) => {
    const at = ids.indexOf(id);
    const others = [...ids.slice(at + 1), ...ids.slice(0, at)];
    to(others.find(waits) ?? null, keys);
  };

  return {
    root,
    open,
    byKeys,
    setByKeys,
    show,
    next,
    /** The question before or after the open one, answered or not. */
    step(by: number) {
      if (open === null) return;
      const at = ids.indexOf(open);
      to(ids[(at + by + ids.length) % ids.length], true);
    },
    /** Runs an answer and goes on to the next question. One that asks for more stays open. */
    answer(id: string, e: MouseEvent, save: () => void, stays = false) {
      if (e.timeStamp - answeredAt.current < ECHO_MS) return;
      answeredAt.current = e.timeStamp;
      save();
      // Held by its name: by itself the one that waits first is open, and this one has its answer now.
      if (stays) ask(id);
      else next(id, e.detail === 0);
    },
  };
}

export type DeckState = ReturnType<typeof useDeck>;

/** For a button that goes away with its own press: the keyboard goes on from its card. */
export const stayOnCard = (e: MouseEvent<HTMLElement>) =>
  e.currentTarget
    .closest<HTMLElement>("[data-q]")
    ?.focus({ preventScroll: true });

/** Holds the questions and takes the keys: the arrows go from one to the next, and from there A to D answer. */
export function Deck({
  deck,
  children,
}: {
  deck: DeckState;
  children: ReactNode;
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return;
    if (isEditableTarget(e.target)) return;
    // The capture bar takes a space from any button, so it is pressed from here.
    if (
      e.key === " " &&
      e.target instanceof HTMLElement &&
      e.target.matches("button, summary")
    ) {
      e.preventDefault();
      if (!e.repeat) e.target.click();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && deck.open !== null) {
      e.preventDefault();
      return deck.step(step);
    }
    if (!deck.byKeys) return;
    // Tab is the capture bar's everywhere else. In here it goes from button to button, and Escape gives it back.
    if (e.key === "Tab") return e.stopPropagation();
    if (e.key === "Escape") return (e.target as HTMLElement).blur();
    const at = LETTERS.findIndex((l) => l === e.key.toUpperCase());
    if (at < 0 || deck.open === null) return;
    e.preventDefault();
    if (e.repeat) return;
    deck.root.current
      ?.querySelector<HTMLElement>(
        `[data-q="${deck.open}"] .paper-opts > :nth-child(${at + 1})`,
      )
      ?.click();
  };
  return (
    <div
      ref={deck.root}
      className="paper-deck"
      data-keys={deck.byKeys || undefined}
      onPointerDown={() => deck.setByKeys(false)}
      onFocus={(e) => deck.setByKeys(e.target.matches(":focus-visible"))}
      onBlur={() => deck.setByKeys(false)}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}

/** One question: a line, or its card while it is the open one. */
export function Question({
  id,
  deck,
  line,
  style,
  children,
}: {
  id: string;
  deck: DeckState;
  /** What is left of it while it is closed. */
  line: ReactNode;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const isOpen = deck.open === id;
  // The card is made when it first opens, and keeps what was typed in it after.
  const [isMade, make] = useState(isOpen);
  if (isOpen && !isMade) make(true);
  return (
    <div
      className="paper-q"
      data-q={id}
      data-open={isOpen || undefined}
      tabIndex={-1}
      style={style}
    >
      <Unfold open={!isOpen}>{line}</Unfold>
      <Unfold open={isOpen}>
        {isMade && <div className="paper-q-card">{children}</div>}
      </Unfold>
    </div>
  );
}

export function Letter({
  on = false,
  children,
}: {
  on?: boolean;
  children: ReactNode;
}) {
  return (
    <span className="paper-letter" data-on={on || undefined}>
      {children}
    </span>
  );
}

/** One way to answer: its letter, its name and what it does. */
export function Option({
  letter,
  name,
  line,
  hint,
  on,
  off,
  onPick,
  onLook,
}: {
  letter: ReactNode;
  name: string;
  line: string;
  /** Marks the likely one. It is never picked by itself. */
  hint?: string | null;
  on: boolean;
  /** Why it can't be picked. */
  off?: string | null;
  onPick: (e: MouseEvent) => void;
  /** The pointer or the keyboard is on it. */
  onLook?: () => void;
}) {
  return (
    <button
      type="button"
      className="paper-opt"
      aria-pressed={on}
      data-hint={(hint && !off) || undefined}
      disabled={!!off}
      onClick={onPick}
      onFocus={onLook}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") onLook?.();
      }}
    >
      <Letter on={on}>{letter}</Letter>
      <b>{name}</b>
      {(off || line) && <small>{off || line}</small>}
      {hint && !off && <em>{hint}</em>}
    </button>
  );
}

/** What the keys do, for whoever uses them. */
export function Keys({ options }: { options: number }) {
  const letters = LETTERS.slice(0, options);
  const last = letters.at(-1);
  return (
    <span aria-hidden className="paper-keys">
      {letters.length > 1 &&
        `Press ${letters.slice(0, -1).join(", ")} or ${last}. `}
      Arrows move.
    </span>
  );
}
