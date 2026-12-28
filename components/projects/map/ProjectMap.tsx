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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { onBarDraft, type BarDraft } from "@/lib/bar-draft";
import { hrefWithLife, parseLifeView } from "@/lib/life-area";
import { onNewTask } from "@/lib/new-task-arrival";
import {
  apart,
  boxTagIds,
  DIVIDES,
  labelsOf,
  MAIN_MAX,
  mainTags,
  sortLabels,
  tagRanks,
  type Divide,
} from "@/lib/project-map";
import { CIRCLES_MAX, circlesFor } from "@/lib/project-venn";
import type { Project, Tag, Task } from "@/lib/schemas";
import { isViewOnly, taskRefusal } from "@/lib/sharing/rules";
import { dateOf, dayIn, planOf } from "@/lib/task-dates";
import { paint } from "@/lib/themes";
import { useIsDesktop } from "@/lib/use-media-query";
import {
  LinkMenu,
  NameTag,
  PickCircles,
  PickDay,
  PickTags,
  TaskCard,
} from "./Beside";
import { createProjectMap, type ProjectMap as Engine } from "./engine";
import {
  LANES,
  VIEWS,
  type Choices,
  type Host,
  type MapData,
  type MapTask,
  type ViewName,
} from "./engine/types";
import { HowTo } from "./HowTo";
import { ProjectSwitch } from "./ProjectSwitch";
import { Segments } from "./Segments";
import { useMainTag } from "./use-main-tag";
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
/** The lanes of the timeline can be what is linked together, too, or it can have none. */
const IN_LANES = [
  ...DIVIDED,
  ["links", "Links"],
  ["none", "One list"],
] as const;
const SIZES = [
  ["fit", "Fit"],
  [0, "S"],
  [1, "M"],
  [2, "L"],
] as const satisfies readonly (readonly [Choices["size"], string])[];

const CHOICES_KEY = "pumma:project-map";
const FIRST: Choices = {
  divide: "tag",
  size: "fit",
  done: false,
  lanes: "divide",
  tray: false,
};

