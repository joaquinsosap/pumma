"use client";

import { useContentMotion } from "@/components/ui/use-content-motion";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useQueryState, parseAsStringLiteral, parseAsString } from "nuqs";
import { parseAsFilterIds, parseAsFilterLiteral } from "@/lib/query-filters";
import { ChevronRight, ListTodo, Search, X } from "@/components/icons";
import { FindButton } from "@/components/find/QuickFind";
import { searchTasks } from "@/lib/task-search";
import {
  setReversedIn,
  sortTasks,
  TASK_SORTS,
  type TaskSort,
} from "@/lib/collection-sort";
import { SortMenu } from "@/components/ui/sort-menu";
import { updateSettingsAction } from "@/lib/actions/settings";
import { setTaskProject } from "@/lib/actions/tasks";
import { toast } from "sonner";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  useDroppable,
  closestCenter,
  pointerWithin,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  applyTaskFilters,
  countActiveFilters,
  TASK_STATUSES,
  TASK_PRIORITIES,
  TASK_DUE_FILTERS,
  type TaskFilters,
} from "@/lib/task-filters";
import {
  TaskFilterMenu,
  TaskFilterChips,
} from "@/components/tasks/TaskFilterMenu";
import type { Task, Tag, Project } from "@/lib/schemas";
import type { SelectionController } from "@/lib/use-task-selection";
import { TaskList } from "@/components/tasks/TaskList";
import { CarryoverSection } from "@/components/tasks/CarryoverSection";
import { sealedClass, TaskDetailPanel } from "@/components/tasks/TaskDetailPanel";
import { BulkEditPanel } from "@/components/tasks/BulkEditPanel";
import { SelectionBar } from "@/components/tasks/SelectionBar";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { iso } from "@/lib/date";
import { isAfter, isOn } from "@/lib/task-dates";
import { cn } from "@/lib/utils";
import { useTagMenu } from "@/components/tags/TagMenuProvider";
import { useStillUnderMenu } from "@/components/tags/CalmRows";
import { Topbar } from "@/components/shell/Topbar";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { useIsDesktop } from "@/lib/use-media-query";
import { useTaskSelection } from "@/lib/use-task-selection";
import { trySave } from "@/lib/try-save";
import { moveRefusal } from "@/lib/sharing/rules";
import { paint } from "@/lib/themes";
import {
  allFolded,
  foldOrOpenAll,
  openForTask,
  readFolded,
  rowsShown,
  toggleFold,
} from "@/lib/task-folding";

const tabs = ["today", "upcoming", "all"] as const;
const groups = ["none", "tag", "project"] as const;

const TASK_ACCENT = "var(--tasks)";
const FOLDED_KEY = "pumma:tasks-folded";

/**
 * The group under the pointer wins outright. closestCenter compares the
 * dragged row's centre instead, so a tall group two cards away could beat the
 * one you're actually over — the drop lands a group off and you learn to
 * overshoot. Falls back to closestCenter in the gaps between cards.
 */
const groupCollisionDetection: CollisionDetection = (args) => {
  const hit = pointerWithin(args);
  return hit.length ? hit : closestCenter(args);
};

type Props = {
  tasks: Task[];
  carryover: Task[];
  tags: Tag[];
  projects: Project[];
  stats: { dayPct: number; habitsLabel: string; topStreak: number };
  birthDate?: string | null;
  lifeSpanYears?: number;
  /** The saved ordering for this list. The view treats it as its own state. */
  taskSort?: TaskSort;
  sortReversed?: string[];
  /**
   * Where this page opens when the URL does not say. URL params always win:
   * Home's "Today's tasks" navigates with ?tab=today and lands there
   * whatever these say. From settings; absent means the old hardcoded
   * behaviour.
   */
  defaults?: {
    tab: "today" | "upcoming" | "all";
    group: "none" | "tag" | "project";
    status: ("todo" | "doing" | "done")[];
    priority: ("low" | "med" | "high")[];
  };
};

type Group = {
  /** Stays the same while the label changes, so the list under it isn't rebuilt and a tick still saving stays ticked. */
  id: string;
  label: string;
  count: number;
  color: string;
  items: Task[];
  /** Set only when grouping by project — the drop target's project, null for
   *  the "No project" bucket. Undefined means the group can't be dropped on. */
  dropProjectId?: string | null;
};

