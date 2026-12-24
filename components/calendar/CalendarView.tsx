"use client";

import { useContentMotion } from "@/components/ui/use-content-motion";
import { DeleteButton } from "@/components/ui/delete-button";
import { ALL_DAY_LABEL, isLinked, type AgendaEntry } from "@/lib/linked-agenda";
import { Link2 } from "@/components/icons";

import { useLayoutEffect, useMemo, useState } from "react";
import { useQueryState, parseAsInteger } from "nuqs";
import { Repeat } from "@/components/icons";
import type { AgendaItem, Task, HabitEntry } from "@/lib/schemas";
import { iso } from "@/lib/date";
import { deleteMeetingAction } from "@/lib/actions/agenda";
import { meetingsOnDay, meetingTimeRange } from "@/lib/meetings";
import { MeetingDialog } from "@/components/agenda/MeetingDialog";
import {
  MeetingBodyView,
  hasJoinAction,
} from "@/components/agenda/MeetingBodyView";
import { AddMeetingButton } from "@/components/agenda/AddMeetingButton";
import { useMeetingBodies } from "@/components/agenda/useMeetingBodies";
import {
  CALENDAR_PRIO,
  calendarMonth,
  calendarPrioBg,
  isHourPast,
  sortCalendarDayTasks,
} from "@/lib/calendar-tasks";
import { hoursOn, isOn } from "@/lib/task-dates";
import { TaskList } from "@/components/tasks/TaskList";
import type { Tag } from "@/lib/schemas";
import { Topbar } from "@/components/shell/Topbar";
import { useLifeView } from "@/components/shell/LifeAreaToggle";
import { cn } from "@/lib/utils";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import {
  meetingGone,
  removalKey,
  useRemoval,
} from "@/components/shell/RemovalProvider";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import { paint } from "@/lib/themes";
import {
  calendarWeek,
  calendarWeekCookie,
  monthsFrom,
  weeklyFromCookies,
} from "@/lib/calendar-week";
import { CalendarWeek } from "@/components/calendar/CalendarWeek";

const PRIO = CALENDAR_PRIO;
/** Where the choice was kept before the cookie. Read once, then taken off. */
const OLD_WEEK_KEY = "pumma:calendar-week";

type Props = {
  tasks: Task[];
  agenda: AgendaEntry[];
  /**
   * Invite bodies for the day the page rendered for, keyed by event id. The
   * rest arrive from useMeetingBodies as the user moves between days — see
   * that hook for why they do not travel with the page.
   */
  meetingBodies: Record<string, string>;
  /** Settings toggle: meeting ID and passcode under each meeting. */
  showMeetingCodes?: boolean;
  /** Calendars already mirrored in, and whether the offer has been made. */
  feedCount?: number;
  calendarLinkOffered?: boolean;
  /** Month or week, as this device's cookie had it when the page was drawn. */
  startsWeekly?: boolean;
  habitEntries: HabitEntry[];
  tags: Tag[];
  stats: { dayPct: number; habitsLabel: string; topStreak: number };
  birthDate?: string | null;
  lifeSpanYears?: number;
};

