"use client";

import type { CSSProperties, MouseEvent } from "react";
import Link from "next/link";
import { Check, ChevronDown, Square } from "@/components/icons";
import {
  asksMore,
  busyWith,
  choicesOf,
  questionOf,
  type Choice,
} from "@/lib/daily-review/choices";
import { dayCalled, shortDay, willDo } from "@/lib/daily-review/said";
import {
  asksChecks,
  offersDay,
  press,
  pressDay,
  pressTick,
} from "@/lib/daily-review/screen";
import type { Card, ViewRow } from "@/lib/daily-review/view";
import { LETTERS } from "@/lib/improvements/rules";
import { hrefWithLife, type LifeView } from "@/lib/life-area";
import {
  Keys,
  Letter,
  Option,
  Question,
  stayOnCard,
  type DeckState,
} from "./Deck";
import { More } from "./More";
import { Where } from "./ReviewDialogs";
import type { ReviewState } from "./use-review";

export const taskHref = (id: string, life: LifeView) =>
  hrefWithLife("/tasks?tab=all&task=" + encodeURIComponent(id), life);

export type Ask = {
  life: LifeView;
  date: string;
  today: string;
  /** Said of a task that was due, when a helper looked at that day's work. */
  nothing: string | null;
  deck: DeckState;
  /** Others still wait for an answer. */
  hasMore: boolean;
  answer: ReviewState["answer"];
  link: ReviewState["link"];
  open: (kind: "date" | "work" | "place" | "link", row: ViewRow) => void;
};

/** The tasks some work was on, as links. */
export function Cards({ cards, life }: { cards: Card[]; life: LifeView }) {
  return (
    <More
      limit={3}
      items={cards.map((c) => (
        <Link key={c.id} className="paper-card" href={taskHref(c.id, life)}>
          {c.done ? (
            <Check className="size-3.5 shrink-0 text-habits" />
          ) : (
            <Square className="size-3.5 shrink-0 text-muted" />
          )}
          <span>
            {c.title}
            <span className="sr-only">{c.done ? " (done)" : " (open)"}</span>
          </span>
        </Link>
      ))}
    />
  );
}

/** Puts open work on today with the first, or on another day. */
function Today({ row, ask }: { row: ViewRow; ask: Ask }) {
  const off = busyWith(row) ?? row.held;
  return (
    <button
      type="button"
      className="paper-choice"
      aria-pressed={row.to !== null && dayCalled(row.to, ask.today) === "today"}
      disabled={!!off}
      title={off ?? undefined}
      onClick={() => ask.answer(row, pressDay(row, "today"))}
    >
      For today
    </button>
  );
}

/** A question that is closed: what it asks, or the answer it has. */
function Line({ row, ask }: { row: ViewRow; ask: Ask }) {
  const { deck, date, today } = ask;
  const at = choicesOf(row, today).findIndex((c) => c.on);
  if (at < 0) {
    return (
      <button
        type="button"
        className="paper-q-line"
        onClick={(e) => deck.show(row.id, e)}
      >
        <i className="paper-dot" />
        <span>{row.title}</span>
        <small>{questionOf(row)}</small>
        <ChevronDown className="size-3.5 shrink-0 text-muted" />
      </button>
    );
  }
  return (
    <div className="paper-q-line">
      <Letter on>{LETTERS[at]}</Letter>
      <span>
        {row.title}
        {row.problem ? (
          <small role="alert">{row.problem}</small>
        ) : (
          <small>{busyWith(row) ?? willDo(row, date, today)}</small>
        )}
      </span>
      {offersDay(row) && <Today row={row} ask={ask} />}
      <button
        type="button"
        className="paper-link min-h-8"
        onClick={(e) => deck.show(row.id, e)}
      >
        Change
      </button>
    </div>
  );
}

