"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, X } from "@/components/icons";
import { buildMonthCells, MonthCells } from "@/components/shell/MonthCells";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { isReservedTagName } from "@/lib/omni-reserved";
import { barOf, datesSaid } from "@/lib/task-dates";
import { paint } from "@/lib/themes";
import type { MapTag, MapTask } from "./engine/types";

/** A small window beside something the engine drew, which React has no element of. */
function Beside({
  rect,
  onClose,
  label,
  align,
  className,
  children,
}: {
  rect: DOMRect;
  onClose: () => void;
  label: string;
  align: "center" | "end";
  className?: string;
  children: ReactNode;
}) {
  const anchor = useMemo(
    () => ({ current: { getBoundingClientRect: () => rect } }),
    [rect],
  );
  return (
    <Popover open onOpenChange={(open) => !open && onClose()}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        align={align}
        collisionPadding={10}
        aria-label={label}
        className={className}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

const ARROW =
  "flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-hover hover:text-ink";

/** A month, to give a day to what was dropped on "Pick a day". */
export function PickDay({
  rect,
  value,
  today,
  onPick,
  onClose,
}: {
  rect: DOMRect;
  value: string | null;
  today: string;
  onPick: (day: string | null) => void;
  onClose: () => void;
}) {
  const timeZone = useTimezone();
  const [y, m] = (value ?? today).split("-").map(Number);
  const [shown, setShown] = useState({ year: y, month: m - 1 });
  const { monthLabel, cells } = buildMonthCells(
    shown.year,
    shown.month,
    timeZone,
  );
  const shift = (by: number) => {
    const d = new Date(shown.year, shown.month + by, 1);
    setShown({ year: d.getFullYear(), month: d.getMonth() });
  };
  const pick = (day: string | null) => {
    onPick(day);
    onClose();
  };
  return (
    <Beside
      rect={rect}
      onClose={onClose}
      label="Pick a day"
      align="center"
      className="w-[268px] p-0"
    >
      <div className="flex items-center gap-1 border-b border-border2 px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-[13px] font-bold">
          {monthLabel}
        </span>
        <button
          type="button"
          onClick={() => shift(-1)}
          aria-label="Previous month"
          className={ARROW}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => shift(1)}
          aria-label="Next month"
          className={ARROW}
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
      <MonthCells cells={cells} selected={value} today={today} onPick={pick} />
      <button
        type="button"
        onClick={() => pick(null)}
        className="w-full border-t border-border2 py-2 text-[12px] font-semibold text-muted hover:bg-hover hover:text-ink"
      >
        No day
      </button>
    </Beside>
  );
}

/** One name to type, and what is wrong with it. */
function NameForm({
  label,
  max,
  button,
  wrongWith,
  onName,
}: {
  label: string;
  max: number;
  button: string;
  /** Why this can't be the name, or null. */
  wrongWith: (text: string) => string | null;
  onName: (text: string) => void;
}) {
  const [text, setText] = useState("");
  const wrong = text.trim() ? wrongWith(text) : null;
  const ready = text.trim() !== "" && !wrong;
  return (
    <>
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onName(text);
        }}
      >
        <Input
          autoFocus
          value={text}
          maxLength={max}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setText(e.target.value)}
          placeholder={label}
          aria-label={label}
          className="h-9 w-[210px]"
        />
        <button
          type="submit"
          disabled={!ready}
          className="h-9 cursor-pointer rounded-lg bg-primary px-3.5 text-[12.5px] font-bold text-background disabled:cursor-not-allowed disabled:opacity-50"
        >
          {button}
        </button>
      </form>
      {wrong && (
        <p
          role="alert"
          className="mt-1.5 px-1 text-[12px] text-[var(--prio-high-ink)]"
        >
          {wrong}
        </p>
      )}
    </>
  );
}

