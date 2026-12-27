"use client";

import Link from "next/link";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import { Check } from "@/components/icons";
import type { Task, Tag } from "@/lib/schemas";
import {
  suppressRangeTextSelection,
  type SelectionController,
} from "@/lib/use-task-selection";
import { dueDatePart } from "@/lib/date";
import {
  toggleTask,
  updateTaskDetail,
  deleteTaskAction,
  undoDeleteTask,
} from "@/lib/actions/tasks";
import { trySave } from "@/lib/try-save";
import { Taggable } from "@/components/tags/TagMenuProvider";
import { useStillUnderMenu } from "@/components/tags/CalmRows";
import { TaskTimer } from "@/components/tasks/TaskTimer";
import { DeleteButton } from "@/components/ui/delete-button";
import { RangeIndicator } from "@/components/ui/range-indicator";
import { useDraggable } from "@dnd-kit/core";
import { PriorityChip } from "@/components/tasks/PriorityChip";
import { budgetForWidth, fitTagLine, ticketLead } from "@/lib/tag-line";
import { siteOf } from "@/lib/share/link";
import { ticketFromUrl } from "@/lib/ticket-link";
import { SiteChip } from "@/components/tasks/SiteChip";
import { TicketChip } from "@/components/tasks/TicketChip";
import { useSendToJira, useStatusLocks } from "@/components/tasks/JiraLinkProvider";
import { taskRefusal } from "@/lib/sharing/rules";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { TaskPriority } from "@/lib/types";
import { taskDetailHref } from "@/lib/task-links";
import type { LifeView } from "@/lib/life-area";
import { iso } from "@/lib/date";
import { dateOf, dayIn, hourIn, hoursOn } from "@/lib/task-dates";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { removalKey, useRemoval } from "@/components/shell/RemovalProvider";
import {
  CALENDAR_PRIO,
  calendarPrioBg,
  isHourPast,
  sortCalendarDayTasks,
} from "@/lib/calendar-tasks";
import { paint } from "@/lib/themes";

/**
 * The rail colour, as a value rather than a class.
 *
 * It used to be `border-l-<colour>` utilities, and they never rendered: the
 * row also carries `border-b border-border2`, which sets the border-color
 * SHORTHAND, and that paints all four sides after the longhand has had its
 * say. Every row on the page list drew its 3px rail in the default border
 * grey, priority and selection alike, which is most of why a selected row was
 * hard to pick out of a list.
 *
 * An inline style wins over both, and the colour is data anyway. These read
 * the same variables as the priority chip and the boxed glyph, so the rail
 * cannot drift from them again.
 */
const PRIO_RAIL: Record<TaskPriority, string> = {
  high: "var(--prio-high)",
  med: "var(--prio-med)",
  low: "color-mix(in oklab, var(--faint2) 40%, transparent)",
};

type Props = {
  tasks: Task[];
  tags: Tag[];
  showDelete?: boolean;
  dueField?: "short" | "full";
  linkRowsTo?: string;
  linkTaskDetail?: boolean;
  lifeView?: LifeView;
  variant?: "default" | "page" | "calendar";
  calendarDay?: string;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Let rows be dragged into another project group. Requires a DndContext. */
  draggableTasks?: boolean;
  /** Multi-select. Rows show a checkbox and honour ctrl/shift once wired. */
  selection?: SelectionController;
};

/**
 * Wraps a row so it can be picked up and dropped on a project group. Kept as
 * its own component because the hook has to run per row, and left out entirely
 * when dragging is off so lists that don't need it pay nothing.
 */
function DraggableRow({
  id,
  children,
}: {
  id: string;
  children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id,
    data: { type: "task" },
  });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "cursor-grab touch-manipulation active:cursor-grabbing",
        isDragging && "opacity-35",
      )}
      {...attributes}
      {...listeners}
    >
      {children}
    </div>
  );
}

const STATUS_STYLE = {
  todo: "border-border bg-surface2 text-faint",
  doing: "border-primary/40 bg-primary/10 text-primary",
  done: "border-habits/40 bg-habits/10 text-habits",
} as const;

function SubtaskProgress({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="mt-1 flex items-center gap-2">
      <div className="h-1 max-w-[100px] flex-1 overflow-hidden rounded-full bg-border2">
        <div
          className="h-full rounded-full bg-habits transition-[width] duration-200"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="shrink-0 font-mono text-[9px] tabular-nums text-faint2">
        {done}/{total}
      </span>
    </div>
  );
}

