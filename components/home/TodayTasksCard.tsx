"use client";

import { useContentMotion } from "@/components/ui/use-content-motion";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import type { Project, Task, Tag } from "@/lib/schemas";
import { TaskList } from "@/components/tasks/TaskList";
import { CarryoverSection } from "@/components/tasks/CarryoverSection";
import { WidgetHeader } from "@/components/home/WidgetLink";
import { CaptureButton } from "@/components/shell/CaptureButton";
import { addDaysToIsoDate } from "@/lib/timezone";
import { addDays, iso } from "@/lib/date";
import { dateOf, isOn } from "@/lib/task-dates";
import { type LifeView } from "@/lib/life-area";
import { taskDetailHref, tasksListHref } from "@/lib/task-links";
import { sortTasksByPriority } from "@/lib/task-order";
import {
  dayTaskSummary,
  pendingTasks,
  type DayHabitSummary,
} from "@/lib/home-lists";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { cn } from "@/lib/utils";

/** Carryover window: overdue tasks older than this stop nagging here. */
const CARRYOVER_DAYS = 7;

type View = "today" | "pending" | "yesterday";

/**
 * The Home tasks card, in three views picked from its title.
 *
 * Today: what is due or worked on, with a day pager (‹ › + Today) to peek at other days,
 * and last week's unfinished carryover on the real today. Pending: what you
 * are on, then what you jotted down with no date (see lib/home-lists). It is
 * where Home opens when nothing is due, since an empty Today told you nothing.
 * Yesterday: what got done the day before, habits kept, and what is left.
 *
 * View and browsed day are plain state on purpose: a refresh lands back on
 * the view the day calls for.
 */
