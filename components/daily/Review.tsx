"use client";

import { memo, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Square,
  X,
} from "@/components/icons";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { isReviewable, shiftDay } from "@/lib/daily-review/day";
import {
  dayCalled,
  didWhat,
  gapsSaid,
  longDay,
  looseSaid,
  planSaid,
  reviewTitle,
  shortDay,
} from "@/lib/daily-review/said";
import {
  allRows,
  askedRows,
  asksChecks,
  chosen,
  isOwn,
  offersDay,
  places,
  press,
  pressDay,
  pressTick,
} from "@/lib/daily-review/screen";
import type {
  Card,
  Receipt,
  ReviewView,
  ViewRow,
} from "@/lib/daily-review/view";
import { oid } from "@/lib/date";
import { hrefWithLife, type LifeView } from "@/lib/life-area";
import type { ReviewPick } from "@/lib/schemas/daily-review";
import { cn } from "@/lib/utils";
import { More } from "./More";
import { FindTask, NameWork, PickDate, Preview, Where } from "./ReviewDialogs";
import type { ReviewState } from "./use-review";

export const taskHref = (id: string, life: LifeView) =>
  hrefWithLife("/tasks?tab=all&task=" + encodeURIComponent(id), life);
export const reviewHref = (date: string, life: LifeView) =>
  hrefWithLife("/daily?review=" + date, life);

function Choice({
  on,
  hint = false,
  off,
  onClick,
  children,
}: {
  on: boolean;
  /** How it looks to the helper: marked, never picked. */
  hint?: boolean;
  /** Why it can't be picked. */
  off?: string | null;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="paper-choice"
      aria-pressed={on}
      data-hint={hint || undefined}
      disabled={!!off}
      title={off ?? undefined}
      onClick={onClick}
    >
      {children}
      {hint && <span className="sr-only"> (looks right)</span>}
    </button>
  );
}

/** A list that opens on a click. */
function Fold({
  title,
  open = false,
  children,
}: {
  title: string;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="paper-fold" open={open}>
      <summary>
        {title}
        <ChevronDown className="size-3.5 shrink-0 text-muted" />
      </summary>
      {children}
    </details>
  );
}

type Ask = {
  life: LifeView;
  date: string;
  today: string;
  answer: ReviewState["answer"];
  link: ReviewState["link"];
  open: (kind: "date" | "work" | "place" | "link", row: ViewRow) => void;
};

