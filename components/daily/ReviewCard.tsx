"use client";

import {
  useOptimistic,
  useState,
  useTransition,
  type ComponentType,
  type CSSProperties,
  type MouseEvent,
} from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronDown,
  CircleCheck,
  Clock,
  Link2,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Sun,
  Trash2,
} from "@/components/icons";
import { updateTaskDetail } from "@/lib/actions/tasks";
import {
  asksMore,
  busyWith,
  choicesOf,
  questionOf,
  type Choice,
} from "@/lib/daily-review/choices";
import { dayNamed, dueSaid, toldBy } from "@/lib/daily-review/from";
import { dayCalled, willDo } from "@/lib/daily-review/said";
import {
  asksChecks,
  offersDay,
  press,
  pressDay,
  pressTick,
} from "@/lib/daily-review/screen";
import type { ViewRow } from "@/lib/daily-review/view";
import { LETTERS } from "@/lib/improvements/rules";
import type { LifeView } from "@/lib/life-area";
import { addDaysToIsoDate } from "@/lib/timezone";
import { trySave } from "@/lib/try-save";
import { useAutosaveDraft } from "@/lib/use-autosave-draft";
import { cn } from "@/lib/utils";
import { Keys, Question, stayOnCard, type DeckState } from "./Deck";
import { ProjectPick, TagPick, type Filed } from "./Filing";
import { More, Unfold } from "./More";
import { TaskTile } from "./TaskTile";
import type { ReviewState } from "./use-review";

export type Ask = {
  life: LifeView;
  date: string;
  today: string;
  deck: DeckState;
  /** Others still wait for an answer. */
  hasMore: boolean;
  answer: ReviewState["answer"];
  link: ReviewState["link"];
  write: ReviewState["write"];
  rewrite: ReviewState["rewrite"];
  open: (kind: "date" | "work" | "link", row: ViewRow) => void;
};

const LOOKS: Record<
  Choice["look"],
  { Icon: ComponentType<{ className?: string }>; color: string }
> = {
  done: { Icon: CircleCheck, color: "var(--habits)" },
  open: { Icon: Clock, color: "var(--notes)" },
  swap: { Icon: ArrowLeftRight, color: "var(--tasks)" },
  link: { Icon: Link2, color: "var(--projects)" },
  out: { Icon: Trash2, color: "var(--tasks)" },
  today: { Icon: Sun, color: "var(--notes)" },
  day: { Icon: CalendarDays, color: "var(--calendar)" },
  keep: { Icon: Clock, color: "var(--muted)" },
};

/** The picture of an answer, on a closed question and in the strip. */
export function Look({
  look,
  className,
}: {
  look: Choice["look"];
  className?: string;
}) {
  const { Icon } = LOOKS[look];
  return <Icon className={className} />;
}