export function TasksView({
  tasks,
  carryover,
  tags,
  projects,
  stats,
  birthDate = null,
  lifeSpanYears,
  taskSort = "priority",
  sortReversed: sortReversedSetting = [],
  defaults,
}: Props) {
  // The saved choice, applied locally the moment it changes. The server write
  // follows behind; waiting for it would make a sort menu feel like a page
  // load, and the sort itself is pure client work either way.
  const [sort, setSort] = useState<TaskSort>(taskSort);
  useEffect(() => setSort(taskSort), [taskSort]);
  const changeSort = (next: TaskSort) => {
    setSort(next);
    // Choosing a different ordering also stands it back up: "reversed" was a
    // statement about THAT sort, and carrying it to the next one turns
    // "newest" into "oldest" as a surprise.
    setReversed(false);
    void updateSettingsAction({
      taskSort: next,
      sortReversed: setReversedIn(sortReversedSetting, "task", false),
    });
  };
  const [reversed, setReversed] = useState(
    sortReversedSetting.includes("task"),
  );
  useEffect(
    () => setReversed(sortReversedSetting.includes("task")),
    [sortReversedSetting],
  );
  const changeReversed = (next: boolean) => {
    setReversed(next);
    void updateSettingsAction({
      sortReversed: setReversedIn(sortReversedSetting, "task", next),
    });
  };
  const [tab, setTab] = useQueryState(
    "tab",
    // Opening Tasks from the nav shows everything; links that mean a specific
    // slice (Home's "Today's tasks", a task deep-link) pass ?tab= explicitly.
    parseAsStringLiteral(tabs).withDefault(defaults?.tab ?? "all"),
  );
  const [group, setGroup] = useQueryState(
    "group",
    parseAsStringLiteral(groups).withDefault(defaults?.group ?? "none"),
  );
  const [taskId, setTaskId] = useQueryState("task");
  const selectTask = useCallback((id: string) => {
    void setTaskId((current) => current === id ? null : id);
  }, [setTaskId]);
  const [projectFilter, setProjectFilter] = useQueryState(
    "project",
    parseAsString,
  );
  const [query, setQuery] = useQueryState("q", parseAsString.withDefault(""));
  // parseAsFilterArray, not parseAsArrayOf: an empty selection has to be
  // sayable in the URL, or a saved default of "todo" makes "every status"
  // unreachable. See lib/query-filters.
  const [statusFilter, setStatusFilter] = useQueryState(
    "status",
    parseAsFilterLiteral(TASK_STATUSES).withDefault(defaults?.status ?? []),
  );
  const [priorityFilter, setPriorityFilter] = useQueryState(
    "priority",
    parseAsFilterLiteral(TASK_PRIORITIES).withDefault(defaults?.priority ?? []),
  );
  const [tagFilter, setTagFilter] = useQueryState(
    "tag",
    parseAsFilterIds.withDefault([]),
  );
  const [dueFilter, setDueFilter] = useQueryState(
    "due",
    parseAsFilterLiteral(TASK_DUE_FILTERS).withDefault([]),
  );
  const listRef = useContentMotion(`${tab}:${group}:${projectFilter}`);
  const [, startTransition] = useTransition();
  const { setDragActive } = useTagMenu();
  const timeZone = useTimezone();
  const isDesktop = useIsDesktop();
  const td = iso(new Date(), timeZone);

  const selectedTask = useMemo(
    () => (taskId ? (tasks.find((t) => t.id === taskId) ?? null) : null),
    [tasks, taskId],
  );

  useEffect(() => {
    if (taskId && !selectedTask) setTaskId(null);
  }, [taskId, selectedTask, setTaskId]);

  // Dragging a task from one project group into another. Only wired up while
  // grouping by project — that's the only view where the drop target means
  // something.
  const dragEnabled = group === "project";
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const draggingTask = useMemo(
    () =>
      draggingId ? (tasks.find((t) => t.id === draggingId) ?? null) : null,
    [draggingId, tasks],
  );

  const sensors = useSensors(
    // A plain click must still open the task, so the mouse needs a little
    // travel first; touch needs a long-press or the list stops scrolling.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 280, tolerance: 8 },
    }),
    useSensor(KeyboardSensor),
  );

  const handleDragStart = (event: DragStartEvent) => {
    setDragActive(true);
    setDraggingId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const taskId = String(event.active.id);
    setDraggingId(null);
    setDragActive(false);
    const target = event.over?.data.current;
    if (!target || target.type !== "project-group") return;

    const nextProjectId = (target.projectId ?? null) as string | null;
    const moved = tasks.find((t) => t.id === taskId);
    if (!moved || moved.projectId === nextProjectId) return;

    const into = projects.find((p) => p.id === nextProjectId) ?? null;
    const refused = moveRefusal(moved, into);
    if (refused) {
      toast(refused);
      return;
    }
    const destination = nextProjectId ? (into?.title ?? "project") : "No project";

    startTransition(async () => {
      const res = await trySave(() =>
        setTaskProject({
          id: taskId,
          projectId: nextProjectId,
        }),
      );
      if (!res?.ok) return;
      toast.success(`Moved to ${destination}`, { description: res.data?.said });
    });
  };

  const trimmedQuery = query.trim();
  const searching = trimmedQuery.length > 0;

  const filters = useMemo<TaskFilters>(
    () => ({
      status: statusFilter,
      priority: priorityFilter,
      tagIds: tagFilter,
      due: dueFilter,
    }),
    [statusFilter, priorityFilter, tagFilter, dueFilter],
  );
  const filtersActive = countActiveFilters(filters) > 0;

  const setFilters = useCallback(
    (next: TaskFilters) => {
      // Passed straight through, empty included. The parser writes "none"
      // for an empty selection, so clearing a filter that has a saved default
      // stays cleared instead of the default reappearing on the next read.
      // nuqs still drops the param when the value matches the default, which
      // is what makes leaving and coming back restore it.
      void setStatusFilter(next.status);
      void setPriorityFilter(next.priority);
      void setTagFilter(next.tagIds);
      void setDueFilter(next.due);
    },
    [setStatusFilter, setPriorityFilter, setTagFilter, setDueFilter],
  );

  const filtered = useMemo(() => {
    let items: Task[];
    if (searching) {
      // Searching looks past the tab on purpose: hunting for a task you can't
      // find is the whole point, and "no results" because it's due next week
      // would be a lie. Overdue carryover joins the pool for the same reason.
      const byId = new Set(tasks.map((t) => t.id));
      const pool = [...tasks, ...carryover.filter((t) => !byId.has(t.id))];
      items = searchTasks(pool, trimmedQuery, { tags, projects });
    } else {
      items = tasks.filter((t) => {
        if (tab === "today") return isOn(t, td);
        if (tab === "upcoming") return isAfter(t, td);
        return true;
      });
    }
    if (projectFilter) {
      items = items.filter((t) => t.projectId === projectFilter);
    }
    // Priority by default — same order as the home widget — or whatever the
    // sort menu picked instead.
    return sortTasks(applyTaskFilters(items, filters, td), sort, reversed);
  }, [
    tasks,
    carryover,
    tab,
    td,
    projectFilter,
    searching,
    trimmedQuery,
    tags,
    projects,
    filters,
    sort,
    reversed,
  ]);

  const filteredCarryover = useMemo(() => {
    const items = projectFilter
      ? carryover.filter((t) => t.projectId === projectFilter)
      : carryover;
    return sortTasks(applyTaskFilters(items, filters), sort);
  }, [carryover, projectFilter, filters, sort]);

  const todayTasks = useMemo(() => {
    let items = tasks.filter((t) => isOn(t, td));
    if (projectFilter) {
      items = items.filter((t) => t.projectId === projectFilter);
    }
    return items;
  }, [tasks, td, projectFilter]);

  const summary = useMemo(() => {
    const open = filtered.filter((t) => t.status !== "done").length;
    const doing = filtered.filter((t) => t.status === "doing").length;
    const todayDone = todayTasks.filter((t) => t.status === "done").length;
    return { open, doing, todayDone, todayTotal: todayTasks.length };
  }, [filtered, todayTasks]);

  const filteredProject = projectFilter
    ? projects.find((p) => p.id === projectFilter)
    : null;

  const showCarryover = tab === "today" && !searching;

  const taskGroups = useMemo((): Group[] => {
    if (group === "none") {
      const label =
        searching || filtersActive
          ? "Results"
          : (filteredProject?.title ??
            (tab === "today"
              ? "Today"
              : tab === "upcoming"
                ? "Upcoming"
                : "All tasks"));
      return [
        {
          id: "all",
          label,
          count: filtered.length,
          color: filteredProject ? paint(filteredProject.color) : TASK_ACCENT,
          items: filtered,
        },
      ];
    }
    if (group === "tag") {
      const result: Group[] = [];
      for (const tg of tags) {
        const items = filtered.filter((t) => t.tagIds.includes(tg.id));
        if (items.length) {
          result.push({
            id: tg.id,
            label: tg.name,
            count: items.length,
            color: paint(tg.color),
            items,
          });
        }
      }
      const untagged = filtered.filter((t) => !t.tagIds.length);
      if (untagged.length) {
        result.push({
          id: "untagged",
          label: "untagged",
          count: untagged.length,
          color: "var(--faint2)",
          items: untagged,
        });
      }
      return result;
    }
    const result: Group[] = [];
    // A picked project shows alone: every other group would be an empty card to scroll past.
    for (const pr of filteredProject ? [filteredProject] : projects) {
      const items = filtered.filter((t) => t.projectId === pr.id);
      // Empty projects still render while grouping, so there's somewhere to
      // drop the first task into.
      result.push({
        id: pr.id,
        label: pr.title,
        count: items.length,
        color: paint(pr.color),
        items,
        dropProjectId: pr.id,
      });
    }
    if (filteredProject) return result;
    result.push({
      id: "no-project",
      label: "No project",
      count: filtered.filter((t) => !t.projectId).length,
      color: "var(--faint2)",
      items: filtered.filter((t) => !t.projectId),
      dropProjectId: null,
    });
    return result;
  }, [
    group,
    tags,
    projects,
    filtered,
    tab,
    filteredProject,
    searching,
    filtersActive,
  ]);

  // Folded groups, kept on this device. Ids of tags and projects never clash, so one list serves both ways of grouping.
  const [foldedGroups, setFoldedGroups] = useState<Set<string> | null>(null);
  useLayoutEffect(() => {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(FOLDED_KEY);
    } catch {
      // No storage on this device: every group starts open.
    }
    setFoldedGroups(readFolded(raw));
  }, []);
  const keepFolded = useCallback((next: Set<string>) => {
    setFoldedGroups(next);
    try {
      window.localStorage.setItem(FOLDED_KEY, JSON.stringify([...next]));
    } catch {
      // Not remembered, still folded for this visit.
    }
  }, []);
  // Empty project groups stay, so there's somewhere to drop the first task into.
  // A group the menu has just emptied stays until the menu closes.
  const shownGroups = useStillUnderMenu(
    useMemo(
      () => taskGroups.filter((g) => g.items.length > 0 || dragEnabled),
      [taskGroups, dragEnabled],
    ),
  );
  // A search opens everything: a match inside a folded group would look like no match. A filter does not, since a saved one may always be on.
  const canFold = group !== "none" && !searching && !filteredProject;
  const folded = useMemo(
    () => (canFold && foldedGroups) || new Set<string>(),
    [canFold, foldedGroups],
  );
  const everyFolded = allFolded(folded, shownGroups);

  // Every row on screen, top to bottom — a shift-range spans what the user can
  // see, so it has to follow the grouping, what is folded and the carryover
  // section rather than the unfiltered task list.
  const orderedIds = useMemo(() => {
    const ids = rowsShown(folded, taskGroups);
    if (showCarryover) {
      const seen = new Set(ids);
      for (const t of filteredCarryover) if (!seen.has(t.id)) ids.push(t.id);
    }
    return ids;
  }, [folded, taskGroups, showCarryover, filteredCarryover]);

  // `taskId` is the open task, which lives in the URL and so survives a
  // refresh. Passing it in only gives a first shift-click somewhere to measure
  // from; it does not restore a selection.
  const selection = useTaskSelection(orderedIds, taskId);
  // Phone only: the bulk sheet is opened deliberately, not by selecting —
  // see SelectionBar. Selecting nothing closes it.
  const [bulkSheet, setBulkSheet] = useState(false);
  useEffect(() => {
    if (!selection.active) setBulkSheet(false);
  }, [selection.active]);

  const selectedTasks = useMemo(() => {
    if (!selection.active) return [];
    const pool = new Map<string, Task>();
    for (const t of tasks) pool.set(t.id, t);
    for (const t of carryover) if (!pool.has(t.id)) pool.set(t.id, t);
    return selection.ids
      .map((id) => pool.get(id))
      .filter((t): t is Task => Boolean(t));
  }, [selection.active, selection.ids, tasks, carryover]);

  useEffect(() => {
    if (projectFilter && !filteredProject) setProjectFilter(null);
  }, [projectFilter, filteredProject, setProjectFilter]);

  // The list follows the open task when it is opened, when the view changes, and when a change to the task itself moves it.
  // Not after every save: the lists are new each time, and a list scrolled elsewhere would be pulled back.
  const openPlace = selectedTask
    ? [
        selectedTask.status,
        selectedTask.priority,
        selectedTask.due,
        selectedTask.start,
        selectedTask.end,
        selectedTask.projectId,
        selectedTask.title,
        ...selectedTask.tagIds,
      ].join(" ")
    : "";
  // Read when a task opens, not listened to: folding the group of the open task must stay folded.
  const foldingNow = useRef({ folded, taskGroups });
  useLayoutEffect(() => {
    foldingNow.current = { folded, taskGroups };
  });
  const foldsRead = foldedGroups !== null;
  useEffect(() => {
    if (!taskId || !foldsRead) return;
    const now = foldingNow.current;
    const next = openForTask(now.folded, now.taskGroups, taskId);
    if (next !== now.folded) keepFolded(next);
  }, [taskId, foldsRead, openPlace, tab, group, projectFilter, keepFolded]);
  useEffect(() => {
    if (!taskId || !listRef.current) return;
    const el = listRef.current.querySelector(`[data-task-id="${taskId}"]`);
    if (!el) return;
    const timer = window.setTimeout(() => {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [taskId, openPlace, tab, group, projectFilter, listRef]);

  const emptyCopy = searching
    ? filtersActive
      ? `Nothing matches "${trimmedQuery}" with these filters. Try clearing them.`
      : `Nothing matches "${trimmedQuery}". Search covers titles, descriptions, subtasks, tags and projects.`
    : filtersActive
      ? "No tasks match these filters. Clear one above to widen the net."
      : tab === "today"
        ? showCarryover && filteredCarryover.length
          ? "Nothing new due today. Finish carryover below, or check Upcoming."
          : "Nothing due today. Capture something above, or check Upcoming."
        : tab === "upcoming"
          ? "No upcoming tasks. You're clear ahead."
          : "No tasks yet. Use the capture bar to add one.";

  const grouping = (
    <SegControl
      value={group}
      options={GROUP_OPTIONS}
      onChange={(v) => setGroup(v as typeof group)}
      compact
    />
  );
  const projectPicker = (group === "project" || filteredProject) && (
    <ProjectFilterControl
      projects={projects}
      value={projectFilter}
      selected={filteredProject}
      onChange={setProjectFilter}
      showPicker={group === "project"}
    />
  );

  const searchChip = searching && (
    <span className="flex min-w-0 items-center gap-1.5 rounded-lg bg-chip py-1 pl-2.5 pr-1.5 font-mono text-[11px] text-ink">
      <span className="truncate">&ldquo;{trimmedQuery}&rdquo;</span>
      <span className="shrink-0 font-semibold text-faint">
        {filtered.length}
      </span>
      <button
        type="button"
        onClick={() => void setQuery("")}
        aria-label="Clear search"
        className="flex shrink-0 items-center justify-center rounded text-faint transition-colors hover:text-ink"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );

  return (
    <>
      <Topbar
        title="Tasks"
        dayPct={stats.dayPct}
        habitsLabel={stats.habitsLabel}
        topStreak={stats.topStreak}
        birthDate={birthDate}
        lifeSpanYears={lifeSpanYears}
        activeProject={
          filteredProject
            ? {
                title: filteredProject.title,
                color: filteredProject.color,
                onClear: () => setProjectFilter(null),
              }
            : undefined
        }
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="mb-2 flex shrink-0 items-center gap-1.5 lg:mb-5 lg:flex-wrap lg:gap-3 lg:rounded-[13px] lg:border lg:border-border lg:bg-surface lg:px-4 lg:py-3 lg:shadow-[2px_2px_0_var(--shadow)]">
          <SegControl
            value={tab}
            options={[
              ["today", "Today"],
              ["upcoming", "Upcoming"],
              ["all", "All"],
            ]}
            onChange={(v) => setTab(v as typeof tab)}
            accent={TASK_ACCENT}
          />
          <div className="hidden h-5 w-px bg-border lg:block" aria-hidden />
          <div className="hidden flex-wrap items-center gap-2 lg:flex">
            <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-faint2 max-lg:hidden">
              Group
            </span>
            {grouping}
            {projectPicker}
          </div>
          <div className="ml-auto flex min-w-0 items-center gap-2 max-lg:gap-1.5">
            <FindButton variant="pill" scope="task" className="max-lg:hidden" />
            <div className="hidden min-w-0 lg:contents">{searchChip}</div>
            <TaskFilterMenu
              filters={filters}
              mobileGrouping={
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">Group by</span>
                    <FindButton variant="pill" scope="task" />
                  </div>
                  {grouping}
                  {group === "project" && projectPicker}
                </div>
              }
              onChange={setFilters}
              tags={tags}
            />
            <SortMenu
              compact
              options={TASK_SORTS}
              value={sort}
              onChange={changeSort}
              reversed={reversed}
              onReversedChange={changeReversed}
            />

            <div className="flex shrink-0 items-center gap-0.5 max-lg:hidden">
              <TaskStat
                value={
                  summary.todayTotal
                    ? `${summary.todayDone}/${summary.todayTotal}`
                    : "0"
                }
                label="TODAY DONE"
                accent={TASK_ACCENT}
              />
              <TaskStat
                value={String(summary.open)}
                label="OPEN"
                className="border-l border-border"
              />
              {summary.doing > 0 && (
                <TaskStat
                  value={String(summary.doing)}
                  label="IN PROGRESS"
                  className="border-l border-border text-primary"
                />
              )}
            </div>
          </div>
        </div>

        {(searching || filteredProject || group !== "none") && (
          <div className="mb-2 flex shrink-0 items-center gap-2 lg:hidden">
            {group !== "none" && (
              <button
                type="button"
                aria-label="Clear grouping"
                className="flex shrink-0 items-center gap-1 rounded-md bg-primary/10 px-2 py-1.5 text-xs font-semibold text-primary"
                onClick={() => void setGroup("none")}
              >
                By {group} <X className="size-3" />
              </button>
            )}
            {filteredProject && projectPicker}
            {searchChip}
          </div>
        )}
        <TaskFilterChips filters={filters} onChange={setFilters} tags={tags} />

        <div
          className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden rounded-[13px] border border-border bg-surface animate-pumma-view lg:grid-cols-[minmax(340px,42%)_minmax(480px,1fr)]"
          style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
        >
          <div
            ref={listRef}
            className="min-h-0 overflow-y-auto lg:border-r lg:border-border2 lg:p-4"
          >
            <DragArea
              enabled={dragEnabled}
              sensors={sensors}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              onDragCancel={() => {
                setDraggingId(null);
                setDragActive(false);
              }}
              overlay={
                draggingTask ? (
                  <div className="pointer-events-none rounded-lg border-2 border-ink bg-surface px-3 py-2 text-[13px] font-semibold text-ink shadow-[3px_3px_0_var(--shadow)]">
                    {draggingTask.title}
                  </div>
                ) : null
              }
            >
              <div className={cn("flex flex-col", everyFolded ? "gap-2" : "gap-4")}>
                {canFold && shownGroups.length > 1 && (
                  <div className="-mb-1 flex items-center justify-between max-lg:px-3 max-lg:pt-2">
                    <span className="font-mono text-[10px] uppercase tracking-widest text-faint2">
                      {shownGroups.length} groups
                    </span>
                    <button
                      type="button"
                      onClick={() => keepFolded(foldOrOpenAll(folded, shownGroups))}
                      className="rounded-md px-2 py-1 text-[12px] font-semibold text-muted hover:bg-hover hover:text-ink"
                    >
                      {everyFolded ? "Open all" : "Fold all"}
                    </button>
                  </div>
                )}
                {!filtered.length &&
                !(showCarryover && filteredCarryover.length) ? (
                  <div className="rounded-[13px] border-2 border-dashed border-border bg-surface2/50 px-6 py-12 text-center">
                    <div
                      className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface"
                      style={{ color: TASK_ACCENT }}
                    >
                      {searching || filtersActive ? (
                        <Search className="h-5 w-5" />
                      ) : (
                        <ListTodo className="h-5 w-5" />
                      )}
                    </div>
                    <p className="m-0 text-sm font-semibold text-ink">
                      {searching || filtersActive ? "No matches" : "All clear"}
                    </p>
                    <p className="mx-auto mt-1.5 max-w-sm text-[13px] text-faint">
                      {emptyCopy}
                    </p>
                  </div>
                ) : (
                  shownGroups.map((grp) => (
                    <TaskGroupCard
                      key={grp.id}
                      group={grp}
                      folded={folded.has(grp.id)}
                      onFold={
                        canFold
                          ? () => keepFolded(toggleFold(folded, grp.id))
                          : undefined
                      }
                      tags={tags}
                      selectedId={taskId}
                      onSelect={selectTask}
                      draggable={dragEnabled}
                      selection={selection}
                    />
                  ))
                )}
                {showCarryover && filteredCarryover.length > 0 && (
                  <CarryoverSection
                    tasks={filteredCarryover}
                    tags={tags}
                    variant="page"
                    selectedId={taskId}
                    onSelect={selectTask}
                    flat
                    selection={selection}
                  />
                )}
              </div>
            </DragArea>
          </div>

          {/* Desktop: right-hand pane. Phone: draggable bottom sheet.
              Only ONE is mounted at a time — `hidden lg:block` would keep both
              alive, and two editors autosaving the same task overwrite each
              other's drafts. */}
          <div className="relative hidden min-h-0 overflow-hidden bg-surface2/20 lg:block">
            {selection.active ? (
              isDesktop && (
                <BulkEditPanel
                  tasks={selectedTasks}
                  tags={tags}
                  projects={projects}
                  onClear={selection.clear}
                />
              )
            ) : selectedTask ? (
              isDesktop && (
                <div
                  key={selectedTask.id}
                  className={cn("animate-pumma-swap", sealedClass)}
                >
                  <TaskDetailPanel
                    task={selectedTask}
                    tags={tags}
                    projects={projects}
                    onClose={() => setTaskId(null)}
                    embedded
                  />
                </div>
              )
            ) : (
              <div className="flex h-full flex-col items-center justify-center px-8 text-center">
                <p className="m-0 text-sm font-semibold text-ink">
                  Select a task
                </p>
                <p className="mt-1.5 max-w-[240px] text-[13px] leading-relaxed text-faint">
                  Description, subtasks, priority, and tags live here.
                </p>
              </div>
            )}
          </div>
          <BottomSheet
            panelHasClose={!bulkSheet}
            open={bulkSheet || (!selection.active && !!selectedTask)}
            onClose={() => (bulkSheet ? setBulkSheet(false) : setTaskId(null))}
          >
            {bulkSheet && !isDesktop && (
              <BulkEditPanel
                tasks={selectedTasks}
                tags={tags}
                projects={projects}
                onClear={selection.clear}
              />
            )}
            {!bulkSheet && !selection.active && selectedTask && !isDesktop && (
              <div key={selectedTask.id} className="animate-pumma-swap">
                <TaskDetailPanel
                  task={selectedTask}
                  tags={tags}
                  projects={projects}
                  onClose={() => setTaskId(null)}
                  embedded
                />
              </div>
            )}
          </BottomSheet>
        </div>
      </div>
      {selection.active && !isDesktop && (
        <SelectionBar
          count={selection.ids.length}
          onEdit={() => setBulkSheet(true)}
          onClear={selection.clear}
        />
      )}
    </>
  );
}

function TaskStat({
  value,
  label,
  className,
  accent,
}: {
  value: string;
  label: string;
  className?: string;
  accent?: string;
}) {
  return (
    <div className={cn("px-3 py-0.5 text-right", className)}>
      <div
        className="text-lg font-extrabold leading-none text-ink"
        style={accent ? { color: accent } : undefined}
      >
        {value}
      </div>
      <div className="mt-0.5 font-mono text-[9px] tracking-wide text-faint">
        {label}
      </div>
    </div>
  );
}

/**
 * Only mounts a DndContext when dragging is actually on, so every other view of
 * this list keeps its old, plain render tree.
 */
function DragArea({
  enabled,
  sensors,
  onDragStart,
  onDragEnd,
  onDragCancel,
  overlay,
  children,
}: {
  enabled: boolean;
  sensors: ReturnType<typeof useSensors>;
  onDragStart: (e: DragStartEvent) => void;
  onDragEnd: (e: DragEndEvent) => void;
  onDragCancel: () => void;
  overlay: React.ReactNode;
  children: React.ReactNode;
}) {
  if (!enabled) return <>{children}</>;
  return (
    <DndContext
      id="tasks-list"
      sensors={sensors}
      collisionDetection={groupCollisionDetection}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={onDragCancel}
    >
      {children}
      <DragOverlay dropAnimation={null}>{overlay}</DragOverlay>
    </DndContext>
  );
}

function TaskGroupCard({
  group,
  folded = false,
  onFold,
  tags,
  selectedId,
  onSelect,
  draggable = false,
  selection,
}: {
  group: Group;
  folded?: boolean;
  /** Set when the group can fold: its header is the button. */
  onFold?: () => void;
  tags: Tag[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  draggable?: boolean;
  selection?: SelectionController;
}) {
  const open = group.items.filter((t) => t.status !== "done").length;
  const droppable = draggable && group.dropProjectId !== undefined;
  const { setNodeRef, isOver } = useDroppable({
    id: `project-group:${group.dropProjectId ?? "none"}`,
    disabled: !droppable,
    data: { type: "project-group", projectId: group.dropProjectId },
  });

  return (
    <section
      ref={droppable ? setNodeRef : undefined}
      data-calm
      className={cn(
        "overflow-hidden rounded-lg border bg-surface transition-colors",
        isOver
          ? "border-primary/50 bg-primary/[0.04] ring-1 ring-inset ring-primary/25"
          : "border-border2",
      )}
    >
      <header
        className={cn(
          "relative flex items-center gap-2.5 bg-surface2/60 px-4 py-3 max-lg:px-3 max-lg:py-1.5",
          !folded && "border-b border-border2",
        )}
      >
        {onFold && (
          <>
            <button
              type="button"
              onClick={onFold}
              aria-expanded={!folded}
              aria-label={`${folded ? "Open" : "Fold"} ${group.label}`}
              className="absolute inset-0 cursor-pointer hover:bg-hover/50"
            />
            <ChevronRight
              className={cn(
                "pointer-events-none relative h-3.5 w-3.5 shrink-0 text-faint transition-transform duration-200",
                !folded && "rotate-90",
              )}
            />
          </>
        )}
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ background: group.color }}
        />
        <h3 className="m-0 min-w-0 truncate text-sm font-bold capitalize text-ink">
          {group.label}
        </h3>
        <span className="rounded-md border border-border bg-surface px-2 py-0.5 font-mono text-[10px] font-semibold text-faint">
          {group.count}
        </span>
        {open < group.count && (
          <span className="ml-auto font-mono text-[10px] text-faint">
            {open} open
          </span>
        )}
      </header>
      {folded ? null : group.items.length ? (
        <TaskList
          tasks={group.items}
          tags={tags}
          showDelete
          dueField="full"
          variant="page"
          selectedId={selectedId}
          onSelect={onSelect}
          draggableTasks={draggable}
          selection={selection}
        />
      ) : (
        <p className="m-0 px-4 py-5 text-center font-mono text-[11px] text-faint2">
          Drop a task here
        </p>
      )}
    </section>
  );
}

function ProjectFilterControl({
  projects,
  value,
  selected,
  onChange,
  showPicker,
}: {
  projects: Project[];
  value: string | null;
  selected: Project | null | undefined;
  onChange: (id: string | null) => void;
  showPicker: boolean;
}) {
  if (selected) {
    return (
      <div
        className="flex min-w-0 max-w-[200px] items-center gap-1.5 rounded-lg border-2 px-2 py-1"
        style={{
          borderColor: paint(selected.color),
          background: paint(selected.color, 0.12),
        }}
      >
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
          style={{ background: paint(selected.color) }}
        />
        <span className="min-w-0 truncate text-[11px] font-bold text-ink">
          {selected.title}
        </span>
        <button
          type="button"
          onClick={() => onChange(null)}
          className="ml-0.5 flex shrink-0 items-center justify-center rounded text-faint hover:text-ink"
          aria-label="Clear project filter"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    );
  }

  if (!showPicker) return null;

  return (
    <select
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value || null)}
      className="max-w-[160px] truncate rounded-lg border border-border bg-surface px-2 py-1 font-mono text-[11px] text-ink outline-none focus:border-faint"
      aria-label="Filter by project"
    >
      <option value="">All projects</option>
      {projects.map((p) => (
        <option key={p.id} value={p.id}>
          {p.title}
        </option>
      ))}
    </select>
  );
}