export function CalendarView({
  tasks,
  agenda,
  meetingBodies,
  showMeetingCodes = false,
  feedCount = 0,
  calendarLinkOffered = true,
  startsWeekly = false,
  habitEntries,
  tags,
  stats,
  birthDate = null,
  lifeSpanYears,
}: Props) {
  const [life] = useLifeView();
  const { gone, remove } = useRemoval();
  const timeZone = useTimezone();
  // Expand repeat rules so a weekly standup lands on every matching day.
  // Reads withBodies, defined below with the day it depends on: this is only
  // ever called from the JSX, by which point every const here is initialised.
  // Less any a delete has just taken off that day.
  const meetingsFor = (day: string) =>
    meetingsOnDay(withBodies, day)
      .filter((o) => !meetingGone(gone, o.item.id, day))
      .map((o) => o.item);
  // Removing from a day removes just that occurrence of a repeating meeting.
  // Gone from the day at once; the action redraws the page with its answer.
  const deleteMeeting = (id: string, date: string) => {
    remove(removalKey.meeting(id, date), () =>
      deleteMeetingAction({ id, scope: "occurrence", date }),
    );
  };
  const [editingMeeting, setEditingMeeting] = useState<AgendaItem | null>(null);
  const td = iso(new Date(), timeZone);
  const [offset, setOffset] = useQueryState(
    "month",
    parseAsInteger.withDefault(0),
  );
  const [selected, setSelected] = useQueryState("day", {
    defaultValue: td,
  });
  // Kept on this device. A phone draws the month whatever this says.
  const [weekly, setWeekly] = useState(startsWeekly);
  // A page Next kept from before a change still says the old one, so the cookie is read again before the paint.
  useLayoutEffect(() => {
    const saved = weeklyFromCookies(document.cookie);
    if (saved !== null) {
      setWeekly(saved);
      return;
    }
    try {
      if (window.localStorage.getItem(OLD_WEEK_KEY) !== "1") return;
      window.localStorage.removeItem(OLD_WEEK_KEY);
    } catch {
      return; // No storage (private mode), so nothing was kept there.
    }
    document.cookie = calendarWeekCookie(true);
    setWeekly(true);
  }, []);
  // The address can say anything, and a week around no day at all is an error screen.
  const week = calendarWeek(
    Number.isFinite(Date.parse(selected)) ? selected.slice(0, 10) : td,
  );
  const changeWeekly = (next: boolean) => {
    if (next === weekly) return;
    setWeekly(next);
    // The two never show different times: a week of the month on screen, or the month of the day picked.
    const shown = monthsFrom(td, selected);
    if (!next) void setOffset(shown);
    else if (shown !== offset) {
      void setSelected(calendarMonth(td, offset).days.find((d) => d.inM)!.ds);
    }
    document.cookie = calendarWeekCookie(next);
  };
  const move = (by: number) => {
    if (!weekly || !window.matchMedia("(min-width: 768px)").matches) {
      void setOffset(offset + by);
      return;
    }
    // The same weekday, a week away.
    const at = week.days.findIndex((d) => d.ds === selected);
    void setSelected(calendarWeek(week.days[0].ds, by).days[Math.max(0, at)].ds);
  };
  // Mirrored events arrive without their invite body. Put the bodies we have
  // back on the entries here, so everything below carries on reading m.notes
  // and none of it needs to know the field is loaded separately.
  const bodies = useMeetingBodies(meetingBodies, selected);
  const withBodies = useMemo(
    () =>
      agenda.map((m) =>
        bodies[m.id] === undefined ? m : { ...m, notes: bodies[m.id] },
      ),
    [agenda, bodies],
  );
  const monthMotion = useContentMotion(String(offset));
  const dayMotion = useContentMotion(selected);
  const { label: monthLabel, days } = calendarMonth(td, offset);
  const cells = days.map(({ ds, day, inM }) => {
    const dts = sortCalendarDayTasks(
      tasks.filter((t) => isOn(t, ds)),
      ds,
    );
    const meetings = meetingsFor(ds);
    // Cells fit ~3 rows: meetings first (max 2), tasks fill the rest.
    const shownMeetings = Math.min(2, meetings.length);
    const shownTasks = Math.min(dts.length, Math.max(0, 3 - shownMeetings));
    const overflow = meetings.length + dts.length - shownMeetings - shownTasks;
    const hc = habitEntries.filter((e) => e.date === ds).length;
    const isSel = ds === selected;
    const isTdy = ds === td;
    return {
      ds,
      day,
      inM,
      dts,
      meetings,
      shownMeetings,
      shownTasks,
      overflow,
      hc,
      isSel,
      isTdy,
    };
  });

  const selTasks = tasks.filter((t) => isOn(t, selected));
  const selLabel = new Date(selected + "T00:00").toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <>
      <Topbar
        title="Calendar"
        dayPct={stats.dayPct}
        habitsLabel={stats.habitsLabel}
        topStreak={stats.topStreak}
        birthDate={birthDate}
        lifeSpanYears={lifeSpanYears}
      />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden pb-6 max-md:overflow-y-auto animate-pumma-view md:flex-row md:max-lg:pb-0 lg:gap-[18px]">
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[14px] max-md:flex-none md:max-lg:overflow-y-auto border border-border bg-surface">
          <div className="flex items-center gap-3 px-5 py-4 max-lg:flex-wrap max-lg:gap-1.5 max-lg:px-3 max-lg:py-2">
            {/* The label grows and shrinks with the month name, so anything
                sitting immediately after it moves every time you navigate.
                A 190px min-width used to hide that by parking the controls
                far away; pinning them to the RIGHT fixes it properly, because
                that edge does not depend on how long "September" is. */}
            <h3 className="m-0 min-w-0 flex-1 truncate text-lg max-sm:text-[15px] font-extrabold tracking-tight md:max-lg:basis-full">
              {weekly && <span className="max-md:hidden">{week.label}</span>}
              <span className={cn(weekly && "md:hidden")}>{monthLabel}</span>
            </h3>
            <div className="flex shrink-0 rounded-lg border border-border2 p-0.5 max-md:hidden">
              {(["month", "week"] as const).map((v) => {
                const on = (v === "week") === weekly;
                return (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={on}
                    onClick={() => changeWeekly(v === "week")}
                    className={cn(
                      "cursor-pointer rounded-md px-2.5 py-1 text-[12px] font-semibold capitalize",
                      on ? "text-background" : "text-muted",
                    )}
                    style={on ? { background: "var(--ink)" } : undefined}
                  >
                    {v}
                  </button>
                );
              })}
            </div>
            <div className="flex shrink-0 gap-1">
              <button
                type="button"
                onClick={() => move(-1)}
                aria-label={weekly ? "Previous week" : "Previous month"}
                className="flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-border text-muted hover:border-faint2"
              >
                <ChevronLeft className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => move(1)}
                aria-label={weekly ? "Next week" : "Next month"}
                className="flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-border text-muted hover:border-faint2"
              >
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setOffset(0);
                setSelected(td);
              }}
              className="rounded-lg border border-border px-[11px] py-1.5 font-mono text-[11px] font-semibold text-muted"
            >
              Today
            </button>
            <div className="ml-auto flex items-center gap-3.5 max-sm:w-full max-sm:justify-center font-mono text-[10px] text-faint">
              <span className="flex items-center gap-1.5">
                <span
                  className="h-2.5 w-3 shrink-0 rounded-sm border-l-2 border-primary bg-primary/10"
                  aria-hidden
                />
                meeting
              </span>
              <span className="flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-[3px] border border-border"
                  aria-hidden
                />
                task
              </span>
              <span className="flex items-center gap-1">
                <span className="h-[5px] w-[5px] rounded-full bg-habits" />
                habit
              </span>
            </div>
          </div>
          {weekly && (
            <CalendarWeek
              days={week.days.map(({ ds, day }) => ({
                ds,
                day,
                meetings: meetingsFor(ds),
                tasks: sortCalendarDayTasks(
                  tasks.filter((t) => isOn(t, ds)),
                  ds,
                ),
                habits: habitEntries.filter((e) => e.date === ds).length,
              }))}
              today={td}
              selected={selected}
              onPick={(day) => void setSelected(day)}
              timeZone={timeZone}
            />
          )}
          <div className={cn("grid shrink-0 grid-cols-7 px-4 max-lg:px-3", weekly && "md:hidden")}>
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
              <div
                key={d}
                className="py-1.5 text-center font-mono text-[10px] text-faint2"
              >
                {d}
              </div>
            ))}
          </div>
          <div ref={monthMotion} className={cn("month-grid grid grid-cols-7 gap-[5px] px-4 pb-4 max-lg:shrink-0 max-lg:auto-rows-[42px] max-lg:gap-1 max-lg:px-3 max-lg:pb-3 lg:min-h-0 lg:flex-1 lg:grid-rows-[repeat(6,minmax(42px,1fr))] lg:overflow-y-auto", weekly && "md:hidden")}>
            {cells.map((c) => (
              <div
                key={c.ds}
                aria-label={c.ds}
                aria-pressed={c.isSel}
                role="button"
                tabIndex={0}
                onClick={() => setSelected(c.ds)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelected(c.ds);
                  }
                }}
                className={cn(
                  "month-cell flex min-h-0 cursor-pointer flex-col overflow-hidden rounded-lg border p-[6px_7px] max-lg:p-0.5 text-left transition-[background-color,border-color,box-shadow] duration-150",
                  // The selected day paints its OWN background and does not
                  // also ask for bg-surface. A global rule in globals.css
                  // sets .bg-surface with !important, so a cell carrying both
                  // kept the plain surface and the selection came down to one
                  // pixel of border, which is why it was hard to see.
                  c.isSel
                    ? "border-primary bg-primary/[0.14] ring-2 ring-inset ring-primary/45"
                    : cn(
                        "border-border2",
                        c.inM ? "bg-surface" : "bg-transparent",
                      ),

                )}
              >
                <div className="mb-0.5 flex items-center gap-1 max-lg:gap-0">
                  {/* Today wears a filled disc, at every size.
                      It used to be a coloured NUMBER on desktop and a ring
                      only below lg, so on a wide screen the one date everybody
                      looks for was a slightly different shade of text among
                      forty others. A filled disc reads before you focus on
                      it, and it survives the day also being selected, which a
                      second ring would not. */}
                  <span
                    className={cn(
                      "flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-[3px] text-xs",
                      c.isTdy
                        ? "bg-primary font-bold text-background"
                        : c.inM
                          ? "text-ink"
                          : "text-faint2",
                    )}
                  >
                    {c.day}
                  </span>
                  {c.hc > 0 && (
                    <span className="ml-auto h-[5px] w-[5px] rounded-full bg-habits" />
                  )}
                </div>
                <div className="cell-items flex flex-col gap-0.5 overflow-hidden max-lg:hidden">
                  {c.meetings.slice(0, c.shownMeetings).map((m) => (
                    <span
                      key={m.id}
                      className="flex min-w-0 items-center gap-1 truncate rounded border-l-2 px-1 py-px text-[9px]"
                      style={{
                        borderColor: paint(m.color),
                        background: paint(m.color, 0.1),
                      }}
                    >
                      <span className="shrink-0 font-mono text-[8px] text-faint2">
                        {m.time}
                      </span>
                      <span className="min-w-0 truncate font-medium text-ink">
                        {m.title}
                      </span>
                    </span>
                  ))}
                  {c.dts.slice(0, c.shownTasks).map((t) => {
                    const hours = hoursOn(t, c.ds);
                    if (hours) {
                      const past = isHourPast(
                        hours.to ?? hours.from,
                        c.ds,
                        new Date(),
                        timeZone,
                      );
                      const color = PRIO[t.priority];
                      return (
                        <span
                          key={t.id}
                          className="flex min-w-0 items-center gap-1 truncate rounded border-l-2 px-1 py-px text-[9px]"
                          style={{
                            borderColor: color,
                            background: calendarPrioBg(color),
                          }}
                        >
                          <span className="shrink-0 font-mono text-[8px] text-faint2">
                            {hours.from}
                          </span>
                          <span
                            className={cn(
                              "min-w-0 truncate font-medium",
                              past ? "text-faint line-through" : "text-ink",
                            )}
                          >
                            {t.title}
                          </span>
                        </span>
                      );
                    }
                    const done = t.status === "done";
                    return (
                      <span
                        key={t.id}
                        className="flex min-w-0 items-center gap-1 truncate text-[9px]"
                      >
                        <span
                          className={cn(
                            "h-2 w-2 shrink-0 rounded-[3px] border-[1.5px]",
                            done ? "border-none bg-habits" : "border-border",
                          )}
                          aria-hidden
                        />
                        <span
                          className={cn(
                            "min-w-0 truncate",
                            done ? "text-faint line-through" : "text-ink",
                          )}
                        >
                          {t.title}
                        </span>
                      </span>
                    );
                  })}
                  {c.overflow > 0 && (
                    <span className="font-mono text-[9px] text-faint">
                      +{c.overflow} more
                    </span>
                  )}
                </div>
                {/* Small cells have no room for text — one colored dot per
                    meeting/task, tap the day to read them in the panel. */}
                <div className="cell-markers mt-auto flex flex-wrap content-end items-center gap-[3px] pt-0.5 lg:hidden">
                  {[
                    ...c.meetings.map((m) => paint(m.color)),
                    ...c.dts.map((t) =>
                      t.status === "done"
                        ? "oklch(0.6 0.13 155 / 0.55)"
                        : PRIO[t.priority],
                    ),
                  ]
                    .slice(0, 4)
                    .map((col, i) => (
                      <span
                        key={i}
                        className="h-[5px] w-[5px] rounded-full"
                        style={{ background: col }}
                      />
                    ))}
                  {c.meetings.length + c.dts.length > 4 && (
                    <span className="font-mono text-[8px] leading-none text-faint">
                      +{c.meetings.length + c.dts.length - 4}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="flex shrink-0 flex-col overflow-hidden rounded-[14px] border border-border bg-surface max-lg:flex-none md:w-[300px]">
          <div className="flex items-start justify-between gap-2 border-b border-border2 px-[18px] py-4">
            <div className="min-w-0">
              <div className="mb-0.5 font-mono text-[10px] text-faint">
                SELECTED DAY
              </div>
              <h3 className="m-0 text-base font-bold">{selLabel}</h3>
            </div>
            <AddMeetingButton
              defaultDate={selected}
              lifeView={life}
              className="mt-0.5 shrink-0"
              feedCount={feedCount}
              linkOffered={calendarLinkOffered}
              />
          </div>
          <div ref={dayMotion} className="flex flex-1 flex-col gap-1 overflow-y-auto px-[18px] py-3.5 max-md:overflow-visible">
            {meetingsFor(selected).length > 0 && (
              <div className="mb-2 flex flex-col gap-0.5">
                {meetingsFor(selected).map((m) => (
                  <div
                    key={m.id}
                    className="group relative -mx-1 rounded-lg px-1 py-1"
                  >
                    <button
                      type="button"
                      // A mirrored event has nothing to edit: it belongs to
                      // another calendar and PUMMA only reads it.
                      onClick={() => !isLinked(m) && setEditingMeeting(m)}
                      className={cn(
                        "flex w-full gap-2 text-left",
                        isLinked(m) && "cursor-default",
                      )}
                    >
                      <span className="w-10 shrink-0 pt-px font-mono text-[11px] text-faint2">
                        {m.time}
                      </span>
                      <div
                        className="min-w-0 flex-1 border-l-2 pl-[11px]"
                        style={{ borderColor: paint(m.color) }}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="min-w-0 truncate text-[13px] font-semibold">
                            {m.title}
                          </span>
                          {m.recurrence && (
                            <Repeat
                              className="h-2.5 w-2.5 shrink-0 text-faint2"
                              aria-label="Repeats"
                            />
                          )}
                        </div>
                        <div className="text-[11px] text-faint">
                          {/* An all-day event has no clock time, and running
                              "all day" through a HH:MM formatter is where
                              "NaN:NaN to NaN:NaN" came from. */}
                          {m.time === ALL_DAY_LABEL
                            ? "All day"
                            : meetingTimeRange(m.time, m.durationMins)}
                        </div>
                      </div>
                    </button>
                    {/* Outside the button: a join link inside a button is a
                        link you cannot click.

                        The chain rides on the body's own action row so it
                        lines up with the join button rather than floating
                        against the middle of a row whose height depends on
                        how much invite there was. */}
                    <MeetingBodyView
                      notes={m.notes}
                      compact
                      showCodes={showMeetingCodes}
                      className="ml-[52px] mt-1.5"
                      trailing={
                        isLinked(m) && hasJoinAction(m.notes) ? (
                          // Beside the join button when there is one. Not a
                          // button itself: the only way to remove it is to
                          // stop reading the calendar it comes from, which
                          // lives in Settings.
                          <span
                            title={`From ${m.linkedTo}`}
                            className="flex h-6 w-6 items-center justify-center text-faint2"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                          </span>
                        ) : undefined
                      }
                    />
                    {/* No join button to sit beside, so it takes the middle of
                        the row, exactly where a delete would be. */}
                    {isLinked(m) && !hasJoinAction(m.notes) && (
                      <span
                        title={`From ${m.linkedTo}`}
                        className="absolute right-0 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center text-faint2"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                      </span>
                    )}
                    {!isLinked(m) && (
                      <DeleteButton
                        onClick={() => deleteMeeting(m.id, selected)}
                        label={`Delete meeting ${m.title}`}
                        revealOnHover
                        className="absolute right-0 top-1/2 -translate-y-1/2"
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
            {selTasks.length ? (
              <TaskList
                tasks={selTasks}
                tags={tags}
                variant="calendar"
                calendarDay={selected}
                linkTaskDetail
                lifeView={life}
              />
            ) : meetingsFor(selected).length === 0 ? (
              <div className="px-1 py-2 text-[13px] text-faint">
                Nothing scheduled. Add a meeting above or capture a task.
              </div>
            ) : null}
          </div>
        </div>
      </div>
      {editingMeeting && (
        <MeetingDialog
          open
          onOpenChange={(o) => !o && setEditingMeeting(null)}
          defaultDate={selected}
          lifeView={life}
          meeting={editingMeeting}
          occurrenceDate={selected}
        />
      )}
    </>
  );
}
