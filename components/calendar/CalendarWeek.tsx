"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Task } from "@/lib/schemas";
import type { AgendaEntry } from "@/lib/linked-agenda";
import {
  CALENDAR_PRIO,
  calendarPrioBg,
} from "@/lib/calendar-tasks";
import { hoursOn } from "@/lib/task-dates";
import { lanes, placeInDay } from "@/lib/calendar-week";
import { formatTimeHM, parseTimeToMinutes } from "@/lib/date";
import { paint } from "@/lib/themes";
import { cn } from "@/lib/utils";

export type WeekDay = {
  ds: string;
  day: number;
  meetings: AgendaEntry[];
  tasks: Task[];
  habits: number;
};

const NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** How tall an hour is, in pixels. */
const HOUR = 46;
/** The hour at the top when the week opens, unless something is earlier. */
const OPENS_AT = 8;
/** How many lines a day gets above the hours. */
const TOP_ROWS = 3;

type Block = {
  id: string;
  title: string;
  time: string;
  start: number;
  end: number;
  color: string;
  ground: string;
  done: boolean;
};

/** What has a clock time, with its place in the day. */
function blocksOf(day: WeekDay): Block[] {
  const meetings = day.meetings.flatMap((m) => {
    const place = placeInDay(m.time, m.durationMins);
    return place
      ? {
          ...place,
          id: m.id,
          title: m.title,
          time: m.time,
          color: paint(m.color),
          ground: paint(m.color, 0.14),
          done: false,
        }
      : [];
  });
  const tasks = day.tasks.flatMap((t) => {
    const hours = hoursOn(t, day.ds);
    if (!hours) return [];
    const { from: time, to } = hours;
    const long = to ? parseTimeToMinutes(to) - parseTimeToMinutes(time) : 0;
    const place = placeInDay(time, long);
    const color = CALENDAR_PRIO[t.priority];
    return place
      ? {
          ...place,
          id: t.id,
          title: t.title,
          time,
          color,
          ground: calendarPrioBg(color),
          done: t.status === "done",
        }
      : [];
  });
  return [...meetings, ...tasks];
}

function TaskRow({ task }: { task: Task }) {
  const done = task.status === "done";
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-[11px] leading-snug">
      <span
        aria-hidden
        className="h-2.5 w-2.5 shrink-0 rounded-[3px] border-[1.5px]"
        style={
          done
            ? { background: "var(--habits)", borderColor: "transparent" }
            : { borderColor: CALENDAR_PRIO[task.priority] }
        }
      />
      <span
        className={cn(
          "min-w-0 truncate",
          done ? "text-faint line-through" : "text-ink",
        )}
      >
        {task.title}
      </span>
    </span>
  );
}

function DayHead({
  name,
  day,
  today,
  picked,
  onPick,
}: {
  name: string;
  day: WeekDay;
  today: boolean;
  picked: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={picked}
      aria-label={day.ds}
      className={cn(
        "flex w-full min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 max-lg:flex-wrap max-lg:gap-x-1 max-lg:gap-y-0",
        picked && "bg-primary/[0.14]",
      )}
    >
      <span className="font-mono text-[10px] text-faint2 max-lg:basis-full">{name}</span>
      <span
        className={cn(
          "flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1 text-[13px] font-bold",
          today ? "bg-primary text-background" : "text-ink",
        )}
      >
        {day.day}
      </span>
      {day.habits > 0 && (
        <span className="h-[5px] w-[5px] rounded-full bg-habits" />
      )}
    </button>
  );
}

