"use client";

import { useTransition } from "react";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { DateLine } from "@/components/ui/date-line";
import { updateTaskDetail } from "@/lib/actions/tasks";
import { formatDay, iso } from "@/lib/date";
import type { Task } from "@/lib/schemas";
import {
  datesSaid,
  dayIn,
  daysApart,
  hourIn,
  isLate,
  planOf,
  setDate,
} from "@/lib/task-dates";
import { formatDuration, taskElapsedSec } from "@/lib/time";
import { trySave } from "@/lib/try-save";
import { useNow } from "@/components/tasks/TaskTimerProvider";
import { useSyncedDraft } from "@/lib/use-synced-draft";
import { cn } from "@/lib/utils";

type Which = "start" | "end" | "due";

const datesOf = (task: Task) => ({
  ...planOf(task),
  due: task.due,
  completedAt: task.completedAt,
});

/** When a task is worked on, when it is due, and what that comes to. */
export function TaskDates({
  task,
  status,
}: {
  task: Task;
  /** As the window shows it, which can be ahead of the server. */
  status: Task["status"];
}) {
  const timeZone = useTimezone();
  const today = iso(new Date(), timeZone);
  const [dates, setDates] = useSyncedDraft(datesOf(task), task.id);
  const [, startTransition] = useTransition();
  const now = useNow(Boolean(task.timerStartedAt));

  const save = (
    next: Partial<typeof dates>,
    patch: Omit<Parameters<typeof updateTaskDetail>[0], "id">,
  ) => {
    setDates({ ...dates, ...next });
    startTransition(async () => {
      await trySave(
        () => updateTaskDetail({ id: task.id, ...patch }),
        () => setDates(datesOf(task)),
      );
    });
  };
  // Only the part that changed goes out, so a window left open can't write back an old one.
  const set = (which: Which) => (value: string | null) => {
    const had = dates[which];
    const next = setDate(dates, which, value);
    if (!value) {
      const off = {
        due: { due: null },
        start: { startDate: null },
        end: { endDate: null },
      };
      return save(next, off[which]);
    }
    const day = dayIn(value)!;
    save(
      next,
      day !== dayIn(had)
        ? { [`${which}Date`]: day }
        : { [`${which}Time`]: hourIn(value) },
    );
  };

  const shown = { ...dates, status };
  const done = status === "done";
  const said = datesSaid(shown, today);
  const late = isLate(shown, today);
  const spent = task.shared?.owner ? 0 : taskElapsedSec(task, now);

  return (
    <section className="mb-4">
      <h4 className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2">
        Dates
      </h4>
      <div className="flex flex-col gap-1">
        <DateLine
          label={done ? "Started" : "Start"}
          value={dates.start}
          onChange={set("start")}
          withHour
          late={late && !dates.due && !dates.end}
        />
        {done && dates.completedAt ? (
          <DateLine
            label="Finished"
            value={dayIn(dates.completedAt)}
            max={today}
            clearable={false}
            onChange={(day) =>
              day && save({ completedAt: day }, { finishedDate: day })
            }
          />
        ) : (
          <DateLine
            label="End"
            value={dates.end}
            onChange={set("end")}
            withHour
            late={late && !dates.due}
          />
        )}
        <DateLine
          label="Due date"
          value={dates.due}
          onChange={set("due")}
          withHour
          late={late && Boolean(dates.due)}
        />
      </div>
      {said && (
        <p className="m-0 mt-2 rounded-lg bg-surface2 px-2.5 py-1.5 text-[12px] text-muted">
          <b
            className={cn(
              said.late ? "text-[color:var(--prio-high-ink)]" : "text-ink",
            )}
          >
            {said.lead}
          </b>
          {said.rest && `, ${said.rest}`}
        </p>
      )}
      <dl className="m-0 mt-2 grid grid-cols-[62px_1fr] gap-x-1.5 gap-y-0.5 text-[12px]">
        <dt className="text-faint">Created</dt>
        <dd className="m-0 text-ink">
          {formatDay(task.createdAt, timeZone)}
          {daysApart(task.createdAt, today) >= 300 &&
            `, ${task.createdAt.slice(0, 4)}`}
        </dd>
        {spent > 0 && (
          <>
            <dt className="text-faint">Clock</dt>
            <dd className="m-0 text-ink">{formatDuration(spent)}</dd>
          </>
        )}
      </dl>
    </section>
  );
}
