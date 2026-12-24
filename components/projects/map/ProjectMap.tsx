"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useSearchParams } from "next/navigation";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { toast } from "sonner";
import { ProjectDatesButton } from "@/components/projects/ProjectDates";
import { CaptureButton } from "@/components/shell/CaptureButton";
import { SpaceLink } from "@/components/shell/NavigationPending";
import { removalKey, useRemoval } from "@/components/shell/RemovalProvider";
import { useStatusLocks } from "@/components/tasks/JiraLinkProvider";
import { TaskDetailPanel } from "@/components/tasks/TaskDetailPanel";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { onBarDraft, type BarDraft } from "@/lib/bar-draft";
import { hrefWithLife, parseLifeView } from "@/lib/life-area";
import { onNewTask } from "@/lib/new-task-arrival";
import { boxTagIds, DIVIDES, labelsOf, type Divide } from "@/lib/project-map";
import type { Project, Tag, Task } from "@/lib/schemas";
import { isViewOnly, taskRefusal } from "@/lib/sharing/rules";
import { dateOf, dayIn, planOf } from "@/lib/task-dates";
import { paint } from "@/lib/themes";
import { useIsDesktop } from "@/lib/use-media-query";
import { EditCategory, NameCategory, NameTag, PickDay } from "./Beside";
import { createProjectMap, type ProjectMap as Engine } from "./engine";
import {
  VIEWS,
  ZOOMS,
  type Choices,
  type Host,
  type MapData,
  type MapTask,
  type ViewName,
  type Zoom,
} from "./engine/types";
import { HowTo } from "./HowTo";
import { ProjectSwitch } from "./ProjectSwitch";
import { Segments } from "./Segments";
import { useMapSaves } from "./use-map-saves";
import "./map.css";
import "./timeline.css";
import "./venn.css";

const VIEWED = [
  ["map", "Map"],
  ["timeline", "Timeline"],
  ["venn", "Venn"],
] as const satisfies readonly (readonly [ViewName, string])[];
const DIVIDED = [
  ["tag", "Tags"],
  ["step", "Steps"],
  ["prio", "Priority"],
] as const satisfies readonly (readonly [Divide, string])[];
/** The lanes of the timeline can be what is joined by arrows, too. */
const LANES = [...DIVIDED, ["arrow", "Arrows"]] as const;
const SIZES = [
  ["fit", "Fit"],
  [0, "S"],
  [1, "M"],
  [2, "L"],
] as const satisfies readonly (readonly [Choices["size"], string])[];

const ZOOMED = [
  ["two", "2 weeks"],
  ["month", "Month"],
  ["all", "All"],
] as const satisfies readonly (readonly [Zoom, string])[];

const CHOICES_KEY = "pumma:project-map";
const FIRST: Choices = {
  divide: "tag",
  size: "fit",
  done: false,
  arrows: false,
  zoom: "month",
};

/** How the page was last looked at on this device. */
function readChoices(): Choices {
  try {
    const raw = JSON.parse(localStorage.getItem(CHOICES_KEY) ?? "{}");
    const { divide, size, done, arrows, zoom } = raw as Partial<Choices>;
    return {
      divide: DIVIDES.includes(divide!) ? divide! : FIRST.divide,
      size: SIZES.some(([key]) => key === size) ? size! : FIRST.size,
      done: done === true,
      arrows: arrows === true,
      zoom: ZOOMS.some((key) => key === zoom) ? zoom! : FIRST.zoom,
    };
  } catch {
    // No storage, or not ours: as on a first visit.
    return FIRST;
  }
}

/** The bar is being written in, or one of its own windows is open. */
const typing = () =>
  Boolean(
    document.querySelector(
      '.omni-box:is(:focus-within, :has([data-state="open"]))',
    ),
  );

/**
 * One project on one page, seen three ways: a box per tag, step or priority
 * with the days along the bottom, a timeline of the same cards, and a Venn of
 * the categories its tags are in. Everything can be dragged to anywhere.
 *
 * React draws the line over it and saves. The boxes, the cards and the days are
 * drawn and moved by the engine (./engine), which is told what to show through
 * `setData` and asks for everything else through its host.
 */