/**
 * The tags, on their own line under the title.
 *
 * They used to sit inline after the title, which meant a long title pushed
 * them off the row entirely — the common case, since titles are usually
 * longer than the space left over.
 *
 * The hash is faint and the name carries the tag's colour. Colouring the hash
 * too repeats the same signal once per tag, and at four tags that is four
 * coloured glyphs saying nothing the names do not already say.
 *
 * One line, never two. A task with six tags would otherwise be twice the
 * height of its neighbours, and a long list where some rows are double-height
 * reads as broken rather than as informative.
 *
 * The width is measured rather than assumed. Fixed per-layout budgets were
 * the first attempt and they were wrong: this same list renders with the
 * detail panel open, where the fixed grid tracks leave the title cell about
 * 73 pixels, and inside dashboard cards, and full width — a range no set of
 * tiers covers. One ResizeObserver per row sounded expensive until the
 * alternative turned out to be silently clipping the common case.
 */
function TagLine({
  tags,
  ticketUrl,
  sourceUrl,
  nested = false,
  column,
  seen,
  mine,
}: {
  tags: Tag[];
  /** The task's ticket link. Its chip leads the line and the tags fit after it. */
  ticketUrl?: string | null;
  /** The link of something shared from a phone, as the site it is on. */
  sourceUrl?: string | null;
  /** The row is itself a link, so the chip cannot be one. */
  nested?: boolean;
  /** The task's column and its ticket's status as last read: the chip marks them disagreeing. */
  column?: Task["status"];
  seen?: string | null;
  mine?: boolean | null;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [budget, setBudget] = useState<number | null>(null);
  const ticket = ticketFromUrl(ticketUrl);
  const site = siteOf(sourceUrl);
  // With nothing to show there is no line, and so nothing to measure yet.
  const hasLine = tags.length > 0 || Boolean(ticket) || Boolean(site);

  // Keyed on the line existing: a task that gains its first tag or its ticket
  // after it was drawn has no line at mount, and would never be measured.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setBudget(budgetForWidth(el.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasLine]);

  if (!hasLine) return null;

  // Before the first measurement there is no honest answer, so the line
  // renders empty at its full height rather than flashing every tag and
  // snapping back to two. One frame, and only on mount.
  const { shown, hidden } =
    budget === null
      ? { shown: [], hidden: 0 }
      : fitTagLine(
          tags,
          budget,
          (ticket ? ticketLead(ticket.label) : 0) + (site ? ticketLead(site) : 0),
        );

  return (
    <span
      ref={ref}
      className="mt-0.5 flex min-w-0 flex-nowrap items-center gap-2 overflow-hidden font-mono text-[11px] leading-[1.4]"
    >
      {ticket && (
        <TicketChip url={ticket.url} nested={nested} column={column} seen={seen} mine={mine} />
      )}
      <SiteChip url={sourceUrl} nested={nested} />
      {shown.map((tg) => (
        <span key={tg.id} className="shrink-0 whitespace-nowrap">
          <span className="text-faint2">#</span>
          <span style={{ color: paint(tg.color) }}>{tg.name}</span>
        </span>
      ))}
      {hidden > 0 && (
        <span
          className="shrink-0 text-faint2"
          title={tags
            .slice(shown.length)
            .map((tg) => `#${tg.name}`)
            .join(" ")}
        >
          +{hidden}
        </span>
      )}
    </span>
  );
}

export function TaskList({
  tasks,
  tags,
  showDelete = false,
  dueField = "short",
  linkRowsTo,
  linkTaskDetail = false,
  lifeView,
  variant = "default",
  calendarDay,
  selectedId,
  onSelect,
  draggableTasks = false,
  selection,
}: Props) {
  const router = useRouter();
  // Less any a delete elsewhere (the right-click menu, a bulk delete) has just taken off.
  const { gone } = useRemoval();
  const kept = useMemo(
    () =>
      gone.size ? tasks.filter((t) => !gone.has(removalKey.task(t.id))) : tasks,
    [tasks, gone],
  );
  // A change, not a copy of the list: when the list under it moves while a save is out (a filter, another save's page), the change is made again on the new one.
  const [optimistic, setOptimistic] = useOptimistic(
    kept,
    (list: Task[], change: (list: Task[]) => Task[]) => change(list),
  );
  const [, startTransition] = useTransition();

  const tagMap = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);
  const isPage = variant === "page";
  const isCalendar = variant === "calendar";
  const timeZone = useTimezone();
  const today = iso(new Date(), timeZone);
  const day = calendarDay ?? today;

  const listed = useStillUnderMenu(
    isCalendar ? sortCalendarDayTasks(optimistic, day) : optimistic,
  );
  const sendToJira = useSendToJira();
  const lockOf = useStatusLocks();

  const handleToggle = useCallback((shown: Task) => {
    const { id } = shown;
    // Somebody else's ticket, or somebody else's project: the line says which.
    const lock = lockOf(shown);
    if (lock) {
      toast(lock);
      return;
    }
    const done = shown.status !== "done";
    startTransition(async () => {
      setOptimistic((list) =>
        list.map((t) =>
          t.id === id ? { ...t, status: done ? "done" : "todo" } : t,
        ),
      );
      // The action's revalidatePath already re-renders the current route in the
      // same response, so no explicit router.refresh() round-trip is needed,
      // unless a row was opened meanwhile, which throws that response away.
      const res = await trySave(() => toggleTask(id, done));
      // A tick moves the task to done, or back to to do: its ticket follows.
      if (res?.ok) void sendToJira(shown, done ? "done" : "todo");
    });
  }, [lockOf, sendToJira, setOptimistic, startTransition]);

  const handlePrio = useCallback((shown: Task) => {
    const { id } = shown;
    const refused = taskRefusal(shown, "edit");
    if (refused) {
      toast(refused);
      return;
    }
    const PRIO_NEXT = { low: "med", med: "high", high: "low" } as const;
    const priority = PRIO_NEXT[shown.priority];
    startTransition(async () => {
      setOptimistic((list) =>
        list.map((t) => (t.id === id ? { ...t, priority } : t)),
      );
      await trySave(() => updateTaskDetail({ id, priority }));
    });
  }, [setOptimistic, startTransition]);

  const handleDelete = useCallback((id: string) => {
    startTransition(async () => {
      setOptimistic((list) => list.filter((t) => t.id !== id));
      const res = await trySave(() => deleteTaskAction(id));
      if (res?.ok) {
        const snapshot = res.undo && JSON.stringify(res.undo.snapshot);
        toast.success("Task deleted", {
          action: snapshot
            ? {
                label: "UNDO",
                onClick: async () => {
                  const undone = await trySave(() => undoDeleteTask(snapshot));
                  if (undone) router.refresh();
                },
              }
            : undefined,
        });
      }
      // deleteTaskAction revalidates the route; no extra refresh needed.
    });
  }, [router, setOptimistic, startTransition]);

  // ---------------------------------------------------------------------
  // The shift-range marker.
  //
  // Holding shift over a list is a question — "from where I clicked, to
  // here?" — and until now the list answered it only after you committed.
  // The tour teaches the gesture with a drawn range; the real list owes you
  // the same picture, using the same component so the two cannot drift.
  //
  // Rows are found by delegation rather than by threading a ref through
  // Taggable: the container already sees every mouseover, and `.task-row` is
  // the class the rows already carry. Nothing else needed a prop.
  const listRef = useRef<HTMLDivElement>(null);
  const [shiftHeld, setShiftHeld] = useState(false);
  const pointerRow = useRef<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [rangeSpan, setRangeSpan] = useState<{
    top: number;
    span: number;
    direction: "down" | "up";
  } | null>(null);

  const rangeAnchor = selection?.anchor ?? null;

  useEffect(() => {
    if (!selection) return;
    const down = (e: KeyboardEvent) => {
      if (e.key === "Shift") {
        setHoverId(pointerRow.current);
        setShiftHeld(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Shift") setShiftHeld(false);
    };
    // A window that loses focus mid-hold never delivers the keyup, which
    // would leave the marker painted over the list until the next shift.
    const blur = () => setShiftHeld(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [selection]);

  // Measured, not calculated: real rows are not a fixed height the way the
  // tour's are (tags wrap, the page and calendar variants differ), so the
  // only honest source for where the two ends sit is the rows themselves.
  // The order as text: the list is a new array on every draw while a save is out, and an effect that sets state on each new array never stops.
  const order = shiftHeld ? listed.map((t) => t.id).join(" ") : "";
  useEffect(() => {
    const root = listRef.current;
    if (!root || !shiftHeld || !hoverId || !rangeAnchor || hoverId === rangeAnchor) {
      setRangeSpan(null);
      return;
    }
    const ids = order.split(" ");
    const from = ids.indexOf(rangeAnchor);
    const to = ids.indexOf(hoverId);
    if (from < 0 || to < 0) {
      setRangeSpan(null);
      return;
    }
    const rows = root.querySelectorAll<HTMLElement>(".task-row");
    const a = rows[from];
    const b = rows[to];
    if (!a || !b) {
      setRangeSpan(null);
      return;
    }
    const base = root.getBoundingClientRect();
    const ac = a.getBoundingClientRect();
    const bc = b.getBoundingClientRect();
    const aMid = ac.top + ac.height / 2 - base.top;
    const bMid = bc.top + bc.height / 2 - base.top;
    // The box always spans the two rows; which END carries the head is what
    // `direction` decides, so an upward range points back at the pointer
    // rather than at the anchor.
    setRangeSpan({
      top: Math.min(aMid, bMid),
      span: Math.abs(bMid - aMid),
      direction: to < from ? "up" : "down",
    });
  // `tasks` too: a retitled row changes height without changing the order.
  }, [shiftHeld, hoverId, rangeAnchor, order, tasks]);

  const ids = selection?.active ? selection.ids : undefined;
  const positions = useMemo(
    () => new Map(ids?.map((id, i) => [id, i + 1])),
    [ids],
  );
  const showRange = Boolean(selection) && shiftHeld && rangeSpan !== null;

  /**
   * The rows a shift-click would take, tinted before it is taken.
   *
   * The arrow alone said "these two ends"; it did not say what happens to
   * everything between them, which is the actual question. The tour shows the
   * whole run lighting up and that is why the tour reads better — so the real
   * list does the same, in a lighter key than a committed selection so the
   * two are never confused.
   */
  const previewIds = (() => {
    if (!selection || !shiftHeld || !hoverId || !rangeAnchor) return null;
    const ids = listed.map((t) => t.id);
    const a = ids.indexOf(rangeAnchor);
    const b = ids.indexOf(hoverId);
    if (a < 0 || b < 0 || a === b) return null;
    return new Set(ids.slice(Math.min(a, b), Math.max(a, b) + 1));
  })();

  return (
    <div
      // The page list has no gap: its rows carry `border-b border-border2`, so
      // a gap on top of that drew a hairline AND a 4px white band between
      // every pair of rows. Flush rows let the separator be the separator, and
      // let a run of selected rows read as one block instead of stripes.
      // The calendar keeps its gap; those rows are cards, not a table.
      ref={listRef}
      className={cn(
        "relative flex flex-col",
        isPage ? "" : isCalendar ? "gap-1" : "gap-px",
      )}
      // Capture, so it lands before any row's own handler and covers the
      // whole list including whatever child the click actually hit.
      onMouseDownCapture={selection ? suppressRangeTextSelection : undefined}
      onMouseOver={
        selection
          ? (e) => {
              // Remember the row even before Shift goes down. Ordinary
              // pointer movement never needs to redraw the list.
              const row = (e.target as HTMLElement).closest<HTMLElement>(".task-row");
              if (!row) return;
              pointerRow.current = row.dataset.taskId ?? null;
              if (shiftHeld) setHoverId(pointerRow.current);
            }
          : undefined
      }
      onMouseLeave={selection ? () => {
        pointerRow.current = null;
        if (shiftHeld) setHoverId(null);
      } : undefined}
    >
      {showRange && rangeSpan && (
        <RangeIndicator
          span={rangeSpan.span}
          direction={rangeSpan.direction}
          className="absolute left-1/2 z-20 -translate-x-1/2"
          // Positioned from the anchor row's centre; the component insets
          // both ends itself so neither cap touches a row's text.
          style={{ top: rangeSpan.top }}
        />
      )}
      {listed.map((t, rowIndex) => {
        const done = t.status === "done";
        const hours = isCalendar ? hoursOn(t, day) : null;
        if (hours) {
          const past = isHourPast(
            hours.to ?? hours.from,
            day,
            new Date(),
            timeZone,
          );
          const color = CALENDAR_PRIO[t.priority];
          const detailHref =
            linkTaskDetail && lifeView
              ? taskDetailHref(t, lifeView, today)
              : null;
          return (
            <Taggable
              key={t.id}
              entity="task"
              id={t.id}
              tagIds={t.tagIds}
              lifeArea={t.lifeArea}
              shared={t.shared}
              className="flex gap-2 rounded-lg px-1 py-1.5 hover:bg-surface2"
            >
              <span className="w-10 shrink-0 pt-px font-mono text-[11px] tabular-nums text-faint2">
                {hours.from}
              </span>
              <div
                className="min-w-0 flex-1 rounded-r-md border-l-2 py-0.5 pl-2"
                style={{
                  borderColor: color,
                  background: calendarPrioBg(color),
                }}
              >
                {detailHref ? (
                  <Link
                    href={detailHref}
                    className={cn(
                      "block min-w-0 truncate text-[13px] font-medium hover:underline",
                      past ? "text-faint line-through" : "text-ink",
                    )}
                  >
                    {t.title}
                  </Link>
                ) : (
                  <span
                    className={cn(
                      "block truncate text-[13px] font-medium",
                      past ? "text-faint line-through" : "text-ink",
                    )}
                  >
                    {t.title}
                  </span>
                )}
              </div>
            </Taggable>
          );
        }

        if (isCalendar) {
          const detailHref =
            linkTaskDetail && lifeView
              ? taskDetailHref(t, lifeView, today)
              : null;
          return (
            <Taggable
              key={t.id}
              entity="task"
              id={t.id}
              tagIds={t.tagIds}
              lifeArea={t.lifeArea}
              shared={t.shared}
              className="flex items-center gap-2.5 rounded-lg px-1.5 py-2 hover:bg-surface2"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggle(t);
                }}
                // Somebody else's ticket: greyed, and a click says why instead of ticking.
                aria-disabled={lockOf(t) ? true : undefined}
                title={lockOf(t) ?? undefined}
                className={cn(
                  "flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-[5px] border-[1.8px]",
                  done
                    ? "border-none bg-habits"
                    : "border-border bg-transparent",
                  lockOf(t) && "cursor-not-allowed opacity-40",
                )}
              >
                {done && (
                  <Check
                    className="h-[11px] w-[11px] animate-pumma-pop text-white"
                    strokeWidth={3.2}
                  />
                )}
              </button>
              <PriorityChip
                priority={t.priority}
                onCycle={() => handlePrio(t)}
                dimmed={done}
              />
              {detailHref ? (
                <Link
                  href={detailHref}
                  className={cn(
                    "min-w-0 flex-1 truncate text-[13px] hover:underline",
                    done ? "text-faint2 line-through" : "text-ink",
                  )}
                >
                  {t.title}
                </Link>
              ) : (
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate text-[13px]",
                    done ? "text-faint2 line-through" : "text-ink",
                  )}
                >
                  {t.title}
                </span>
              )}
            </Taggable>
          );
        }

        return (
          <TaskRow
            key={t.id}
            t={t}
            tagMap={tagMap}
            selected={selectedId === t.id}
            pickedAt={positions.get(t.id) ?? 0}
            nextPicked={positions.has(listed[rowIndex + 1]?.id)}
            inRange={Boolean(previewIds?.has(t.id)) && !positions.has(t.id)}
            ids={ids}
            onRowClick={selection?.onRowClick}
            toggle={selection?.toggle}
            selectThrough={selection?.selectThrough}
            isPage={isPage}
            showDelete={showDelete}
            dueField={dueField}
            draggableTasks={draggableTasks}
            rowHref={linkTaskDetail && lifeView ? taskDetailHref(t, lifeView, today) : linkRowsTo}
            onSelect={onSelect}
            lock={lockOf(t)}
            handleToggle={handleToggle}
            handlePrio={handlePrio}
            handleDelete={handleDelete}
          />
        );
      })}
    </div>
  );
}