export function TodayTasksCard({
  allTasks,
  carryover,
  tags,
  lifeView,
  today: td,
  projects,
  allProjectIds,
  yesterday,
  yesterdayHabits,
}: {
  allTasks: Task[];
  carryover: Task[];
  tags: Tag[];
  lifeView: LifeView;
  today: string;
  projects: Project[];
  allProjectIds: string[];
  /** The day before `today`, in the account's time zone. */
  yesterday: string;
  /** Worked out on the server, so the habit entries never travel here. */
  yesterdayHabits: DayHabitSummary;
}) {
  const timeZone = useTimezone();
  const [day, setDay] = useState(td);
  const onToday = day === td;

  const stepDay = (delta: number) =>
    setDay((d) => addDaysToIsoDate(d, delta, timeZone));

  // Highest priority first: this is the "what should I do next" glance, so
  // the answer belongs at the top rather than wherever capture order put it.
  const dayTasks = sortTasksByPriority(
    allTasks.filter((t) => isOn(t, day)),
  );
  const done = dayTasks.filter((t) => t.status === "done").length;
  const pct = dayTasks.length ? Math.round((done / dayTasks.length) * 100) : 0;

  const carryoverCutoff = iso(
    addDays(-CARRYOVER_DAYS, new Date(), timeZone),
    timeZone,
  );
  const recentCarryover = sortTasksByPriority(
    carryover.filter((t) => (dateOf(t) ?? "") >= carryoverCutoff),
  );

  const pending = pendingTasks(allTasks, projects, allProjectIds);
  const summary = dayTaskSummary(allTasks, yesterday);

  const todayHasAnything =
    allTasks.some((t) => isOn(t, td)) ||
    recentCarryover.length > 0;
  const [view, setView] = useState<View>(
    todayHasAnything ? "today" : "pending",
  );

  const dayLabel = (d: string, compact = false) =>
    new Date(d + "T00:00").toLocaleDateString("en-US", {
      weekday: compact ? undefined : "short",
      month: "short",
      day: "numeric",
    });

  const tabs: { id: View; label: string }[] = [
    { id: "today", label: onToday ? "Today" : dayLabel(day) },
    { id: "pending", label: "Pending" },
    { id: "yesterday", label: "Yesterday" },
  ];

  const pagerButton =
    "flex h-6 w-6 max-lg:size-8 items-center justify-center rounded-md border border-border text-muted transition-colors hover:border-faint2 hover:text-ink";

  const content = useContentMotion(`${day}:${view}`);
  return (
    <section className="@container/tasks flex min-h-0 flex-col rounded-[13px] border border-border bg-surface px-[18px] py-[15px] max-xl:flex-none xl:min-h-[248px] xl:flex-[1.25]">
      <WidgetHeader accent="tasks">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="hidden h-2.5 w-2.5 shrink-0 rounded-[3px] bg-tasks @[410px]/tasks:block" />
          <select
            aria-label="Tasks on Home"
            className="h-9 min-w-0 truncate rounded-md border border-border bg-surface px-1 font-semibold @[410px]/tasks:hidden"
            value={view}
            onChange={(e) => setView(e.target.value as View)}
          >
            {tabs.map(({ id, label }) => (
              <option key={id} value={id}>
                {id === "today" && !onToday ? dayLabel(day, true) : label}
              </option>
            ))}
          </select>
          <div
            role="tablist"
            aria-label="Tasks on Home"
            className="hidden shrink-0 items-center gap-2.5 @[410px]/tasks:flex"
          >
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={view === t.id}
                onClick={() => setView(t.id)}
                className={cn(
                  "shrink-0 whitespace-nowrap rounded-md text-sm transition-colors",
                  view === t.id
                    ? "font-bold text-ink"
                    : "font-semibold text-faint hover:text-muted",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          {/* Never wraps: two lines here make the titlebar taller than
              every other panel's. On a narrow card the three words take the
              room, so the count and the bar wait until it is wide enough. */}
          {view === "today" && (
            <Link
              href={tasksListHref(lifeView, "today")}
              className="hidden shrink-0 whitespace-nowrap rounded px-0.5 font-mono text-[11px] text-faint transition-colors hover:text-ink @[440px]/tasks:inline"
            >
              {done} of {dayTasks.length} done
            </Link>
          )}
          {view === "pending" && (
            <span className="hidden shrink-0 whitespace-nowrap font-mono text-[11px] text-faint @[440px]/tasks:inline">
              {pending.length} open
            </span>
          )}
          {view === "yesterday" && (
            <span className="hidden truncate font-mono text-[11px] text-faint @[440px]/tasks:inline">
              {dayLabel(yesterday)}
            </span>
          )}
          {view === "today" && onToday && (
            <div className="ml-auto hidden h-1.5 max-w-[90px] flex-1 overflow-hidden rounded-full bg-border2 @[520px]/tasks:block">
              <div
                className="h-full bg-tasks transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <CaptureButton type="task" compact className="max-lg:size-8" />
          {view === "today" && !onToday && (
            <button
              type="button"
              onClick={() => setDay(td)}
              className="rounded-md border border-border px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted transition-colors hover:border-faint2 hover:text-ink"
            >
              Today
            </button>
          )}
          {view === "today" && (
            <>
              <button
                type="button"
                onClick={() => stepDay(-1)}
                aria-label="Previous day"
                className={pagerButton}
              >
                <ChevronLeft className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => stepDay(1)}
                aria-label="Next day"
                className={pagerButton}
              >
                <ChevronRight className="h-3 w-3" />
              </button>
            </>
          )}
        </div>
      </WidgetHeader>
      {/* Outside the scroller, on purpose. It hangs off the titlebar, so it
          has to stay hung off it while the list moves underneath. Inside, it
          scrolled away like a first row, and it was also held back from the
          right edge by the scrollbar gutter, which left the "straight sides
          continuing down from the bar" straight on one side only. */}
      {view === "today" && onToday && recentCarryover.length > 0 && (
        <CarryoverSection
          tasks={recentCarryover}
          variant="agenda"
          href={tasksListHref(lifeView, "today")}
          taskHref={(task) => taskDetailHref(task, lifeView, td)}
          className="mb-2 shrink-0"
        />
      )}
      {view === "yesterday" && (
        <div className="mb-2 grid shrink-0 grid-cols-3 gap-2">
          <Stat value={String(summary.done.length)} label="tasks done" />
          <Stat
            value={
              yesterdayHabits.due
                ? `${yesterdayHabits.kept} of ${yesterdayHabits.due}`
                : "None"
            }
            label="habits kept"
          />
          <Stat value={String(summary.leftOpen.length)} label="left open" />
        </div>
      )}
      <div ref={content} className="min-h-0 flex-1 max-lg:overflow-visible @container @max-[470px]:[&_.task-tag-full]:hidden @max-[470px]:[&_.task-tag-mini]:inline @max-[360px]:[&_.task-tag-mini]:!hidden @max-[470px]:[&_.task-subcount-inline]:hidden @max-[470px]:[&_.task-subcount-side]:inline @max-[470px]:[&_.task-time-chip]:hidden @max-[470px]:[&_.task-prio-text]:!hidden @max-[470px]:[&_.task-prio-icon]:!inline-flex sm:@max-[470px]:[&_.task-row]:!grid-cols-[18px_18px_minmax(0,1fr)_28px_44px] @[470px]:[&_.task-timer-cell]:justify-start xl:overflow-y-auto">
        {view === "today" &&
          (dayTasks.length ? (
            <TaskList
              tasks={dayTasks}
              tags={tags}
              linkTaskDetail
              lifeView={lifeView}
            />
          ) : (
            <Empty>
              {onToday ? "Nothing for today" : "Nothing on this day"}
            </Empty>
          ))}
        {view === "pending" &&
          (pending.length ? (
            <TaskList
              tasks={pending}
              tags={tags}
              linkTaskDetail
              lifeView={lifeView}
            />
          ) : (
            <Empty>
              Nothing pending. A task you add with no date and no project lands
              here.
            </Empty>
          ))}
        {view === "yesterday" && (
          <>
            <SubHead>Done</SubHead>
            {summary.done.length ? (
              <TaskList
                tasks={summary.done}
                tags={tags}
                linkTaskDetail
                lifeView={lifeView}
              />
            ) : (
              <Empty>Nothing was finished yesterday</Empty>
            )}
            {summary.leftOpen.length > 0 && (
              <>
                <SubHead>Left open</SubHead>
                <TaskList
                  tasks={summary.leftOpen}
                  tags={tags}
                  linkTaskDetail
                  lifeView={lifeView}
                />
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="min-w-0 rounded-[9px] border border-border2 px-2.5 py-1.5">
      <div className="truncate text-[17px] font-bold leading-tight">
        {value}
      </div>
      <div className="truncate font-mono text-[10px] text-faint">{label}</div>
    </div>
  );
}

function SubHead({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-1 mt-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2 first:mt-0">
      {children}
    </p>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-2 font-mono text-[11px] text-faint2">{children}</p>;
}