export function ProjectMap({
  project,
  projects,
  tasks,
  tags,
  today,
}: {
  project: Project;
  projects: Project[];
  tasks: Task[];
  tags: Tag[];
  today: string;
}) {
  const lifeView = parseLifeView(useSearchParams().get("life"));
  const locks = useStatusLocks();
  const { gone } = useRemoval();
  const own = useMemo(
    () =>
      tasks.filter(
        (t) => t.projectId === project.id && !gone.has(removalKey.task(t.id)),
      ),
    [tasks, project.id, gone],
  );

  const base = useMemo<MapData>(() => {
    const boxes = boxTagIds(tags, project);
    const card = (t: Task): MapTask => ({
      id: t.id,
      title: t.title,
      order: t.order,
      status: t.status,
      priority: t.priority,
      due: t.due ?? null,
      ...planOf(t),
      after: t.after ?? [],
      completedAt: t.completedAt ?? null,
      labels: labelsOf(t.tagIds, boxes),
      subs: t.subtasks.length,
      subsDone: t.subtasks.filter((s) => s.done).length,
      refused: taskRefusal(t, "edit"),
      locked: locks(t),
    });
    return {
      projectId: project.id,
      tasks: own.map(card),
      tags: tags
        .filter((t) => boxes.has(t.id))
        .map(({ id, name, color }) => ({ id, name, color })),
      layout: project.layout ?? { order: [], folded: [] },
      categories: project.categories ?? [],
      today,
      due: project.due ?? null,
      canEdit: !isViewOnly(project),
      canTag: !project.sharing || project.sharing.role === "owner",
    };
  }, [own, tags, project, today, locks]);

  const { shown, undos, ...saves } = useMapSaves(base, tasks);

  const engine = useRef<Engine | null>(null);
  const [choices, setChoices] = useState(FIRST);
  const choose = (next: Partial<Choices>) => {
    const all = { ...choices, ...next };
    setChoices(all);
    engine.current?.choose(all);
    try {
      localStorage.setItem(CHOICES_KEY, JSON.stringify(all));
    } catch {
      // Not remembered, still so for this visit.
    }
  };

  const [taskId, setTaskId] = useQueryState("task");
  const [view, setView] = useQueryState(
    "view",
    parseAsStringLiteral(VIEWS).withDefault("map"),
  );
  const [picked, setPicked] = useState<string[]>([]);
  const [asksDay, setAsksDay] = useState<{ ids: string[]; rect: DOMRect }>();
  const [asksName, setAsksName] = useState<DOMRect>();
  const [asksCategory, setAsksCategory] = useState<{
    id: string | null;
    rect: DOMRect;
  }>();
  const [said, setSaid] = useState("");

  const page = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const week = useRef<HTMLDivElement>(null);
  const well = useRef<HTMLDivElement>(null);

  // The engine lives as long as the page and calls whatever this draw brought.
  const host: Host = {
    save: saves.save,
    arrange: saves.arrange,
    sort: saves.sort,
    choose,
    look: (next, only) => {
      engine.current?.look(next, only);
      void setView(next);
    },
    open: (id) => void setTaskId(id),
    askDay: (ids, rect) => setAsksDay({ ids, rect }),
    askName: setAsksName,
    askCategory: (id, rect) => setAsksCategory({ id, rect }),
    join: (from, into) => void saves.join(from, into),
    say: (text) => toast(text, { id: "map-said" }),
    announce: setSaid,
    picked: setPicked,
    undo: saves.undo,
  };
  const now = useRef({ host, shown, view });
  useLayoutEffect(() => {
    now.current = { host, shown, view };
  });

  useEffect(() => {
    const first = readChoices();
    setChoices(first);
    const through: Host = {
      save: (a) => now.current.host.save(a),
      arrange: (a, b) => now.current.host.arrange(a, b),
      sort: (a, b, c) => now.current.host.sort(a, b, c),
      choose: (a) => now.current.host.choose(a),
      look: (a, b) => now.current.host.look(a, b),
      open: (a) => now.current.host.open(a),
      askDay: (a, b) => now.current.host.askDay(a, b),
      askName: (a) => now.current.host.askName(a),
      askCategory: (a, b) => now.current.host.askCategory(a, b),
      join: (a, b) => now.current.host.join(a, b),
      say: (a) => now.current.host.say(a),
      announce: (a) => now.current.host.announce(a),
      picked: (a) => now.current.host.picked(a),
      undo: () => now.current.host.undo(),
    };
    const places = {
      page: page.current!,
      scroller: scroller.current!,
      world: world.current!,
      week: week.current!,
      well: well.current!,
    };
    const map = createProjectMap(
      places,
      through,
      now.current.shown,
      first,
      now.current.view,
    );
    engine.current = map;
    return () => {
      engine.current = null;
      map.destroy();
    };
  }, []);

  useEffect(() => engine.current?.look(view), [view]);
  useEffect(() => engine.current?.setData(shown), [shown]);

  // The card stands on the page while it is typed, and goes when the bar is left.
  useEffect(() => {
    let latest: BarDraft | null = null;
    const draw = () => {
      const { tags: boxes, projectId } = now.current.shown;
      const mine = latest?.projectId === projectId && typing() ? latest : null;
      engine.current?.setDraft(
        mine && {
          title: mine.title,
          labels: mine.tagIds.filter((id) => boxes.some((t) => t.id === id)),
          due: mine.due,
          start: mine.start ?? null,
          end: mine.end ?? null,
          priority: mine.priority,
        },
      );
    };
    const off = onBarDraft({
      onDraft: (draft) => {
        latest = draft;
        draw();
      },
      onSent: () => engine.current?.draftSent(),
    });
    let timer = 0;
    // After the focus has got to where it is going.
    const moved = () => {
      clearTimeout(timer);
      timer = window.setTimeout(draw, 0);
    };
    document.addEventListener("focusin", moved);
    document.addEventListener("focusout", moved);
    return () => {
      off();
      clearTimeout(timer);
      document.removeEventListener("focusin", moved);
      document.removeEventListener("focusout", moved);
    };
  }, []);
  useEffect(
    () => onNewTask(({ id, from }) => engine.current?.arrived(id, from)),
    [],
  );

  const isDesktop = useIsDesktop();
  const task = taskId ? (own.find((t) => t.id === taskId) ?? null) : null;
  const close = () => void setTaskId(null);
  // Deleted, or moved to another project: the address stops asking for it.
  useEffect(() => {
    if (taskId && !task) void setTaskId(null);
  }, [taskId, task, setTaskId]);

  const { length: all } = shown.tasks;
  const done = shown.tasks.filter((t) => t.status === "done").length;
  const edited = shown.categories.find((c) => c.id === asksCategory?.id);
  const editor = task && {
    key: task.id,
    task,
    tags,
    projects,
    onClose: close,
  };

  return (
    <div
      ref={page}
      className="map-page"
      data-view={view}
      style={{ "--pc": paint(project.color) } as CSSProperties}
    >
      <div className="map-head">
        <ProjectSwitch
          project={project}
          projects={projects}
          tasks={tasks}
          lifeView={lifeView}
          view={view}
        />
        <div className="map-far">
          <div className="track wide-only">
            <i style={{ transform: `scaleX(${all ? done / all : 0})` }} />
          </div>
          <span aria-label={`${done} of ${all} tasks done`}>
            {done}/{all}
          </span>
        </div>
        <ProjectDatesButton project={project} tasks={tasks} />
        <div className="map-tools">
          <Segments
            label="View"
            options={VIEWED}
            value={view}
            onChange={host.look}
          />
          {view === "map" && (
            <>
              <Segments
                label="Divide by"
                options={DIVIDED}
                value={choices.divide}
                onChange={(divide) => choose({ divide })}
              />
              <Segments
                className="wide-only"
                label="Card size"
                options={SIZES}
                value={choices.size}
                onChange={(size) => choose({ size })}
              />
            </>
          )}
          {view === "timeline" && (
            <>
              <Segments
                label="Lanes"
                options={LANES}
                value={choices.arrows ? "arrow" : choices.divide}
                onChange={(lanes) =>
                  choose(
                    lanes === "arrow"
                      ? { arrows: true }
                      : { arrows: false, divide: lanes },
                  )
                }
              />
              <Segments
                label="Days that show"
                options={ZOOMED}
                value={choices.zoom}
                onChange={(zoom) => choose({ zoom })}
              />
            </>
          )}
          {view === "venn" && shown.canTag && (
            <button
              type="button"
              className="tool"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setAsksCategory({ id: null, rect });
              }}
            >
              New category
            </button>
          )}
          <button
            type="button"
            className="tool"
            aria-pressed={choices.done}
            onClick={() => choose({ done: !choices.done })}
            title={choices.done ? "Hide finished cards" : "Show finished cards"}
          >
            Done <small>{done}</small>
          </button>
          <button
            type="button"
            className="tool"
            aria-label="Undo"
            title="Undo (⌘Z)"
            disabled={!undos}
            onClick={saves.undo}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M4 9h11a5 5 0 0 1 0 10h-4M4 9l4-4M4 9l4 4" />
            </svg>
          </button>
          <SpaceLink
            href={hrefWithLife(`/projects?project=${project.id}`, lifeView)}
            className="tool"
            title="The three columns, and this project's details"
          >
            Board
          </SpaceLink>
          <HowTo view={view} />
        </div>
        <div ref={well} className={`new-well ${shown.canTag ? "can" : ""}`}>
          <span className="for-cards">Drop here for a new tag</span>
          <span className="for-tags">Drop here for a new category</span>
        </div>
      </div>

      <div ref={scroller} className="scroller">
        <div ref={world} className="world" />
      </div>
      {!all && (
        <div
          className={`nothing ${view === "venn" && shown.categories.length ? "low" : ""}`}
        >
          <div className="pointer-events-auto flex flex-col items-center gap-3">
            <p className="m-0">
              Nothing in {project.title} yet. Type its first task in the bar.
            </p>
            {shown.canEdit && <CaptureButton type="task" />}
          </div>
        </div>
      )}
      <div ref={week} className="week" />

      <div
        className={`selbar ${picked.length ? "show" : ""}`}
        inert={!picked.length}
      >
        <span>{picked.length} picked</span>
        <i>drag any of them</i>
        <button
          type="button"
          onClick={() => engine.current?.setDay(picked, today)}
        >
          Today
        </button>
        <button
          type="button"
          onClick={(e) =>
            setAsksDay({
              ids: picked,
              rect: e.currentTarget.getBoundingClientRect(),
            })
          }
        >
          Pick a day
        </button>
        <button type="button" onClick={() => engine.current?.finish(picked)}>
          Finish
        </button>
        <button type="button" onClick={() => engine.current?.unpick()}>
          Let go
        </button>
      </div>
      <div className="sr-only" aria-live="polite">
        {said}
      </div>

      {asksDay && (
        <PickDay
          rect={asksDay.rect}
          value={
            shown.tasks
              .filter((t) => t.id === asksDay.ids[0])
              .map((t) => dayIn(dateOf(t)))[0] ?? null
          }
          today={today}
          onPick={(day) => engine.current?.setDay(asksDay.ids, day)}
          onClose={() => setAsksDay(undefined)}
        />
      )}
      {asksName && (
        <NameTag
          rect={asksName}
          onName={(name) => {
            setAsksName(undefined);
            engine.current?.named(name);
          }}
        />
      )}
      {asksCategory?.id === null && (
        <NameCategory
          rect={asksCategory.rect}
          categories={shown.categories}
          onName={(name) => {
            setAsksCategory(undefined);
            engine.current?.addCategory(name);
          }}
        />
      )}
      {asksCategory && edited && (
        <EditCategory
          rect={asksCategory.rect}
          category={edited}
          categories={shown.categories}
          onChange={(some) => engine.current?.changeCategory(edited.id, some)}
          onRemove={() => engine.current?.removeCategory(edited.id)}
          onClose={() => setAsksCategory(undefined)}
        />
      )}
      {editor && isDesktop && (
        <TaskDetailPanel
          {...editor}
          key={editor.key}
          expand={{
            open: true,
            onOpenChange: (open) => !open && close(),
            behind: null,
          }}
        />
      )}
      {editor && !isDesktop && (
        <BottomSheet open panelHasClose onClose={close}>
          <TaskDetailPanel {...editor} key={editor.key} embedded />
        </BottomSheet>
      )}
    </div>
  );
}