/** One question: what the work was, and the answers it can have. */
function Row({
  row,
  ask,
  under,
}: {
  row: ViewRow;
  ask: Ask;
  /** Its project is the heading above. */
  under?: boolean;
}) {
  const { today, answer } = ask;
  const busy = row.state === "saving" ? "This one is being saved." : null;
  const pick = (choice: ReviewPick) => answer(row, press(row, choice));
  const moving = row.pick === "move" || offersDay(row);
  const isToday = moving && (row.to === "today" || row.to === today);
  const isDated = moving && row.to !== null && !isToday;
  const status = busy ?? row.lock;
  const edit = busy ?? row.held;
  const [dueOn, dueAt] = row.due?.split("T") ?? [];
  const when =
    row.kind === "due" && dueOn === ask.date
      ? dueAt?.slice(0, 5)
      : dueOn && `${row.dueWord} ${shortDay(dueOn)}`;

  const choice = (
    label: string,
    value: ReviewPick,
    { off, hint }: { off?: string | null; hint?: boolean } = {},
  ) => (
    <Choice
      on={row.pick === value}
      hint={hint && row.pick === null}
      off={off ?? busy}
      onClick={() => pick(value)}
    >
      {label}
    </Choice>
  );
  const days = (label: string) => (
    <>
      <Choice
        on={isToday}
        off={edit}
        onClick={() => answer(row, pressDay(row, "today"))}
      >
        {label}
      </Choice>
      <Choice on={isDated} off={edit} onClick={() => ask.open("date", row)}>
        {isDated ? dayCalled(row.to!, today) : "Pick date"}
      </Choice>
    </>
  );

  return (
    <div className="paper-ask-row" data-review-row={row.id}>
      <div className="paper-ask-what">
        {row.taskId ? (
          <Link
            className="font-semibold hover:underline"
            href={taskHref(row.taskId, ask.life)}
          >
            {row.title}
          </Link>
        ) : (
          <b>{row.title}</b>
        )}
        {row.said && <p className="text-[13px]">{row.said}</p>}
        {row.gathers.length > 0 && (
          <ul className="paper-parts">
            {row.gathers.map((title, i) => (
              <li key={i}>{title}</li>
            ))}
          </ul>
        )}
        {row.why && <p className="text-[13px] text-muted">{row.why}</p>}
        {row.kind === "new" && <Cards cards={row.cards} life={ask.life} />}
        {row.maybe && (
          <p className="paper-maybe">
            <span>
              Is this the same as{" "}
              <Link
                className="font-semibold hover:underline"
                href={taskHref(row.maybe.id, ask.life)}
              >
                {row.maybe.title}
              </Link>
              {row.maybe.done ? ", done?" : "?"}
            </span>
            <button
              type="button"
              className="paper-choice"
              disabled={!!busy}
              onClick={() => void ask.link(row, row.maybe!.id)}
            >
              Same one
            </button>
          </p>
        )}
        <Where
          row={row}
          under={under}
          onPlace={
            row.unplaced && !busy ? () => ask.open("place", row) : undefined
          }
        >
          {when && <span>{when}</span>}
          {row.kind === "new" && !busy && (
            <>
              <button
                type="button"
                className="paper-link"
                onClick={() => ask.open("work", row)}
              >
                Edit
              </button>
              <button
                type="button"
                className="paper-link"
                onClick={() => ask.open("link", row)}
              >
                Link to a task
              </button>
            </>
          )}
        </Where>
        {row.changed && (
          <p className="text-[13px] text-muted">
            This came in again with changes. It needs your answer.
          </p>
        )}
        {(busy ?? row.held ?? row.lock) && (
          <p className="text-[13px] text-muted">
            {busy ?? row.held ?? row.lock}
          </p>
        )}
        {row.problem && (
          <p
            role="alert"
            className="text-[13px] font-medium text-[var(--task-ink)]"
          >
            {row.problem}
          </p>
        )}
        {asksChecks(row) && (
          <div
            role="group"
            aria-label={`Checklist of ${row.title}`}
            className="mt-1.5"
          >
            <More
              limit={5}
              items={row.left.map((item) => (
                <label key={item.id} className="paper-item">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-primary"
                    checked={row.ticks.includes(item.id)}
                    disabled={!!edit}
                    onChange={() => answer(row, pressTick(row, item.id))}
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
      </div>
      <div className="paper-answers">
        <div
          role="group"
          aria-label={`Your answer about ${row.title}`}
          className="paper-choices"
        >
          {row.kind === "match" && (
            <>
              {choice("Done", "done", {
                off: status,
                hint: row.likely === "done",
              })}
              {choice("Still open", "still_open", {
                hint: row.likely === "open",
              })}
              <Choice
                on={row.pick === "wrong"}
                off={busy}
                onClick={() =>
                  row.pick === "wrong" ? pick("wrong") : ask.open("link", row)
                }
              >
                Wrong match
              </Choice>
            </>
          )}
          {row.kind === "new" && (
            <>
              {choice("Add done", "add_done", {
                off: edit,
                hint: row.likely === "done",
              })}
              {choice("Add open", "add_open", {
                off: edit,
                hint: row.likely === "open",
              })}
              {choice(isOwn(row) ? "Remove" : "Skip", "skip")}
            </>
          )}
          {row.kind === "due" && (
            <>
              {choice("I did it", "done", { off: status })}
              {days("Move to today")}
              {choice("Leave open", "leave")}
            </>
          )}
        </div>
        {row.kind !== "due" && offersDay(row) && (
          <div
            role="group"
            aria-label="When to do it"
            className="paper-choices"
          >
            {days(row.taskId ? "Move to today" : "For today")}
          </div>
        )}
      </div>
    </div>
  );
}

/** The tasks some work was on, as links. */
function Cards({ cards, life }: { cards: Card[]; life: LifeView }) {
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

/** Work that needs no answer: what it was, and the tasks it is on. */
function Known({ row, ask }: { row: ViewRow; ask: Ask }) {
  return (
    <div className="paper-ask-row" data-review-row={row.id}>
      <div className="paper-ask-what">
        <b>{row.title}</b>
        {row.said && <p className="text-[13px]">{row.said}</p>}
        {row.why && <p className="text-[13px] text-muted">{row.why}</p>}
        <Cards cards={row.cards} life={ask.life} />
        <div className="paper-where">
          <button
            type="button"
            className="paper-link"
            onClick={() => ask.open("work", row)}
          >
            Make it a task
          </button>
          <button
            type="button"
            className="paper-link"
            onClick={() => ask.open("link", row)}
          >
            Link to a task
          </button>
        </div>
      </div>
    </div>
  );
}

/** What a review changed, each with a way to its task. */
export const receiptRows = (receipt: Receipt[], life: LifeView) =>
  receipt.map((r) => (
    <div className="paper-row" key={r.id}>
      <Check className="size-4 shrink-0 text-habits" />
      {r.here && r.taskId ? (
        <Link
          className="flex-1 hover:underline"
          href={taskHref(r.taskId, life)}
        >
          {r.title}
        </Link>
      ) : (
        <span className="flex-1 text-muted">{r.title}</span>
      )}
      <span className="shrink-0 text-[12px] text-muted">{didWhat(r)}</span>
    </div>
  ));

/** Goes on showing what it did while the dialog leaves: its row has changed by then. */
const Still = memo(
  function Still({ children }: { on: boolean; children: ReactNode }) {
    return children;
  },
  (_, next) => !next.on,
);

/** What the dialog is about. A piece of work added by hand has no row yet. */
type Subject =
  | { kind: "date" | "link" | "work" | "place"; id: string }
  | { kind: "add"; id: string }
  | { kind: "preview" };

/** The review of a day: questions first, then what needs none, and one button that shows the changes before it makes them. */
export function Review({
  state,
  view: v,
  life,
  asked,
}: {
  state: ReviewState;
  view: ReviewView;
  life: LifeView;
  /** Opened by its date, so it stays open with nothing left to ask. */
  asked: boolean;
}) {
  const [isOpen, setOpen] = useState(false);
  // Stays while the dialog leaves. A new number starts the next one afresh.
  const [dialog, setDialog] = useState<{ n: number; on: Subject } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<Element | null>(null);
  const isUp = useRef(false);
  const hasApplied = useRef(false);
  useLayoutEffect(() => {
    isUp.current = isOpen;
  }, [isOpen]);
  const show = (on: Subject) => {
    if (!isOpen) opener.current = document.activeElement;
    hasApplied.current = false;
    setDialog((last) => ({ n: (last?.n ?? 0) + 1, on }));
    setOpen(true);
  };
  const close = () => setOpen(false);
  // An older list with an answer in it starts open: that answer gets applied too.
  const [olderOpen] = useState(() =>
    v.older.some((r) => r.pick !== null || r.state === "failed"),
  );

  const { date, today } = v;
  const isYesterday = date === shiftDay(today, -1);
  const day = longDay(date).split(",")[0];
  const rows = askedRows(v);
  const reviewed = rows.filter((r) => r.pick !== null).length;
  const picked = chosen(v);
  const ask: Ask = {
    life,
    date,
    today,
    answer: state.answer,
    link: state.link,
    open: (kind, row) => show({ kind, id: row.id }),
  };
  const notes = [
    v.notes === "waiting"
      ? "The work notes for this day have not arrived yet. What Pumma knows is below."
      : null,
    gapsSaid(v.coverage),
    looseSaid(v.loose),
  ].filter((line) => line !== null);
  const plan = planSaid(v.plan);
  const later = shiftDay(date, 1);
  const earlier = shiftDay(date, -1);

  const on = dialog?.on;
  const row =
    on && "id" in on ? allRows(v).find((r) => r.id === on.id) : undefined;
  const content = () => {
    if (on?.kind === "preview") {
      return (
        <Preview
          rows={picked}
          date={date}
          today={today}
          onApply={async (rows) => {
            hasApplied.current = await state.apply(rows);
            return hasApplied.current;
          }}
          onClose={close}
        />
      );
    }
    if (on?.kind === "add") {
      return (
        <NameWork
          title="What else did you do?"
          start={{ title: "", projectId: null, tagIds: [] }}
          home={null}
          onSave={(work) => state.write(on.id, { ...work, pick: "add_done" })}
          onClose={close}
        />
      );
    }
    if (!on || !row) return null;
    const wrong = row.kind === "match";
    switch (on.kind) {
      case "date":
        return (
          <PickDate
            today={today}
            value={row.to === "today" ? null : row.to}
            onPick={(to) => {
              // Choosing the day it already has keeps it, unlike pressing it.
              if (row.to !== to) state.answer(row, pressDay(row, to));
            }}
            onClose={close}
          />
        );
      case "work":
      case "place":
        return (
          <NameWork
            title={
              wrong
                ? "New task"
                : v.known.includes(row) || v.small.includes(row)
                  ? "Make it a task"
                  : "Edit suggested task"
            }
            place={on.kind === "place"}
            start={{
              title: row.work,
              projectId: row.projectId,
              // The tags of the task it was not stay there.
              tagIds: wrong ? [] : row.tagIds,
            }}
            home={row.project}
            onSave={(work) => state.write(row.id, work)}
            onClose={close}
          />
        );
      case "link":
        return (
          <FindTask
            row={row}
            onLink={(taskId) => state.link(row, taskId)}
            onNew={wrong ? () => ask.open("work", row) : undefined}
            onNone={
              wrong ? () => state.answer(row, press(row, "wrong")) : undefined
            }
            onClose={close}
          />
        );
    }
  };
  const inDialog = content();
  // Its row went away, closed from another tab: so does the dialog.
  if (isOpen && inDialog === null) setOpen(false);

  return (
    <section
      className="paper-section paper-asked"
      aria-labelledby="paper-ask-title"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="paper-ask-title" ref={heading} tabIndex={-1}>
          {reviewTitle(date, today)}
        </h2>
        <span aria-live="polite" className="paper-label text-muted">
          {rows.length
            ? `${reviewed} of ${rows.length} reviewed`
            : "Up to date"}
        </span>
      </div>
      <div className="flex items-center gap-1">
        <p className="min-w-0 flex-1 text-[13px] text-muted">
          {[longDay(date), plan].filter(Boolean).join(" · ")}
        </p>
        {isReviewable(earlier, today) && (
          <Link
            className="paper-step"
            href={reviewHref(earlier, life)}
            title={longDay(earlier)}
            aria-label={`Review of ${longDay(earlier)}`}
          >
            <ChevronLeft className="size-4" />
          </Link>
        )}
        {isReviewable(later, today) && (
          <Link
            className="paper-step"
            href={reviewHref(later, life)}
            title={longDay(later)}
            aria-label={`Review of ${longDay(later)}`}
          >
            <ChevronRight className="size-4" />
          </Link>
        )}
        {asked && (
          <Link
            className="paper-step"
            href={hrefWithLife("/daily", life)}
            title="Back to today’s paper"
            aria-label="Back to today’s paper"
          >
            <X className="size-4" />
          </Link>
        )}
      </div>
      {rows.length > 0 && (
        <div
          aria-hidden
          className="my-3 flex"
          style={{ gap: rows.length > 30 ? 1 : 4 }}
        >
          {rows.map((r, i) => (
            <i
              key={r.id}
              className={cn(
                "h-1 flex-1 rounded-full transition-colors",
                i < reviewed ? "bg-primary" : "bg-border2",
              )}
            />
          ))}
        </div>
      )}
      <p
        role="status"
        className={cn(
          "font-semibold",
          state.said && "py-1",
          state.said?.well
            ? "text-[var(--habit-ink)]"
            : "text-[var(--task-ink)]",
        )}
      >
        {state.said?.text}
      </p>
      {notes.length > 0 && (
        <div className="mt-2 rounded-lg bg-surface2 px-3 py-2 text-[13px] text-muted">
          {notes.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
      {places(v).map((place) => (
        <div key={place.id ?? "none"} className="mt-4">
          <h3>
            {place.title} · {place.asked.length + place.known.length}
          </h3>
          {place.asked.map((r) => (
            <Row key={r.id} row={r} ask={ask} under />
          ))}
          {place.known.length > 0 && (
            <>
              <p className="paper-label mt-2 text-muted">Nothing to answer</p>
              {place.known.map((r) => (
                <Known key={r.id} row={r} ask={ask} />
              ))}
            </>
          )}
        </div>
      ))}
      {v.due.length > 0 && (
        <div className="mt-4">
          <h3>
            {isYesterday ? "Due yesterday" : `Due on ${day}`} · {v.due.length}
          </h3>
          <p className="mb-2 text-[13px] text-muted">
            I couldn’t confirm these. Did you finish them elsewhere?
          </p>
          {v.due.map((r) => (
            <Row key={r.id} row={r} ask={ask} />
          ))}
        </div>
      )}
      {!rows.length &&
        !v.known.length &&
        !v.small.length &&
        !v.tracked.length &&
        !v.receipt.length && (
          <p className="py-2 text-muted">Nothing to go over for this day.</p>
        )}
      <button
        type="button"
        className="paper-link mt-2 flex min-h-10 items-center gap-1"
        onClick={() => show({ kind: "add", id: `m:${oid()}` })}
      >
        <Plus className="size-3.5" />
        Add something else I did
      </button>
      {v.small.length > 0 && (
        <Fold title={`Small things · ${v.small.length}`}>
          {v.small.map((r) => (
            <Known key={r.id} row={r} ask={ask} />
          ))}
          <button
            type="button"
            className="paper-choice mb-3 mt-1"
            onClick={() => void state.gather()}
          >
            {v.small.length === 1
              ? "Save it as a done task"
              : `Save all ${v.small.length} as one done task`}
          </button>
        </Fold>
      )}
      {v.receipt.length > 0 && (
        <Fold title={`Changed by this review · ${v.receipt.length}`}>
          <More limit={8} items={receiptRows(v.receipt, life)} />
        </Fold>
      )}
      {v.tracked.length > 0 && (
        <Fold title={`Already tracked · ${v.tracked.length} done`}>
          <More
            limit={8}
            items={v.tracked.map((t) => (
              <div className="paper-row" key={t.id}>
                <Check className="size-4 shrink-0 text-habits" />
                <Link
                  className="flex-1 hover:underline"
                  href={taskHref(t.id, life)}
                >
                  {t.title}
                </Link>
                <span className="shrink-0 text-[12px] text-muted">
                  {t.doneOn === date ? t.project : `Done ${shortDay(t.doneOn)}`}
                </span>
              </div>
            ))}
          />
        </Fold>
      )}
      {v.older.length > 0 && (
        <Fold
          title={`Older overdue tasks · ${v.older.length}`}
          open={olderOpen}
        >
          <p className="mb-2 text-[13px] text-muted">
            These were due before {day}.
          </p>
          <More
            limit={8}
            items={v.older.map((r) => (
              <Row key={r.id} row={r} ask={ask} />
            ))}
          />
        </Fold>
      )}
      {(v.waiting.length > 0 || v.elsewhere > 0) && (
        <p className="mt-3 text-[13px] text-muted">
          {v.waiting.length > 0 && (
            <>
              Also waiting:{" "}
              {v.waiting.map((d, i) => (
                <span key={d.date}>
                  {i > 0 && ", "}
                  <Link className="paper-link" href={reviewHref(d.date, life)}>
                    {shortDay(d.date)}
                  </Link>{" "}
                  ({d.count})
                </span>
              ))}
              .{" "}
            </>
          )}
          {v.elsewhere > 0 && (
            <>
              {v.elsewhere} more on the {life === "work" ? "personal" : "work"}{" "}
              side.{" "}
              <Link
                className="paper-link"
                href={hrefWithLife(
                  asked ? "/daily?review=" + date : "/daily",
                  "both",
                )}
              >
                Show both
              </Link>
            </>
          )}
        </p>
      )}
      {(rows.length > 0 || picked.length > 0) && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3.5">
          <div>
            <b className="font-semibold">{picked.length} selected</b>
            <p className="text-[13px] text-muted">
              Only your choices will be applied.
            </p>
          </div>
          <button
            type="button"
            className="paper-go"
            disabled={!picked.length}
            onClick={() => show({ kind: "preview" })}
          >
            Review changes
          </button>
        </div>
      )}
      <Dialog open={isOpen} onOpenChange={setOpen}>
        <DialogContent
          key={dialog?.n}
          aria-describedby={undefined}
          className="paper-dialog max-w-[520px] gap-0 p-0"
          // A list that closes on blur would move the button away from the press.
          onMouseDown={(e) => {
            const at = e.target;
            if (at instanceof Element && at.closest("button")) {
              e.preventDefault();
            }
          }}
          // Back to the button that opened it, or to where its row went.
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            // Another dialog took its place and has the focus.
            if (isUp.current) return;
            // What came of it is said under the heading, over what is still open.
            if (hasApplied.current) {
              const top = heading.current;
              top?.closest("section")?.scrollIntoView({ block: "start" });
              top?.focus({ preventScroll: true });
              return;
            }
            const from = opener.current;
            if (from instanceof HTMLElement && from.isConnected) {
              from.focus();
              return;
            }
            const moved = document.querySelector(
              `[data-review-row="${on && "id" in on ? on.id : ""}"]`,
            );
            const next = moved?.querySelector<HTMLElement>(
              ".paper-where button, .paper-choices button:enabled",
            );
            moved?.scrollIntoView({ block: "nearest" });
            (next ?? heading.current)?.focus({ preventScroll: true });
          }}
        >
          <Still on={isOpen}>{inDialog}</Still>
        </DialogContent>
      </Dialog>
    </section>
  );
}
