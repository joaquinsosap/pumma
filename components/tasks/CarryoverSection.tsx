"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "@/components/icons";
import type { Task, Tag } from "@/lib/schemas";
import { Taggable } from "@/components/tags/TagMenuProvider";
import { useStillUnderMenu } from "@/components/tags/CalmRows";
import { TaskList } from "@/components/tasks/TaskList";
import { PriorityChip } from "@/components/tasks/PriorityChip";
import type { SelectionController } from "@/lib/use-task-selection";
import { carryoverSpanLabel } from "@/lib/carryover";
import { iso } from "@/lib/date";
import { dateOf } from "@/lib/task-dates";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { removalKey, useRemoval } from "@/components/shell/RemovalProvider";
import { cn } from "@/lib/utils";

type Props = {
  tasks: Task[];
  variant?: "agenda" | "page";
  tags?: Tag[];
  href?: string;
  taskHref?: (task: Task) => string;
  className?: string;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  flat?: boolean;
  defaultOpen?: boolean;
  selection?: SelectionController;
};

export function CarryoverSection({
  tasks: given,
  variant = "page",
  tags = [],
  href,
  taskHref,
  className,
  selectedId,
  onSelect,
  flat = false,
  defaultOpen = true,
  selection,
}: Props) {
  const [open, setOpen] = useState(defaultOpen);
  // Less any a delete (the right-click menu, a bulk delete) has just taken off.
  const { gone } = useRemoval();
  const tasks = useStillUnderMenu(
    given.filter((t) => !gone.has(removalKey.task(t.id))),
  );
  const collapsible = variant === "agenda";
  const timeZone = useTimezone();
  const today = iso(new Date(), timeZone);

  if (!tasks.length) return null;

  const headerClass =
    "font-mono text-[10px] font-semibold tracking-wide text-tasks/80";

  // "2 unfinished" is a count with no weight to it. How far back the pile
  // reaches is the part that tells you whether to worry about it.
  const span = carryoverSpanLabel(
    tasks.map((t) => dateOf(t) ?? ""),
    today,
  );
  const aged = `${tasks.length} UNFINISHED${
    span ? ` FROM ${span.toUpperCase()}` : ""
  }`;
  // The tab hanging off the titlebar is deliberately narrow, and the word
  // CARRYOVER costs it a third of its line for something the ↩ and the
  // position already say. The full-width page variant keeps it.
  const headerLabel = collapsible ? `↩ ${aged}` : `↩ CARRYOVER · ${aged}`;

  const agendaList = (
    <div className="mt-1.5 flex flex-col gap-1">
      {tasks.map((t) => {
        const content = (
          <>
            <span className="h-[15px] w-[15px] shrink-0 rounded border-[1.6px] border-tasks/55" />
            <PriorityChip priority={t.priority} />
            <span className="min-w-0 truncate">{t.title}</span>
          </>
        );
        return (
          <Taggable
            key={t.id}
            entity="task"
            id={t.id}
            tagIds={t.tagIds}
            lifeArea={t.lifeArea}
            shared={t.shared}
            className="flex items-center gap-2 text-[12.5px]"
          >
            {taskHref ? (
              <Link
                href={taskHref(t)}
                className="flex min-w-0 flex-1 items-center gap-2 transition-colors hover:text-tasks"
              >
                {content}
              </Link>
            ) : (
              content
            )}
          </Taggable>
        );
      })}
    </div>
  );

  return (
    <section
      data-calm
      className={cn(
        "border border-dashed border-tasks/35 bg-tasks/[0.07] p-[9px_11px]",
        variant === "page" && "rounded-[13px] p-3",
        // Hung off the panel's titlebar rather than floating under it.
        //
        // Carryover is not a card that happens to sit near the top of the
        // list; it is the red bar's own overflow, yesterday's tasks still
        // attached to today. Drawn as a rounded box with air above it, it
        // read as the first item in the list, which is exactly what it is
        // not.
        //
        // So it meets the bar's underside with no gap and no top edge of its
        // own, and keeps its sides straight all the way down. Only the
        // bottom corners round off.
        //
        // Narrower than the bar, though, and narrower than the list below
        // it. That inset is the whole illusion: the bar runs edge to edge
        // and the tab hangs inside it, which is the relationship the
        // iPhone's island has with the top of the screen. Matched to the
        // bar's width it stopped being a thing hanging off an edge and went
        // back to being the top of the panel.
        //
        // Collapsed it is a tab; expanded it is the same shape, further
        // down.
        variant === "agenda" && "mx-2 -mt-3 rounded-b-[14px] border-t-0 px-2.5",
        className,
      )}
      style={
        variant === "page" && !flat
          ? { boxShadow: "2px 2px 0 var(--shadow)" }
          : undefined
      }
    >
      {collapsible ? (
        <div className="flex w-full items-center gap-2">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className={cn(
              "flex min-w-0 flex-1 items-center gap-1 text-left transition-colors hover:text-tasks",
              headerClass,
            )}
            aria-expanded={open}
          >
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 shrink-0 text-tasks/70 transition-transform duration-200",
                !open && "-rotate-90",
              )}
            />
            {/* Wraps rather than truncates. The tab is narrow on purpose and
                the label grows with the age of the pile, so sooner or later
                it will not fit on one line, and a label ending in "FROM
                YESTER…" has thrown away the only part worth reading. Two
                lines is a taller tab, which is still a tab. */}
            <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">
              {headerLabel}
            </span>
          </button>
          {href ? (
            <Link
              href={href}
              className="shrink-0 font-mono text-[9px] text-faint transition-colors hover:text-tasks"
            >
              all →
            </Link>
          ) : null}
        </div>
      ) : href ? (
        <Link
          href={href}
          className={cn(
            headerClass,
            "mb-1.5 block transition-colors hover:text-tasks",
          )}
        >
          {headerLabel}
        </Link>
      ) : (
        <p className={cn(headerClass, "m-0 mb-1.5")}>{headerLabel}</p>
      )}

      {variant === "agenda" ? (
        <div
          className={cn(
            "grid transition-[grid-template-rows] duration-300 ease-out",
            open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
          )}
        >
          <div className="overflow-hidden">
            {/* Four rows and half a fifth, so it reads as scrollable: a long pile pushed today's own tasks out of the card. */}
            <div className="max-h-[6.75rem] overflow-y-auto overscroll-contain">
              {agendaList}
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-2 overflow-hidden rounded-lg border border-tasks/20 bg-surface">
          <TaskList
            tasks={tasks}
            tags={tags}
            showDelete
            dueField="full"
            variant="page"
            selectedId={selectedId}
            onSelect={onSelect}
            selection={selection}
          />
        </div>
      )}
    </section>
  );
}