/** How the page was last looked at on this device. */
function readChoices(): Choices {
  try {
    const raw = JSON.parse(localStorage.getItem(CHOICES_KEY) ?? "{}");
    const { divide, size, done, lanes, tray } = raw as Partial<Choices>;
    return {
      divide: DIVIDES.includes(divide!) ? divide! : FIRST.divide,
      size: SIZES.some(([key]) => key === size) ? size! : FIRST.size,
      done: done === true,
      lanes: LANES.includes(lanes!) ? lanes! : FIRST.lanes,
      tray: tray === true,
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
 * its tags. Everything can be dragged to anywhere.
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
    const boxTags = tags
      .filter((t) => boxes.has(t.id))
      .map(({ id, name, color }) => ({ id, name, color }));
    const layout = project.layout ?? { order: [], folded: [] };
    // One that was deleted since divides nothing.
    const lanes = (layout.lanes ?? []).filter((id) => boxes.has(id));
    const picked = lanes.length ? new Set(lanes) : null;
    const labelled = own.map((t) => ({ labels: t.tagIds, status: t.status }));
    const ranks = tagRanks(boxTags, labelled);
    const main = new Set(mainTags(boxTags, labelled, layout.main));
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
      ...sortLabels(labelsOf(t.tagIds, boxes), ranks, picked, main),
      subs: t.subtasks.length,
      subsDone: t.subtasks.filter((s) => s.done).length,
      refused: taskRefusal(t, "edit"),
      locked: locks(t),
    });
    const cards = own.map(card);
    // Only the tags that color something now have to look different from each other.
    const coloring = new Set(
      cards.filter((c) => c.status !== "done").map((c) => c.labels[0]),
    );
    const colors = new Map(
      apart(boxTags.filter((t) => coloring.has(t.id))).map((t) => [t.id, t]),
    );
    return {
      projectId: project.id,
      tasks: cards,
      tags: boxTags.map((t) => colors.get(t.id) ?? t),
      ranks,
      layout: { ...layout, lanes },
      today,
      due: project.due ?? null,
      canEdit: !isViewOnly(project),
      canTag: !project.sharing || project.sharing.role === "owner",
    };
  }, [own, tags, project, today, locks]);

  const { shown: all, undos, ...saves } = useMapSaves(base, tasks);
  const { shown, main, mainId, setMain, filed, keepHidden } = useMainTag(
    all,
    saves.save,
  );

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
  const [asksCircles, setAsksCircles] = useState<DOMRect>();
  const [looked, setLooked] = useState<{ id: string; rect: DOMRect }>();
  const [link, setLink] = useState<{
    before: string;
    then: string;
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
    save: (next) => saves.save(keepHidden(next)),
    arrange: saves.arrange,
    choose,
    look: (next, only) => {
      engine.current?.look(next, only);
      void setView(next);
    },
    open: (id) => void setTaskId(id),
    askDay: (ids, rect) => setAsksDay({ ids, rect }),
    askName: setAsksName,
    card: (id, rect) => setLooked({ id, rect }),
    link: (before, then, rect) => setLink({ before, then, rect }),
    askCircles: setAsksCircles,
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
      choose: (a) => now.current.host.choose(a),
      look: (a, b) => now.current.host.look(a, b),
      open: (a) => now.current.host.open(a),
      askDay: (a, b) => now.current.host.askDay(a, b),
      askName: (a) => now.current.host.askName(a),
      card: (a, b) => now.current.host.card(a, b),
      link: (a, b, c) => now.current.host.link(a, b, c),
      askCircles: (a) => now.current.host.askCircles(a),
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
  const lookedAt = useRef(mainId);
  useEffect(() => {
    if (lookedAt.current !== mainId) engine.current?.startOver();
    lookedAt.current = mainId;
    engine.current?.setData(shown);
  }, [shown, mainId]);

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
    () =>
      onNewTask(({ id, from }) => {
        filed(id);
        engine.current?.arrived(id, from);
      }),
    [filed],
  );

  // For what is drawn outside the page, such as the toasts.
  useEffect(() => {
    document.body.classList.add("map-open");
    return () => document.body.classList.remove("map-open");
  }, []);

  const isDesktop = useIsDesktop();
  const task = taskId ? (own.find((t) => t.id === taskId) ?? null) : null;
  const close = () => void setTaskId(null);
  // Deleted, or moved to another project: the address stops asking for it.
  useEffect(() => {
    if (taskId && !task) void setTaskId(null);
  }, [taskId, task, setTaskId]);

  const { length: count } = shown.tasks;
  const done = shown.tasks.filter((t) => t.status === "done").length;
  const undated = shown.tasks.filter(
    (t) => t.status !== "done" && !dateOf(t),
  ).length;
  const byId = (id?: string) => shown.tasks.find((t) => t.id === id);
  const small = byId(looked?.id);
  const [linkFrom, linkTo] = [byId(link?.before), byId(link?.then)];

  /** How many cards that show have each tag. */
  const counts = new Map<string, number>();
  const showing = shown.tasks.filter((t) => t.status !== "done" || choices.done);
  for (const { labels, rest } of showing) {
    for (const id of [...labels, ...rest]) {
      // On every card that shows, so it tells none apart.
      if (id === mainId) continue;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  /** The same over all of the project, for the main tags. */
  const mainCounts = new Map<string, number>();
  for (const { labels, rest, status } of all.tasks) {
    if (status === "done") continue;
    for (const id of [...labels, ...rest]) {
      mainCounts.set(id, (mainCounts.get(id) ?? 0) + 1);
    }
  }
  const { layout } = shown;
  const lanes = layout.lanes ?? [];
  const arrange = (some: Partial<typeof layout>) =>
    saves.arrange({ ...layout, ...some });
  const known = new Set(shown.tags.map((t) => t.id));
  const pickedCircles = (layout.circles ?? []).filter((id) => known.has(id));
  // With none picked, the ones on the page are ticked: picking goes on from there.
  const circles = pickedCircles.length
    ? pickedCircles
    : view === "venn"
      ? circlesFor(
          showing.map((t) => [...t.labels, ...t.rest]),
          shown.ranks,
        )
      : [];
  const circleList = (
    <PickTags
      title="Circles"
      about={`Up to ${CIRCLES_MAX}. Where two cross are the tasks with both tags.`}
      tags={shown.tags}
      counts={counts}
      picked={circles}
      max={CIRCLES_MAX}
      onPick={(ids) => arrange({ circles: ids })}
      auto="Pick for me"
    />
  );
  const dividing =
    choices.divide === "tag" && (view === "map" || choices.lanes === "divide");
  const laneKey =
    view === "map" || choices.lanes === "divide"
      ? choices.divide
      : choices.lanes;
  const laneName = IN_LANES.find(([key]) => key === laneKey)![1];
  const laneList = (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="tool" title="How the page is divided">
          {view === "map" ? "Boxes" : "Lanes"}{" "}
          <b className="text-ink">
            {dividing && lanes.length ? `${lanes.length} tags` : laneName}
          </b>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[300px] p-2.5">
        <div
          role="group"
          aria-label={view === "map" ? "Divide by" : "Lanes"}
          className="flex flex-wrap gap-1"
        >
          {(view === "map" ? DIVIDED : IN_LANES).map(([key, name]) => (
            <button
              key={key}
              type="button"
              aria-pressed={key === laneKey}
              onClick={() =>
                choose(
                  key === "links" || key === "none"
                    ? { lanes: key }
                    : { lanes: "divide", divide: key },
                )
              }
              className={`h-8 flex-auto cursor-pointer rounded-md px-3 text-[12.5px] font-semibold ${key === laneKey ? "bg-primary text-background" : "bg-hover text-muted hover:text-ink"}`}
            >
              {name}
            </button>
          ))}
        </div>
        {dividing && (
          <div className="mt-3">
            <PickTags
              title="Only these tags"
              about="The rest goes to one more, Everything else."
              tags={shown.tags}
              counts={counts}
              picked={lanes}
              onPick={(ids) => arrange({ lanes: ids })}
              auto="All of them"
            />
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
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
        {(main.length > 0 || view !== "map") && (
          <div className="flex flex-none items-center gap-1">
            {main.length > 0 && (
              <Segments
                className="main-tags"
                label="Which tasks show"
                options={[
                  ...main.map(({ id, name }) => [id, name] as const),
                  ["all", "All"],
                ]}
                value={mainId ?? "all"}
                onChange={setMain}
              />
            )}
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="tool"
                  title="Which tags have a button here"
                >
                  {main.length ? "…" : "Main tags"}
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-[290px] p-2.5">
                <PickTags
                  title="Main tags"
                  about={`Each one is a button that shows only its tasks. Up to ${MAIN_MAX}.`}
                  tags={all.tags}
                  counts={mainCounts}
                  picked={layout.main ?? []}
                  max={MAIN_MAX}
                  onPick={(ids) => arrange({ main: ids })}
                  auto="Pick for me"
                />
              </PopoverContent>
            </Popover>
          </div>
        )}
        <div className="map-far">
          <div className="track wide-only">
            <i style={{ transform: `scaleX(${count ? done / count : 0})` }} />
          </div>
          <span aria-label={`${done} of ${count} tasks done`}>
            {done}/{count}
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
            <Segments
              className="wide-only"
              label="Card size"
              options={SIZES}
              value={choices.size}
              onChange={(size) => choose({ size })}
            />
          )}
          {view !== "venn" && laneList}
          {view === "timeline" && undated > 0 && (
            <button
              type="button"
              className="tool"
              aria-pressed={choices.tray}
              onClick={() => choose({ tray: !choices.tray })}
              title={
                choices.tray
                  ? "Close the list of what has no days"
                  : "Open the list of what has no days, to drag from"
              }
            >
              No days <small>{undated}</small>
            </button>
          )}
          {view === "venn" && (
            <Popover>
              <PopoverTrigger asChild>
                <button type="button" className="tool">
                  Pick circles
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-[290px] p-2.5">
                {circleList}
              </PopoverContent>
            </Popover>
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
          Drop here for a new tag
        </div>
      </div>

      <div ref={scroller} className="scroller">
        <div ref={world} className="world" />
      </div>
      {!count && (
        <div className="nothing">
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
        {view === "timeline" && picked.length > 1 && (
          <button
            type="button"
            onClick={() => engine.current?.inARow(picked)}
            title="One after the other, by the days they have"
          >
            Link in a row
          </button>
        )}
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
      {asksCircles && (
        <PickCircles
          rect={asksCircles}
          onClose={() => setAsksCircles(undefined)}
        >
          {circleList}
        </PickCircles>
      )}
      {looked && small && engine.current && (
        <TaskCard
          key={small.id}
          rect={looked.rect}
          task={small}
          tasks={shown.tasks}
          tags={shown.tags}
          today={today}
          canEdit={shown.canEdit}
          engine={engine.current}
          onOpen={() => void setTaskId(small.id)}
          onDay={(rect) => setAsksDay({ ids: [small.id], rect })}
          onClose={() => setLooked(undefined)}
        />
      )}
      {link && linkFrom && linkTo && (
        <LinkMenu
          rect={link.rect}
          before={linkFrom.title}
          then={linkTo.title}
          onFlip={() => engine.current?.flip(link.before, link.then)}
          onCut={() => engine.current?.cut(link.before, link.then)}
          onClose={() => setLink(undefined)}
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