const GROUP_OPTIONS: [string, string][] = [
  ["none", "None"],
  ["tag", "Tag"],
  ["project", "Project"],
];

function SegControl({
  value,
  options,
  onChange,
  accent = "var(--primary)",
  compact,
}: {
  value: string;
  options: [string, string][];
  onChange: (v: string) => void;
  accent?: string;
  compact?: boolean;
}) {
  return (
    <div className="flex min-w-0 gap-1 rounded-lg border border-border bg-surface2 p-1 max-lg:flex-1 max-lg:gap-0 max-lg:p-0.5">
      {options.map(([k, label]) => {
        const active = value === k;
        return (
          <button
            key={k}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(k)}
            className={cn(
              "rounded-md font-semibold transition-all max-lg:min-h-[34px] max-lg:flex-1",
              compact
                ? "px-2.5 py-1 text-[11px] max-lg:px-2"
                : "px-3.5 py-1.5 text-[12.5px] max-lg:px-1 max-lg:py-1 max-lg:text-[12px]",
              active
                ? "border-2 font-bold text-background shadow-[1px_1px_0_var(--shadow)]"
                : "border border-transparent text-muted hover:bg-hover",
            )}
            /* The default used to be `--ink`, which is near-black on light
               and near-*white* on dark — so the selected segment became a
               white pill carrying white text. The accent is the ground in
               both themes now, and it is a colour by definition. */
            style={
              active ? { background: accent, borderColor: accent } : undefined
            }
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