// Pass the state painted by this row, not the changing selection anchor.
// Opening a task should update just the old row, the new one and the editor.
type RowProps = Pick<Props, "showDelete" | "dueField" | "draggableTasks" | "onSelect">
  & Partial<Pick<SelectionController, "ids" | "onRowClick" | "toggle" | "selectThrough">>
  & {
    t: Task;
    tagMap: Map<string, Tag>;
    selected: boolean;
    pickedAt: number;
    nextPicked: boolean;
    inRange: boolean;
    isPage: boolean;
    rowHref?: string;
    lock: string | null;
    handleToggle: (task: Task) => void;
    handlePrio: (task: Task) => void;
    handleDelete: (id: string) => void;
  };

const TaskRow = memo(function TaskRow({
  t, tagMap, selected, pickedAt, nextPicked, inRange,
  ids, onRowClick, toggle, selectThrough, isPage, showDelete,
  dueField, draggableTasks, rowHref, onSelect, lock,
  handleToggle, handlePrio, handleDelete,
}: RowProps) {
  const compact = isPage && Boolean(onSelect);
  const done = t.status === "done";
  const taskTags = t.tagIds
    .map((id) => tagMap.get(id))
    .filter(Boolean) as Tag[];
  const date = dateOf(t);
  const day = dueDatePart(dayIn(date));
  const hour = hourIn(date);
  const due =
    dueField === "full" ? [day, hour].filter(Boolean).join(" ") : (hour ?? day);

  const picked = pickedAt > 0;
  const subtaskDone = t.subtasks.filter((s) => s.done).length;
  const subtaskTotal = t.subtasks.length;

  const titleClass = cn(
    compact ? "text-[15px] font-semibold leading-snug" : "text-sm",
    "truncate",
    done ? "text-faint2 line-through" : "text-ink",
  );

  // The rail is always 3px and always coloured by something; only which
  // thing changes. Selection outranks "doing" outranks priority, and the
  // colour goes on as a style so the border-color shorthand cannot eat
  // it (see PRIO_RAIL).
  // In the run a shift-click would take, but not taken yet. Lighter
  // than `picked` on purpose: a proposal and a commitment must not look
  // the same.
  // Page rows paint this inline, and an inline value beats the class,
  // so the pending range has to be answered here too or the rail keeps
  // its priority colour while the row behind it is tinted.
  const railColor = picked
    ? "var(--primary)"
    : inRange
      ? "color-mix(in oklab, var(--primary) 50%, transparent)"
      : selected
        ? "var(--tasks)"
        : t.status === "doing"
          ? "var(--primary)"
          : PRIO_RAIL[t.priority];
  const accentBorder = isPage ? "border-l-[3px]" : "";

  // Spotlight selection: while anything is selected, the rows NOT in the
  // selection step back — dimmed and desaturated — and the selected ones
  // keep full colour plus the primary wash. The signal is the contrast
  // of the whole list, not a mark to hunt for on each row. One opacity
  // for both themes: a per-theme value needed the `dark` variant, which
  // is scoped to a data attribute here and did not behave as written,
  // and 0.40 against 0.45 is a difference nobody can see.
  const dimmed = Boolean(ids) && !picked;
  // A run of selected rows should read as one block. The hairline that
  // separates rows is right for a table and wrong through the middle of
  // a wash, so it goes away between two picked neighbours and comes back
  // at the ends of the run.
  const seamBelow = picked && nextPicked;

  const rowClass = cn(
    // filter belongs in this list: the spotlight dims with opacity AND
    // saturate together, and naming only opacity left the desaturation
    // snapping on the first frame while the fade still had 150ms to run.
    "task-row group grid items-center transition-[opacity,background-color,filter] duration-150",
    compact
      ? cn(
          "cursor-pointer gap-x-2.5 border-b px-3 py-2 last:border-b-0 max-sm:gap-x-1.5 max-sm:px-2",
          showDelete
            ? "grid-cols-[20px_34px_minmax(0,1fr)_72px_28px] max-sm:grid-cols-[20px_18px_minmax(0,1fr)_46px_24px]"
            : "grid-cols-[20px_34px_minmax(0,1fr)_72px] max-sm:grid-cols-[20px_18px_minmax(0,1fr)_46px]",
          picked
            ? "border-l-[3px] bg-primary/[0.16]"
            : inRange
              ? "border-l-[3px] border-l-primary/50 bg-primary/[0.07]"
              : selected
                ? "border-l-[3px] bg-tasks/[0.12] ring-1 ring-inset ring-tasks/35"
                : cn("hover:bg-hover", accentBorder),
          dimmed && "opacity-45 saturate-50",
        )
      : cn(
          "gap-x-[11px]",
          isPage
            ? "border-b border-border2 px-4 py-2.5 last:border-b-0 hover:bg-hover"
            : "rounded-lg px-1.5 py-1 transition-colors duration-150 hover:bg-hover",
          showDelete
            ? "grid-cols-[18px_34px_minmax(0,1fr)_92px_52px_16px] max-sm:grid-cols-[18px_18px_minmax(0,1fr)_0px_44px_16px]"
            : "grid-cols-[18px_34px_minmax(0,1fr)_92px_52px] max-sm:grid-cols-[18px_18px_minmax(0,1fr)_0px_44px]",
          isPage && t.status === "doing" && "bg-primary/[0.03]",
          picked && "border-l-[3px] bg-primary/[0.16]",
          inRange && "border-l-[3px] border-l-primary/50 bg-primary/[0.07]",
          !picked &&
            !inRange &&
            selected &&
            "border-l-[3px] bg-tasks/[0.12] ring-1 ring-inset ring-tasks/35",
          !picked && !inRange && !selected && accentBorder,
          dimmed && "opacity-45 saturate-50",
        ),
  );

  const openDetail = () => onSelect?.(t.id);

  // ctrl/cmd and shift are selection gestures; anything else is the
  // ordinary click that opens the task — until a selection is live.
  // Then a plain click toggles membership instead, the way a mail
  // client's list works once something is checked: the list is in
  // "holding things" mode, and Escape or emptying the selection is the
  // way out. Without this, the only route into the selection was a
  // modifier key, which a phone does not have.
  const handleRowClick = (e: React.MouseEvent) => {
    if (
      ids &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.shiftKey
    ) {
      toggle?.(t.id);
      return;
    }
    if (onRowClick?.(t.id, e)) {
      // Stop the browser turning a shift-click into a text selection
      // across half the list.
      window.getSelection?.()?.removeAllRanges();
      return;
    }
    openDetail();
  };

  const row = (
    <Taggable
      key={draggableTasks ? undefined : t.id}
      entity="task"
      id={t.id}
      tagIds={t.tagIds}
      lifeArea={t.lifeArea}
      shared={t.shared}
      className={rowClass}
      style={
        isPage
          ? {
              borderLeftColor: railColor,
              // Inside a run of picked rows the divider is tinted with
              // the selection colour rather than removed. Removing it
              // was wrong: select the whole list and every divider
              // vanishes, which is exactly the "they feel joined" look.
              // Tinting keeps each row its own row while still reading
              // as one block. Inline because `.border-border2` sets
              // border-color !important and flattens any value.
              borderBottomColor: seamBelow
                ? "color-mix(in oklab, var(--primary) 30%, transparent)"
                : "var(--row-divider)",
            }
          : undefined
      }
      onClick={compact || onRowClick ? handleRowClick : undefined}
      selection={
        onRowClick
          ? {
              selected: picked,
              active: Boolean(ids),
              ids: ids ?? [],
              onToggle: () => toggle?.(t.id),
              onThrough: () => selectThrough?.(t.id),
            }
          : undefined
      }
    >
      {/* One control, one meaning: this completes the task, selection
          live or not. It used to swap into a selection toggle the moment
          anything was selected — same square, new behaviour, and a done
          task's tick silently became a dash. The confusion was the swap
          itself, so there is no second form any more; rows are selected
          by clicking the row. */}
      {(
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleToggle(t);
          }}
          // Somebody else's ticket: greyed, and a click says why instead of ticking.
          aria-disabled={lock ? true : undefined}
          title={lock ?? undefined}
          className={cn(
            "flex shrink-0 items-center justify-center rounded-[5px] border-[1.8px]",
            isPage
              ? "h-5 w-5 max-lg:h-6 max-lg:w-6"
              : "h-[18px] w-[18px] max-lg:h-5 max-lg:w-5",
            done
              ? "border-none bg-habits"
              : "border-border bg-transparent",
            lock && "cursor-not-allowed opacity-40",
          )}
        >
          {done && (
            <Check
              className="h-[11px] w-[11px] animate-pumma-pop text-white"
              strokeWidth={3.2}
            />
          )}
        </button>
      )}

      <PriorityChip
        priority={t.priority}
        onCycle={() => handlePrio(t)}
        dimmed={done}
        className="justify-self-start"
      />

      <div
        className={cn(
          "min-w-0",
          !compact && "flex min-w-0 items-center gap-1.5 overflow-hidden",
          !compact && onSelect && "cursor-pointer",

        )}
        onClick={
          !compact && onSelect
            ? (e) => {
                e.stopPropagation();
                handleRowClick(e);
              }
            : undefined
        }
        onKeyDown={
          !compact && onSelect
            ? (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  openDetail();
                }
              }
            : undefined
        }
        role={!compact && onSelect ? "button" : undefined}
        tabIndex={!compact && onSelect ? 0 : undefined}
      >
        {!compact && isPage && (
          <span
            className={cn(
              "shrink-0 rounded-md border px-1.5 py-px font-mono text-[9px] font-bold uppercase tracking-wide",
              STATUS_STYLE[t.status],
            )}
          >
            {t.status}
          </span>
        )}
        {rowHref ? (
          <Link
            href={rowHref}
            className="flex min-w-0 flex-1 flex-col justify-center gap-0 overflow-hidden no-underline"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="flex min-w-0 flex-nowrap items-center gap-1.5 overflow-hidden">
              <span
                className={cn(
                  titleClass,
                  "min-w-0 flex-1 truncate hover:underline",
                )}
              >
                {t.title}
              </span>
              {!compact && subtaskTotal > 0 && (
                <span className="task-subcount-inline shrink-0 font-mono text-[9px] text-faint2">
                  {subtaskDone}/{subtaskTotal}
                </span>
              )}
            </span>
            <TagLine
              tags={taskTags}
              ticketUrl={t.ticketUrl}
              sourceUrl={t.sourceUrl}
              nested
              column={t.status}
              seen={t.ticketSeen}
              mine={t.ticketMine}
            />
          </Link>
        ) : (
          <>
            <span className={cn(titleClass, "block truncate", compact && "max-lg:line-clamp-2 max-lg:whitespace-normal max-lg:break-words")}>
              {t.title}
            </span>
            {compact && subtaskTotal > 0 && (
              <SubtaskProgress done={subtaskDone} total={subtaskTotal} />
            )}
            <TagLine
              tags={taskTags}
              ticketUrl={t.ticketUrl}
              sourceUrl={t.sourceUrl}
              column={t.status}
              seen={t.ticketSeen}
              mine={t.ticketMine}
            />
          </>
        )}
      </div>

      {compact ? (
        <div
          className="flex flex-col items-end justify-center gap-0 leading-none"
          onClick={(e) => e.stopPropagation()}
        >
          {/* The stopwatch is a desk feature. On a phone it costs the
              title a third of its width, so below sm only the date
              stays and the row becomes one line. */}
          <span className="max-sm:hidden">
            <TaskTimer
              task={t}
              compact
              stopPropagation={Boolean(rowHref || onSelect)}
            />
          </span>
          <span className="flex items-baseline gap-1.5 font-mono text-[10px] tabular-nums">
            {pickedAt > 0 && (
              <span
                aria-label={`Selected, ${pickedAt} of ${ids?.length}`}
                className="text-[11px] font-bold text-primary"
              >
                {pickedAt}
              </span>
            )}
            <span className="text-faint">{due}</span>
          </span>
        </div>
      ) : (
        <>
          {/* On a phone it stays in its 0px slot, unseen: taken out with display none, the date slid into that slot and broke in two. */}
          <div
            className="task-timer-cell flex items-center justify-end gap-1.5 max-sm:invisible max-sm:overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <TaskTimer
              task={t}
              compact
              stopPropagation={Boolean(rowHref || onSelect)}
            />
          </div>
          <span
            className={cn(
              "whitespace-nowrap text-right font-mono tabular-nums text-faint",
              isPage ? "text-[11px]" : "text-[10px]",
            )}
          >
            {due}
          </span>
        </>
      )}

      {showDelete && !taskRefusal(t, "remove") && (
        <DeleteButton
          onClick={() => handleDelete(t.id)}
          label={`Delete task ${t.title}`}
          size={isPage ? "md" : "sm"}
        />
      )}
    </Taggable>
  );

  return draggableTasks ? (
    <DraggableRow key={t.id} id={t.id}>
      {row}
    </DraggableRow>
  ) : (
    row
  );
});
