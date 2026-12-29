"use client";

import {
  memo,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Plus,
  X,
} from "@/components/icons";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { clearAnswers } from "@/lib/daily-review/choices";
import { isReviewable, shiftDay } from "@/lib/daily-review/day";
import { toldBy } from "@/lib/daily-review/from";
import {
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
  chosen,
  places,
  press,
  pressDay,
} from "@/lib/daily-review/screen";
import { openShared, savedOnly } from "@/lib/daily-review/tile";
import type { Receipt, ReviewView, ViewRow } from "@/lib/daily-review/view";
import { oid } from "@/lib/date";
import { hrefWithLife, type LifeView } from "@/lib/life-area";
import { paint } from "@/lib/themes";
import { cn } from "@/lib/utils";
import { Deck, useDeck } from "./Deck";
import { More, Unfold } from "./More";
import { From, ReviewQuestion, type Ask } from "./ReviewCard";
import { FindTask, NameWork, PickDate, Preview } from "./ReviewDialogs";
import { Strip, type Lane } from "./Strip";
import { TaskLink } from "./TaskWindow";
import { TaskTile } from "./TaskTile";
import type { ReviewState } from "./use-review";

/** What was due has no project's colour: it is one part of the day. The ink in it keeps the letter on it readable in every look. */
const DUE = "color-mix(in oklab, var(--notes) 80%, var(--ink))";

export const reviewHref = (date: string, life: LifeView) =>
  hrefWithLife("/daily?review=" + date, life);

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

/** Work that needs no answer: when it was, what came of it, and the tasks it is on. */
function Known({ row, color, ask }: { row: ViewRow; color: string; ask: Ask }) {
  const [isOpen, setOpen] = useState(false);
  const { proof } = toldBy(row.why);
  const saved = savedOnly(row.cards);
  return (
    <div className="paper-did" style={{ "--lane": color } as CSSProperties}>
      <div className="min-w-0">
        <From row={row} date={ask.date} today={ask.today} />
        {saved ? (
          <p className="paper-saved">
            <Plus className="size-4" />
            {saved}
          </p>
        ) : (
          row.said && <p>{row.said}</p>
        )}
        {proof && <p className="text-[13px] text-muted">{proof}</p>}
        <More
          limit={3}
          items={row.cards.map((c) => (
            <TaskTile key={c.id} card={c} life={ask.life} />
          ))}
        />
        {isOpen && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              type="button"
              className="paper-choice"
              onClick={() => ask.open("work", row)}
            >
              Make it a task
            </button>
            <button
              type="button"
              className="paper-choice"
              onClick={() => ask.open("link", row)}
            >
              Link to a task
            </button>
          </div>
        )}
      </div>
      <button
        type="button"
        className="paper-step"
        aria-expanded={isOpen}
        aria-label={`More for ${row.title}`}
        onClick={() => setOpen(!isOpen)}
      >
        <MoreHorizontal className="size-4" />
      </button>
    </div>
  );
}

/** Reels and links from the phone that some work tried. The work is on their tasks already, so all there is to ask is which are finished. */
function Tried({ row, ask }: { row: ViewRow; ask: Ask }) {
  const shared = row.cards.filter((c) => c.link !== null);
  const one = shared.length === 1;
  return (
    <div className="paper-q-card">
      <From row={row} date={ask.date} today={ask.today} />
      {row.said && (
        <div className="paper-told">
          <p>{row.said}</p>
        </div>
      )}
      <h3 className="paper-asks">
        {one ? "Finished with this one?" : "Finished with any of these?"}
      </h3>
      <p className="text-[13px] text-muted">
        You shared {one ? "it" : "them"} from your phone. Tick what is done.
      </p>
      <More
        limit={4}
        items={shared.map((c) => (
          <TaskTile key={c.id} card={c} life={ask.life} ticks />
        ))}
      />
    </div>
  );
}

/** What a review changed, each with a way to its task. */
export const receiptRows = (receipt: Receipt[], life: LifeView) =>
  receipt.map((r) => (
    <div className="paper-row" key={r.id}>
      <Check className="size-4 shrink-0 text-habits" />
      {r.here && r.taskId ? (
        <TaskLink className="flex-1 hover:underline" id={r.taskId} life={life}>
          {r.title}
        </TaskLink>
      ) : (
        <span className="flex-1 text-muted">{r.title}</span>
      )}
      <span className="shrink-0 text-[12px] text-muted">{didWhat(r)}</span>
    </div>
  ));