/** A question that is open: what happened, and what each answer does. */
function Asked({ row, ask }: { row: ViewRow; ask: Ask }) {
  const { deck, life, today } = ask;
  const choices = choicesOf(row, today);
  const busy = busyWith(row);
  const edit = busy ?? row.held;
  // Said once: a choice that can't be picked says why itself.
  const why = edit ?? row.lock;
  const isSaid = choices.some((c) => c.off === why);
  const toOther = row.to !== null && dayCalled(row.to, today) !== "today";

  const pick =
    ({ gives, on }: Choice) =>
    (e: MouseEvent) => {
      if (typeof gives === "string") return ask.open(gives, row);
      // The answer it has already only closes the card.
      deck.answer(
        row.id,
        e,
        () => {
          if (!on) ask.answer(row, gives);
        },
        !on && asksMore(row, gives),
      );
    };

  return (
    <>
      <div className="paper-from">
        <i className="paper-dot" />
        <Where
          row={row}
          onPlace={
            row.unplaced && !busy ? () => ask.open("place", row) : undefined
          }
        >
          {row.due && (
            <span>
              {row.dueWord} {shortDay(row.due)}
              {row.due.includes("T") && `, ${row.due.slice(11, 16)}`}
            </span>
          )}
        </Where>
      </div>
      <h3>{row.title}</h3>
      <div className="paper-told">
        {row.said && <p>{row.said}</p>}
        {row.kind === "due" && ask.nothing && <p>{ask.nothing}</p>}
        {row.gathers.length > 0 && (
          <ul className="paper-parts">
            {row.gathers.map((title, i) => (
              <li key={i}>{title}</li>
            ))}
          </ul>
        )}
        {row.why && <p className="text-[13px] text-muted">{row.why}</p>}
        {row.kind === "new" && <Cards cards={row.cards} life={life} />}
        {row.changed && (
          <p className="text-[13px] text-muted">
            This came in again with changes. It needs your answer.
          </p>
        )}
        {row.problem && (
          <p role="alert" className="font-medium text-[var(--task-ink)]">
            {row.problem}
          </p>
        )}
        {row.maybe && (
          <p className="paper-maybe">
            <span>
              Is this the same as{" "}
              <Link
                className="font-semibold hover:underline"
                href={taskHref(row.maybe.id, life)}
              >
                {row.maybe.title}
              </Link>
              {row.maybe.done ? ", done?" : "?"}
            </span>
            <button
              type="button"
              className="paper-choice"
              disabled={!!busy}
              onClick={(e) => {
                stayOnCard(e);
                void ask.link(row, row.maybe!.id);
              }}
            >
              Same one
            </button>
          </p>
        )}
      </div>
      <p className="mb-2 mt-3.5 font-semibold">{questionOf(row)}</p>
      <div
        role="group"
        aria-label={`${questionOf(row)} ${row.title}`}
        className="paper-opts"
      >
        {choices.map((c, n) => (
          <Option
            key={n}
            letter={LETTERS[n]}
            name={c.name}
            line={c.line}
            hint={c.likely ? "Looks like this one" : null}
            on={c.on}
            off={c.off}
            onPick={pick(c)}
          />
        ))}
      </div>
      {why && !isSaid && (
        <p className="mt-2.5 text-[13px] text-muted">{why}</p>
      )}
      {asksChecks(row) && (
        <div
          role="group"
          aria-label={`Checklist of ${row.title}`}
          className="mt-3"
        >
          <p className="font-semibold">Did any of these get done?</p>
          <More
            limit={5}
            items={row.left.map((item) => (
              <label key={item.id} className="paper-item">
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-primary"
                  checked={row.ticks.includes(item.id)}
                  disabled={!!edit}
                  onChange={() => ask.answer(row, pressTick(row, item.id))}
                />
                <span>{item.title}</span>
                {item.likely && !row.ticks.includes(item.id) && (
                  <span className="text-muted">looks done</span>
                )}
              </label>
            ))}
          />
        </div>
      )}
      <div className="paper-other mt-3">
        {offersDay(row) && (
          <span role="group" aria-label="When to do it" className="flex gap-2">
            <Today row={row} ask={ask} />
            <button
              type="button"
              className="paper-choice"
              aria-pressed={toOther}
              disabled={!!edit}
              title={edit ?? undefined}
              onClick={() => ask.open("date", row)}
            >
              {toOther ? dayCalled(row.to!, today) : "Another day"}
            </button>
          </span>
        )}
        {row.pick !== null && !busy && (
          <>
            <button
              type="button"
              className="paper-link min-h-8"
              onClick={(e) => {
                stayOnCard(e);
                ask.answer(row, press(row, row.pick!));
              }}
            >
              Take my answer back
            </button>
            <button
              type="button"
              className="paper-link min-h-8"
              onClick={(e) => deck.next(row.id, e.detail === 0)}
            >
              {ask.hasMore ? "Next question" : "Keep it"}
            </button>
          </>
        )}
        {row.kind === "new" && !busy && (
          <>
            <button
              type="button"
              className="paper-link min-h-8"
              onClick={() => ask.open("work", row)}
            >
              Edit the words
            </button>
            <button
              type="button"
              className="paper-link min-h-8"
              onClick={() => ask.open("link", row)}
            >
              It is one of my tasks
            </button>
          </>
        )}
        {row.taskId && (
          <Link
            className="paper-link flex min-h-8 items-center"
            href={taskHref(row.taskId, life)}
          >
            Open the task
          </Link>
        )}
        <span className="ml-auto">
          <Keys options={choices.length} />
        </span>
      </div>
    </>
  );
}

/** One question of the review, open or closed. */
export function ReviewQuestion({
  row,
  color,
  ask,
}: {
  row: ViewRow;
  /** Of its project, as the strip has it. */
  color: string;
  ask: Ask;
}) {
  return (
    <Question
      id={row.id}
      deck={ask.deck}
      style={{ "--lane": color } as CSSProperties}
      line={<Line row={row} ask={ask} />}
    >
      <Asked row={row} ask={ask} />
    </Question>
  );
}
