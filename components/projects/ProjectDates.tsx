"use client";

import { useTransition } from "react";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { DateLine } from "@/components/ui/date-line";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { updateProjectDetail } from "@/lib/actions/projects";
import { formatDay, iso } from "@/lib/date";
import type { Project, Task } from "@/lib/schemas";
import { barOf, plural, projectSaid } from "@/lib/task-dates";
import { trySave } from "@/lib/try-save";
import { useSyncedDraft } from "@/lib/use-synced-draft";
import { cn } from "@/lib/utils";

/** The open tasks of a project that run past the day it is due. */
const overrun = (project: Project, tasks: Task[], today: string): number =>
  tasks.filter((t) => {
    if (t.projectId !== project.id || t.status === "done") return false;
    const last = barOf(t, today)?.last;
    return Boolean(project.due && last && last > project.due);
  }).length;

const isFinished = (project: Project, tasks: Task[]): boolean => {
  const own = tasks.filter((t) => t.projectId === project.id);
  return own.length > 0 && own.every((t) => t.status === "done");
};

function Said({ project, tasks }: { project: Project; tasks: Task[] }) {
  const today = iso(new Date(), useTimezone());
  const said = projectSaid(project, today, isFinished(project, tasks));
  const over = overrun(project, tasks, today);
  if (!said && !over) return null;
  return (
    <p className="m-0 mt-2 rounded-lg bg-surface2 px-2.5 py-1.5 text-[12px] text-muted">
      {said && (
        <b
          className={
            said.late ? "text-[color:var(--prio-high-ink)]" : "text-ink"
          }
        >
          {said.text}
        </b>
      )}
      {over > 0 && (
        <span className="text-[color:var(--prio-high-ink)]">
          {said && ", "}
          {plural(over, "task")} {over === 1 ? "ends" : "end"} after it
        </span>
      )}
    </p>
  );
}

/** When a project starts and when it is due. The owner sets them, everybody in it reads them. */
export function ProjectDates({
  project,
  tasks,
}: {
  project: Project;
  tasks: Task[];
}) {
  const timeZone = useTimezone();
  const [dates, setDates] = useSyncedDraft(
    { start: project.start ?? null, due: project.due ?? null },
    project.id,
  );
  const [, startTransition] = useTransition();
  const owner = !project.sharing || project.sharing.role === "owner";

  const set = (which: "start" | "due") => (value: string | null) => {
    setDates({ ...dates, [which]: value });
    startTransition(async () => {
      await trySave(
        () => updateProjectDetail({ id: project.id, [which]: value }),
        () => setDates(dates),
      );
    });
  };

  if (!owner) {
    if (!dates.start && !dates.due) return null;
    return (
      <>
        <dl className="m-0 grid grid-cols-[62px_1fr] gap-y-1 text-[12.5px]">
          {(["start", "due"] as const).map(
            (which) =>
              dates[which] && (
                <div key={which} className="contents">
                  <dt className="text-faint">
                    {which === "due" ? "Due date" : "Start"}
                  </dt>
                  <dd className="m-0 text-ink">
                    {formatDay(dates[which], timeZone)}
                  </dd>
                </div>
              ),
          )}
        </dl>
        <Said project={{ ...project, ...dates }} tasks={tasks} />
      </>
    );
  }
  return (
    <>
      <div className="flex flex-col gap-1">
        <DateLine label="Start" value={dates.start} onChange={set("start")} />
        <DateLine
          label="Due date"
          value={dates.due}
          onChange={set("due")}
          late={
            projectSaid(
              dates,
              iso(new Date(), timeZone),
              isFinished(project, tasks),
            )?.late
          }
        />
      </div>
      <Said project={{ ...project, ...dates }} tasks={tasks} />
    </>
  );
}

/** The same behind one button, for the line over a project's own page. */
export function ProjectDatesButton({
  project,
  tasks,
}: {
  project: Project;
  tasks: Task[];
}) {
  const timeZone = useTimezone();
  const today = iso(new Date(), timeZone);
  const { due, sharing } = project;
  if (!due && !project.start && sharing && sharing.role !== "owner")
    return null;
  const said = projectSaid(project, today, isFinished(project, tasks));
  const over = overrun(project, tasks, today);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="tool"
          title="When it starts and when it is due"
        >
          {due ? `Due ${formatDay(due, timeZone)}` : "Due date"}
          {over > 0 ? (
            <small className="bad">{over} past it</small>
          ) : (
            said && (
              <small className={cn(said.late && "bad")}>{said.text}</small>
            )
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[290px]">
        <ProjectDates project={project} tasks={tasks} />
      </PopoverContent>
    </Popover>
  );
}