/** One way to answer: a picture and a name, big enough to hit without aiming. */
function Answer({
  look,
  name,
  about,
  letter,
  likely = false,
  on = false,
  off,
  onPick,
}: {
  look: Choice["look"] | "find" | "new";
  name: string;
  about?: string;
  /** For the keyboard. Shown only to somebody using it. */
  letter?: string;
  likely?: boolean;
  on?: boolean;
  off?: string | null;
  onPick: (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { Icon, color } =
    look === "find"
      ? { Icon: Search, color: "var(--projects)" }
      : look === "new"
        ? { Icon: Plus, color: "var(--habits)" }
        : LOOKS[look];
  return (
    <button
      type="button"
      className="paper-opt paper-answer"
      style={{ "--c": color } as CSSProperties}
      aria-pressed={on}
      data-hint={(likely && !off) || undefined}
      disabled={!!off}
      title={off ?? about}
      onClick={onPick}
    >
      <Icon className="size-[26px]" />
      <b>{name}</b>
      {likely && !off && <em>Looks like this one</em>}
      {letter && (
        <span aria-hidden className="paper-key">
          {letter}
        </span>
      )}
    </button>
  );
}

/** When it was and in which chat. Small: a chat's name often says little about the task. */
export function From({
  row,
  date,
  today,
}: {
  row: ViewRow;
  date: string;
  today: string;
}) {
  const { time } = toldBy(row.why);
  if (row.kind === "due") {
    return (
      <div className="paper-from">
        <CalendarDays className="size-3.5 shrink-0" />
        <span>{row.due && dueSaid(row.dueWord, row.due, today)}</span>
      </div>
    );
  }
  return (
    <div className="paper-from">
      <MessageCircle className="size-3.5 shrink-0" />
      <span>
        {dayNamed(date, today)}
        {time && `, ${time}`}
        {row.chat && (
          <>
            {" · chat "}
            <b>{row.chat}</b>
          </>
        )}
      </span>
    </div>
  );
}

/** A question that is closed: what it asks, or the answer it has. */
function Line({ row, ask }: { row: ViewRow; ask: Ask }) {
  const { deck, date, today } = ask;
  const on = choicesOf(row, today).find((c) => c.on);
  if (!on) {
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
      <span className="paper-letter" data-on>
        <Look look={on.look} className="size-4" />
      </span>
      <span>
        {row.title}
        {row.problem ? (
          <small role="alert">{row.problem}</small>
        ) : (
          <small>{busyWith(row) ?? willDo(row, date, today)}</small>
        )}
      </span>
      <button
        type="button"
        className="paper-choice"
        onClick={(e) => deck.show(row.id, e)}
      >
        Change
      </button>
    </div>
  );
}

/** What a new task is called and where it goes, changed right here. */
function Fields({
  row,
  ask,
  off,
}: {
  row: ViewRow;
  ask: Ask;
  off: string | null;
}) {
  const [, start] = useTransition();
  const [filed, show] = useOptimistic<Filed>({
    projectId: row.projectId,
    tagIds: row.tagIds,
  });
  const [title, setTitle, flush, cancel] = useAutosaveDraft(
    row.title,
    row.id,
    (_, title) => ask.rewrite(row, { title, ...filed }),
    { delay: null, required: true },
  );
  const file = (next: Filed) =>
    start(async () => {
      show(next);
      await ask.write(row.id, { title: title.trim() || row.title, ...next });
    });
  return (
    <div className="paper-fields">
      <input
        className="paper-name"
        aria-label="Name of the task"
        maxLength={200}
        value={title}
        disabled={!!off}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={flush}
        onKeyDown={(e) => {
          if (e.key === "Escape") cancel();
          if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <ProjectPick
          value={filed}
          home={row.project}
          none={row.unplaced ? "Which project?" : "No project"}
          disabled={!!off}
          onChange={file}
          className="paper-project"
        />
        <TagPick value={filed} disabled={!!off} onChange={file} />
      </div>
    </div>
  );
}

/** Which day open work goes on. Picking one is the last thing the card asks. */
function Days({
  row,
  ask,
  off,
}: {
  row: ViewRow;
  ask: Ask;
  off: string | null;
}) {
  const { today, deck } = ask;
  const tomorrow = addDaysToIsoDate(today, 1, "UTC");
  const to = row.to === today ? "today" : row.to;
  const other = to !== null && to !== "today" && to !== tomorrow;
  const day = (name: string, value: string | null) => (
    <button
      type="button"
      className="paper-choice"
      aria-pressed={to === value}
      disabled={!!off}
      title={off ?? undefined}
      onClick={(e) => {
        // The day it has already is kept, unlike an answer pressed again.
        if (to !== value) ask.answer(row, pressDay(row, value ?? row.to!));
        deck.next(row.id, e.detail === 0);
      }}
    >
      {name}
    </button>
  );
  return (
    <div role="group" aria-label="When to do it" className="paper-days">
      <b>When?</b>
      {day("Today", "today")}
      {day("Tomorrow", tomorrow)}
      <button
        type="button"
        className="paper-choice"
        aria-pressed={other}
        disabled={!!off}
        title={off ?? undefined}
        onClick={() => ask.open("date", row)}
      >
        {other ? dayCalled(to, today) : "Another day"}
      </button>
      {day(row.due ? "Keep its date" : "No date", null)}
    </div>
  );
}

/** A name for a reel's task that only has the hour it was shared: what the work on it is called. */
function NameIt({ row }: { row: ViewRow }) {
  const [saving, save] = useTransition();
  const { card, work } = row;
  if (!card?.unnamed || card.lock || !work) return null;
  return (
    <button
      type="button"
      className="paper-choice mt-2 flex max-w-full items-center gap-2"
      disabled={saving}
      onClick={(e) => {
        stayOnCard(e);
        save(async () => {
          await trySave(() => updateTaskDetail({ id: card.id, title: work }));
        });
      }}
    >
      <Pencil className="size-3.5 shrink-0" />
      <span className="truncate">Name it “{work}”</span>
    </button>
  );
}

/** A question that is open: the task or the work, one thing to say about it, and what each answer needs. */
function Asked({ row, ask }: { row: ViewRow; ask: Ask }) {
  const { deck, life, date, today } = ask;
  const [isWrong, setWrong] = useState(row.pick === "wrong");
  const choices = choicesOf(row, today);
  const busy = busyWith(row);
  const edit = busy ?? row.held;
  const why = edit ?? row.lock;
  const { proof } = toldBy(row.why);
  // The task under it says the same.
  const said = row.card && row.said.includes(row.card.title) ? "" : row.said;

  const pick =
    ({ gives, on }: Choice) =>
    (e: MouseEvent<HTMLButtonElement>) => {
      if (gives === "wrong") return setWrong(!isWrong);
      setWrong(false);
      if (typeof gives === "string") return ask.open(gives, row);
      // The answer it has, pressed again, is taken back.
      deck.answer(
        row.id,
        e,
        () => ask.answer(row, gives),
        on || asksMore(row, gives),
      );
    };

  return (
    <>
      <From row={row} date={date} today={today} />
      <div className="paper-told">
        {said && <p>{said}</p>}
        {row.gathers.length > 0 && (
          <ul className="paper-parts">
            {row.gathers.map((title, i) => (
              <li key={i}>{title}</li>
            ))}
          </ul>
        )}
      </div>
      {row.card && (
        <TaskTile
          card={row.card}
          life={life}
          done={row.card.done || row.pick === "done"}
        />
      )}
      <NameIt row={row} />
      {row.kind === "new" &&
        row.cards.map((c) => <TaskTile key={c.id} card={c} life={life} />)}
      <div className="paper-told">
        {proof && <p className="text-[13px] text-muted">{proof}</p>}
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
      </div>
      {row.maybe && (
        <div className="paper-aside">
          <b>Is it this one?</b>
          <TaskTile card={row.maybe} life={life} />
          <button
            type="button"
            className="paper-choice mt-2 flex items-center gap-2"
            disabled={!!busy}
            onClick={(e) => {
              stayOnCard(e);
              void ask.link(row, row.maybe!.id);
            }}
          >
            <Check className="size-3.5" />
            Yes, this one
          </button>
        </div>
      )}
      <h3 className="paper-asks">{questionOf(row)}</h3>
      {row.kind === "new" && <Fields row={row} ask={ask} off={edit} />}
      <div
        role="group"
        aria-label={`${questionOf(row)} ${row.title}`}
        className="paper-opts paper-answers"
      >
        {choices.map((c, n) => (
          <Answer
            key={c.name}
            look={c.look}
            name={c.name}
            about={c.line}
            letter={LETTERS[n]}
            likely={c.likely}
            on={c.gives === "wrong" ? isWrong || c.on : c.on && !isWrong}
            off={c.off}
            onPick={pick(c)}
          />
        ))}
      </div>
      {why && <p className="mt-2.5 text-[13px] text-muted">{why}</p>}
      <Unfold open={isWrong}>
        <div className="paper-aside">
          <b>What was it, then?</b>
          <div className="paper-answers" data-slim>
            <Answer
              look="find"
              name="Another task"
              off={busy}
              onPick={() => ask.open("link", row)}
            />
            <Answer
              look="new"
              name="A new task"
              off={busy}
              onPick={() => ask.open("work", row)}
            />
            <Answer
              look="out"
              name="Not a task"
              on={row.pick === "wrong"}
              off={busy}
              onPick={(e) =>
                deck.answer(
                  row.id,
                  e,
                  () => ask.answer(row, press(row, "wrong")),
                  row.pick === "wrong",
                )
              }
            />
          </div>
        </div>
      </Unfold>
      {offersDay(row) && !isWrong && <Days row={row} ask={ask} off={edit} />}
      {asksChecks(row) && !isWrong && (
        <div
          role="group"
          aria-label={`Checklist of ${row.title}`}
          className="mt-3.5"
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
      <div className={cn("paper-other", row.pick !== null && "mt-3")}>
        <Keys options={choices.length} />
        {row.pick !== null && !busy && (
          <button
            type="button"
            className="paper-go ml-auto flex items-center gap-2"
            onClick={(e) => deck.next(row.id, e.detail === 0)}
          >
            {ask.hasMore ? "Next" : "Keep it"}
            <ArrowRight className="size-4" />
          </button>
        )}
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
      {/* Afresh for another task: what was wrong with the last one is settled. */}
      <Asked key={row.taskId ?? "new"} row={row} ask={ask} />
    </Question>
  );
}