/** The week with the hours of the day down the side. A click anywhere in a day opens it on the right. */
export function CalendarWeek({
  days,
  today,
  selected,
  onPick,
  timeZone,
}: {
  days: WeekDay[];
  today: string;
  selected: string;
  onPick: (day: string) => void;
  timeZone?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const blocks = days.map(blocksOf);
  const earliest = Math.min(
    OPENS_AT * 60,
    ...blocks.flat().map((b) => b.start),
  );
  const opensAt = (earliest / 60) * HOUR - 8;
  // The server cannot scroll, so it draws the hours moved up instead. The scroll takes over before the paint.
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => setScrolls(true), []);
  // Once: from then on it stays where it was scrolled to, whichever week it shows.
  useLayoutEffect(() => {
    if (scrolls && scroller.current) scroller.current.scrollTop = opensAt;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrolls]);
  // The time is read here and not while drawing, or the server and the browser would draw the line in two places.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const read = () =>
      setNow(parseTimeToMinutes(formatTimeHM(new Date(), timeZone)));
    read();
    const timer = window.setInterval(read, 60_000);
    return () => window.clearInterval(timer);
  }, [timeZone]);
  const cols = "grid grid-cols-[44px_repeat(7,minmax(0,1fr))]";
  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 pb-4 max-lg:px-3 max-md:hidden">
      <div className={cn(cols, "shrink-0 gap-x-1 pr-[10px]")}>
        <span />
        {days.map((d, i) => (
          <DayHead
            key={d.ds}
            name={NAMES[i]}
            day={d}
            today={d.ds === today}
            picked={d.ds === selected}
            onPick={() => onPick(d.ds)}
          />
        ))}
      </div>
      <div
        className={cn(
          cols,
          "shrink-0 gap-x-1 border-b border-border py-1.5 pr-[10px]",
        )}
      >
        <span className="pt-0.5 font-mono text-[9px] text-faint2">to do</span>
        {days.map((d) => {
          const allDay = d.meetings.filter((m) => !placeInDay(m.time, 0));
          const loose = d.tasks.filter((t) => !hoursOn(t, d.ds));
          const shownAllDay = allDay.slice(0, TOP_ROWS);
          const shown = loose.slice(0, TOP_ROWS - shownAllDay.length);
          const more =
            allDay.length + loose.length - shownAllDay.length - shown.length;
          return (
            <button
              key={d.ds}
              type="button"
              onClick={() => onPick(d.ds)}
              className="flex min-w-0 cursor-pointer flex-col gap-1 text-left"
            >
              {shownAllDay.map((m) => (
                <span
                  key={m.id}
                  className="block w-full truncate rounded border-l-2 px-1 text-[11px] font-medium leading-snug text-ink"
                  style={{
                    borderColor: paint(m.color),
                    background: paint(m.color, 0.14),
                  }}
                >
                  {m.title}
                </span>
              ))}
              {shown.map((t) => (
                <TaskRow key={t.id} task={t} />
              ))}
              {more > 0 && (
                <span className="font-mono text-[9px] text-faint">
                  +{more} more
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-y-auto [container-type:size] [scrollbar-gutter:stable]"
      >
        <div
          className={cn(cols, "relative gap-x-1")}
          style={{
            height: 24 * HOUR,
            // As far as the scroll will get: on a tall screen it stops at the end of the day.
            marginTop: scrolls
              ? undefined
              : `min(0px, max(${-opensAt}px, 100cqh - ${24 * HOUR}px))`,
          }}
        >
          <div className="relative">
            {Array.from({ length: 23 }, (_, h) => (
              <span
                key={h}
                className="absolute right-2 -translate-y-1/2 font-mono text-[9.5px] text-faint2"
                style={{ top: (h + 1) * HOUR }}
              >
                {String(h + 1).padStart(2, "0")}:00
              </span>
            ))}
          </div>
          {days.map((d, i) => (
            <div
              key={d.ds}
              onClick={() => onPick(d.ds)}
              className={cn(
                "relative cursor-pointer border-l border-border2",
                d.ds === selected && "bg-primary/[0.05]",
              )}
              style={{
                backgroundImage: `repeating-linear-gradient(to bottom, var(--border2) 0 1px, transparent 1px ${HOUR}px)`,
              }}
            >
              {lanes(blocks[i]).map(({ item: b, lane, of }) => (
                <div
                  key={b.id}
                  className="absolute overflow-hidden rounded-md border-l-[3px] px-1.5 py-1"
                  style={{
                    top: (b.start / 60) * HOUR + 1,
                    height: ((b.end - b.start) / 60) * HOUR - 2,
                    left: `calc(${(lane / of) * 100}% + 2px)`,
                    width: `calc(${100 / of}% - 4px)`,
                    borderColor: b.color,
                    background: `linear-gradient(${b.ground}, ${b.ground}), var(--surface)`,
                  }}
                >
                  <span
                    className={cn(
                      "block truncate text-[11px] font-semibold leading-tight",
                      b.done ? "text-faint line-through" : "text-ink",
                    )}
                  >
                    {b.title}
                  </span>
                  {b.end - b.start >= 60 && (
                    <span className="font-mono text-[9px] text-faint">
                      {b.time}
                    </span>
                  )}
                </div>
              ))}
              {d.ds === today && now !== null && (
                <span
                  aria-hidden
                  className="absolute inset-x-0 h-[2px] rounded-full"
                  style={{ top: (now / 60) * HOUR, background: "var(--tasks)" }}
                />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