/** Goes on showing what it did while it leaves: what it was about has changed by then. */
const Still = memo(
  function Still({ children }: { on: boolean; children: ReactNode }) {
    return children;
  },
  (_, next) => !next.on,
);

/** What the dialog is about. A piece of work added by hand has no row yet. */
type Subject =
  | { kind: "date" | "link" | "work"; id: string }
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
  const apply = useRef<HTMLButtonElement>(null);
  /** With every question answered the changes are next. */
  const end = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    end.current = apply.current ?? heading.current;
  });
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
  const lanes: Lane[] = places(v).map(({ id, color, ...place }) => ({
    ...place,
    id: id ?? "none",
    color: color ? paint(color) : "var(--muted)",
  }));
  if (v.due.length) {
    lanes.push({
      id: "due",
      title: isYesterday ? "Due yesterday" : `Due on ${day}`,
      color: DUE,
      asked: v.due,
      known: [],
    });
  }
  const rows = lanes.flatMap((lane) => lane.asked);
  const tried = v.known.filter((r) => openShared(r.cards).length > 0);
  const left = rows.filter((r) => r.pick === null);
  const clear = clearAnswers(left, today);
  const picked = chosen(v);
  const deck = useDeck(
    rows.map((r) => r.id),
    (id) => left.some((r) => r.id === id),
    end,
  );
  // The older ones are offered, so none of them opens by itself.
  const older = useDeck(
    v.older.map((r) => r.id),
    (id) => v.older.some((r) => r.id === id && r.pick === null),
    end,
    true,
  );
  const deckOf = (r?: ViewRow) => (r && v.older.includes(r) ? older : deck);
  const ask: Ask = {
    life,
    date,
    today,
    deck,
    hasMore: left.length > 0,
    answer: state.answer,
    link: state.link,
    write: state.write,
    rewrite: state.rewrite,
    open: (kind, row) => show({ kind, id: row.id }),
  };
  const olderAsk: Ask = {
    ...ask,
    deck: older,
    hasMore: v.older.some((r) => r.pick === null),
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
    /** With its new words or its task it is asked about, so its card is the one to see. */
    const opens = async (saving: Promise<boolean>) => {
      const isSaved = await saving;
      if (isSaved) deck.show(row.id);
      return isSaved;
    };
    switch (on.kind) {
      case "date":
        return (
          <PickDate
            today={today}
            value={row.to === "today" ? null : row.to}
            onPick={(to) => {
              // Choosing the day it already has keeps it, unlike pressing it.
              if (row.to !== to) state.answer(row, pressDay(row, to));
              deckOf(row).next(row.id);
            }}
            onClose={close}
          />
        );
      case "work":
        return (
          <NameWork
            title={wrong ? "New task" : "Make it a task"}
            start={{
              title: row.work,
              projectId: row.projectId,
              // The tags of the task it was not stay there.
              tagIds: wrong ? [] : row.tagIds,
            }}
            home={row.project}
            onSave={(work) => opens(state.write(row.id, work))}
            onClose={close}
          />
        );
      case "link":
        return (
          <FindTask
            row={row}
            onLink={(taskId) => opens(state.link(row, taskId))}
            onNew={wrong ? () => ask.open("work", row) : undefined}
            onNone={
              wrong
                ? () => {
                    if (row.pick !== "wrong") {
                      state.answer(row, press(row, "wrong"));
                    }
                    deck.next(row.id);
                  }
                : undefined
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
            ? `${rows.length - left.length} of ${rows.length} answered`
            : "Up to date"}
        </span>
      </div>
      <div className="flex items-center gap-1">
        <p className="min-w-0 flex-1 text-[13px] text-muted">
          {[longDay(date), plan].filter(Boolean).join(". ")}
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
      <Strip
        lanes={lanes}
        date={date}
        today={today}
        open={deck.open}
        onOpen={(id, e) => deck.show(id, e)}
      />
      {/* One alone is a press either way. */}
      <Unfold open={clear.length > 1}>
        <Still on={clear.length > 1}>
          <div className="paper-clear">
            <p>
              {clear.length === left.length
                ? `All ${clear.length} look clear from your work.`
                : `${clear.length} of them look clear from your work.`}
            </p>
            <button
              type="button"
              className="paper-choice"
              onClick={(e) => {
                const taken = new Set(clear.map(({ row }) => row.id));
                state.answerAll(clear);
                deck.show(left.find((r) => !taken.has(r.id))?.id ?? null, e);
              }}
            >
              Use those {clear.length} answers
            </button>
          </div>
        </Still>
      </Unfold>
      <Deck deck={deck}>
        {lanes.flatMap((lane) =>
          lane.asked.map((r) => (
            <ReviewQuestion key={r.id} row={r} color={lane.color} ask={ask} />
          )),
        )}
      </Deck>
      {tried.length > 0 && (
        <div className="mt-5">
          <h3>From your phone</h3>
          {tried.map((r) => (
            <Tried key={r.id} row={r} ask={ask} />
          ))}
        </div>
      )}
      {v.known.length > tried.length && (
        <div className="mt-5">
          <h3 className="mb-2">Also done, nothing to answer</h3>
          <More
            limit={4}
            items={lanes.flatMap((lane) =>
              lane.known
                .filter((r) => !tried.includes(r))
                .map((r) => (
                  <Known key={r.id} row={r} color={lane.color} ask={ask} />
                )),
            )}
          />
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
        <Fold title={`Small things, ${v.small.length}`}>
          {v.small.map((r) => (
            <Known key={r.id} row={r} color="var(--muted)" ask={ask} />
          ))}
          <button
            type="button"
            className="paper-choice mb-3 mt-1"
            onClick={async () => {
              // The button goes with its list.
              if (await state.gather()) {
                end.current?.focus({ preventScroll: true });
              }
            }}
          >
            {v.small.length === 1
              ? "Save it as a done task"
              : `Save all ${v.small.length} as one done task`}
          </button>
        </Fold>
      )}
      {v.receipt.length > 0 && (
        <Fold title={`Changed by this review, ${v.receipt.length}`}>
          <More limit={8} items={receiptRows(v.receipt, life)} />
        </Fold>
      )}
      {v.tracked.length > 0 && (
        <Fold title={`Already on your list as done, ${v.tracked.length}`}>
          <More
            limit={8}
            items={v.tracked.map((t) => (
              <div className="paper-row" key={t.id}>
                <Check className="size-4 shrink-0 text-habits" />
                <TaskLink
                  className="flex-1 hover:underline"
                  id={t.id}
                  life={life}
                >
                  {t.title}
                </TaskLink>
                <span className="shrink-0 text-[12px] text-muted">
                  {t.doneOn === date ? t.project : `Done ${shortDay(t.doneOn)}`}
                </span>
              </div>
            ))}
          />
        </Fold>
      )}
      {v.older.length > 0 && (
        <Fold title={`Older overdue tasks, ${v.older.length}`} open={olderOpen}>
          <p className="mb-2 text-[13px] text-muted">
            These were due before {day}.
          </p>
          <Deck deck={older}>
            <More
              limit={8}
              at={v.older.findIndex((r) => r.id === older.open)}
              items={v.older.map((r) => (
                <ReviewQuestion key={r.id} row={r} color={DUE} ask={olderAsk} />
              ))}
            />
          </Deck>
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
                  <Link
                    className="paper-link -my-2 inline-block py-2"
                    href={reviewHref(d.date, life)}
                  >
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
                className="paper-link -my-2 inline-block py-2"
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
      {/* Last, so it stays in sight all the way down to the older ones. */}
      {picked.length > 0 && (
        <div className="paper-apply paper-arrival">
          <div>
            <b className="font-semibold">
              {picked.length} {picked.length === 1 ? "answer" : "answers"} ready
            </b>
            <p className="text-[13px] text-muted">
              Nothing changes until you say so.
            </p>
          </div>
          <button
            ref={apply}
            type="button"
            className="paper-go"
            onClick={() => show({ kind: "preview" })}
          >
            See the changes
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
          // Back to the button that opened it, or to the question that is open now.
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
            const isThere =
              from instanceof HTMLElement &&
              from.isConnected &&
              !from.closest("[inert]");
            const next = isThere
              ? from
              : (deckOf(row).root.current?.querySelector<HTMLElement>(
                  "[data-open]",
                ) ?? end.current);
            next?.focus({ preventScroll: true });
          }}
        >
          <Still on={isOpen}>{inDialog}</Still>
        </DialogContent>
      </Dialog>
    </section>
  );
}