const TAG_MAX = 40;
const asTag = (text: string) =>
  text.trim().toLowerCase().replace(/^#+/, "").replace(/\s+/g, "-");

/** The name of a tag being made, for the cards let go on the well. Null: thought better of it. */
export function NameTag({
  rect,
  onName,
}: {
  rect: DOMRect;
  onName: (name: string | null) => void;
}) {
  return (
    <Beside
      rect={rect}
      onClose={() => onName(null)}
      label="Name of the tag"
      align="end"
      className="p-2"
    >
      <NameForm
        label="Name of the tag"
        max={TAG_MAX}
        button="Make it"
        wrongWith={(text) => {
          const name = asTag(text);
          if (!name) return "A name needs a letter or a number";
          return isReservedTagName(name)
            ? `The bar already uses the word "${name}"`
            : null;
        }}
        onName={(text) => onName(asTag(text))}
      />
    </Beside>
  );
}

const SMALL =
  "h-8 cursor-pointer rounded-lg bg-chip px-3 text-[12.5px] font-semibold text-ink hover:bg-hover disabled:cursor-default disabled:opacity-50";

/** What a click on a link asks: the other way round, or gone. */
export function LinkMenu({
  rect,
  before,
  then,
  onFlip,
  onCut,
  onClose,
}: {
  rect: DOMRect;
  before: string;
  then: string;
  onFlip: () => void;
  onCut: () => void;
  onClose: () => void;
}) {
  const does = (act: () => void) => () => {
    act();
    onClose();
  };
  return (
    <Beside
      rect={rect}
      onClose={onClose}
      label="This link"
      align="center"
      className="w-[290px] p-3"
    >
      <p className="m-0 text-[13px] leading-snug">
        <b>{then}</b> <span className="text-muted">comes after</span>{" "}
        <b>{before}</b>
      </p>
      <div className="mt-2.5 flex gap-1.5">
        <button type="button" className={SMALL} onClick={does(onFlip)}>
          Flip them
        </button>
        <button type="button" className={SMALL} onClick={does(onCut)}>
          Cut the link
        </button>
      </div>
    </Beside>
  );
}

/** The tasks on one side of this one, and a way to add another. */
function Linked({
  name,
  tasks,
  others,
  canEdit,
  onAdd,
  onCut,
}: {
  name: string;
  tasks: MapTask[];
  /** The ones that could be added. */
  others: MapTask[];
  canEdit: boolean;
  onAdd: (id: string) => void;
  onCut: (id: string) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const found = others
    .filter((t) => words.every((w) => t.title.toLowerCase().includes(w)))
    .slice(0, 30);
  if (!canEdit && !tasks.length) return null;
  return (
    <div className="mt-2.5">
      <div className="flex items-center">
        <h3 className="m-0 flex-1 text-[12px] font-semibold text-muted">
          {name}
        </h3>
        {canEdit && (
          <button
            type="button"
            aria-expanded={asking}
            onClick={() => setAsking(!asking)}
            className="h-6 cursor-pointer rounded-md px-2 text-[12px] font-semibold text-primary hover:bg-hover"
          >
            {asking ? "Close" : "Add"}
          </button>
        )}
      </div>
      {tasks.map((t) => (
        <div key={t.id} className="flex items-start gap-1 py-0.5">
          <span
            className={`min-w-0 flex-1 text-[13px] leading-snug ${t.status === "done" ? "text-faint line-through" : ""}`}
          >
            {t.title}
          </span>
          {canEdit && (
            <button
              type="button"
              aria-label={`Unlink ${t.title}`}
              title="Unlink"
              onClick={() => onCut(t.id)}
              className="flex h-5 w-5 flex-none cursor-pointer items-center justify-center rounded text-faint hover:bg-hover hover:text-ink"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      ))}
      {asking && (
        <>
          <Input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Find a task"
            aria-label={`Find a task: ${name}`}
            className="mt-1 h-8 w-full"
          />
          <div className="mt-1 max-h-[168px] overflow-y-auto">
            {found.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  onAdd(t.id);
                  setAsking(false);
                  setText("");
                }}
                className="block w-full cursor-pointer rounded-md px-2 py-1 text-left text-[12.5px] leading-snug hover:bg-hover"
              >
                {t.title}
              </button>
            ))}
            {!found.length && (
              <p className="m-0 px-2 py-1 text-[12.5px] text-faint">
                No task like that here
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** A task in small, beside its bar or its dot: what it is, when, what it hangs on, and what can be done with it. Nothing changes until one of its buttons is pressed. */
export function TaskCard({
  rect,
  task,
  tasks,
  tags,
  today,
  canEdit,
  engine,
  onOpen,
  onDay,
  onClose,
}: {
  rect: DOMRect;
  task: MapTask;
  tasks: MapTask[];
  tags: MapTag[];
  today: string;
  canEdit: boolean;
  engine: {
    join: (before: string, then: string) => void;
    cut: (before: string, then: string) => void;
    finish: (ids: string[]) => void;
    setStep: (id: string, status: MapTask["status"]) => void;
    setDay: (ids: string[], day: string | null) => void;
  };
  onOpen: () => void;
  onDay: (rect: DOMRect) => void;
  onClose: () => void;
}) {
  const { id, title, status, after, subs, subsDone } = task;
  const may = canEdit && !task.refused;
  const done = status === "done";
  const before = tasks.filter((t) => after.includes(t.id));
  const then = tasks.filter((t) => t.after.includes(id));
  const free = tasks.filter(
    (t) =>
      t.id !== id &&
      t.status !== "done" &&
      !after.includes(t.id) &&
      !t.after.includes(id),
  );
  const bar = barOf(task, today);
  const said = datesSaid(task, today);
  const mine = [...task.labels, ...task.rest].flatMap(
    (tag) => tags.find((t) => t.id === tag) ?? [],
  );
  const does = (act: () => void) => () => {
    act();
    onClose();
  };
  return (
    <Beside
      rect={rect}
      onClose={onClose}
      label={title}
      align="center"
      className="w-[340px] p-3.5"
    >
      <h2 className="m-0 text-[15px] font-bold leading-snug">{title}</h2>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted">
        {mine.map((tag) => (
          <span key={tag.id} className="inline-flex items-center gap-1.5">
            <i
              className="h-2 w-2 rounded-[2.5px]"
              style={{ background: paint(tag.color) }}
            />
            {tag.name}
          </span>
        ))}
        {subs > 0 && (
          <span>
            {subsDone} of {subs} steps
          </span>
        )}
      </div>
      <p className="mb-0 mt-2 text-[13px]">
        {bar ? daysOf(bar, today) : "No days yet"}
        {said && (
          <span
            className={`ml-2 ${said.late ? "text-[var(--prio-high-ink)]" : "text-muted"}`}
          >
            {said.lead}
            {said.rest && `, ${said.rest}`}
          </span>
        )}
      </p>
      {!done && (
        <>
          <Linked
            name="Comes after"
            tasks={before}
            others={free}
            canEdit={may}
            onAdd={(other) => engine.join(other, id)}
            onCut={(other) => engine.cut(other, id)}
          />
          <Linked
            name="Then comes"
            tasks={then}
            others={free}
            canEdit={canEdit}
            onAdd={(other) => engine.join(id, other)}
            onCut={(other) => engine.cut(id, other)}
          />
        </>
      )}
      <div className="mt-3.5 flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={does(onOpen)}
          className="h-8 cursor-pointer rounded-lg bg-primary px-3.5 text-[12.5px] font-bold text-background"
        >
          Open
        </button>
        {may && !done && (
          <>
            <button
              type="button"
              className={SMALL}
              onClick={(e) => {
                onDay(e.currentTarget.getBoundingClientRect());
                onClose();
              }}
            >
              {bar ? "Move to" : "Pick a day"}
            </button>
            <button
              type="button"
              className={SMALL}
              disabled={Boolean(task.locked)}
              onClick={does(() =>
                engine.setStep(id, status === "doing" ? "todo" : "doing"),
              )}
            >
              {status === "doing" ? "Pause" : "Start"}
            </button>
            <button
              type="button"
              className={SMALL}
              disabled={Boolean(task.locked)}
              onClick={does(() => engine.finish([id]))}
            >
              Mark done
            </button>
          </>
        )}
        {may && done && (
          <button
            type="button"
            className={SMALL}
            disabled={Boolean(task.locked)}
            onClick={does(() => engine.setStep(id, "todo"))}
          >
            Not done yet
          </button>
        )}
      </div>
    </Beside>
  );
}

const DAY = new Intl.DateTimeFormat("en", {
  ...{ weekday: "short", month: "short", day: "numeric", timeZone: "UTC" },
});
const dayName = (day: string, today: string) =>
  day === today ? "Today" : DAY.format(new Date(`${day}T12:00Z`));

/** From when to when, in words. */
function daysOf(
  { first, last, kind }: NonNullable<ReturnType<typeof barOf>>,
  today: string,
): string {
  const from = dayName(first, today);
  if (kind === "due") return `Due ${from.replace(/^To/, "to")}`;
  if (first === last) return from;
  return `${from} to ${dayName(last, today).replace(/^To/, "to")}`;
}

/** The tags of a project with a box to tick each. At most `max` of them, the first ticked goes when there is one too many. */
export function PickTags({
  title,
  about,
  tags,
  counts,
  picked,
  max,
  onPick,
  auto,
}: {
  title: string;
  about: string;
  tags: MapTag[];
  counts: ReadonlyMap<string, number>;
  picked: string[];
  max?: number;
  onPick: (ids: string[]) => void;
  /** What the button that picks none is called. */
  auto: string;
}) {
  const all = tags
    .filter((t) => counts.get(t.id) || picked.includes(t.id))
    .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0));
  const toggle = (id: string) => {
    if (picked.includes(id)) return onPick(picked.filter((o) => o !== id));
    const next = [...picked, id];
    onPick(max ? next.slice(-max) : next);
  };
  return (
    <>
      <div className="flex items-start gap-2 px-1">
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-[13.5px] font-bold">{title}</h2>
          <p className="m-0 mt-0.5 text-[12px] leading-snug text-muted">
            {about}
          </p>
        </div>
        <button
          type="button"
          aria-pressed={!picked.length}
          onClick={() => onPick([])}
          className={`h-7 flex-none cursor-pointer rounded-md px-2.5 text-[12px] font-semibold ${picked.length ? "bg-chip text-muted hover:text-ink" : "bg-primary text-background"}`}
        >
          {auto}
        </button>
      </div>
      <div className="mt-2 max-h-[min(380px,55vh)] overflow-y-auto">
        {all.map((tag) => {
          const on = picked.includes(tag.id);
          return (
            <label
              key={tag.id}
              className="flex h-8 cursor-pointer items-center gap-2.5 rounded-md px-2 text-[13px] hover:bg-hover"
            >
              <input
                type="checkbox"
                checked={on}
                onChange={() => toggle(tag.id)}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              <i
                className="h-2.5 w-2.5 flex-none rounded-[3px]"
                style={{ background: paint(tag.color) }}
              />
              <span className="min-w-0 flex-1 truncate">{tag.name}</span>
              <span className="font-mono text-[11px] text-faint">
                {counts.get(tag.id) ?? 0}
              </span>
            </label>
          );
        })}
        {!all.length && (
          <p className="m-0 px-2 py-1 text-[12.5px] text-faint">
            The tasks here have no tags yet
          </p>
        )}
      </div>
    </>
  );
}

/** The same list beside a circle that was clicked. */
export function PickCircles({
  rect,
  onClose,
  children,
}: {
  rect: DOMRect;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Beside
      rect={rect}
      onClose={onClose}
      label="Circles"
      align="center"
      className="w-[290px] p-2.5"
    >
      {children}
    </Beside>
  );
}
