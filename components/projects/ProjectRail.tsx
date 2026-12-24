"use client";

import { useEffect, useRef } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { CSS as DragCSS } from "@dnd-kit/utilities";
import type { Project, Task } from "@/lib/schemas";
import { projectProgress } from "@/lib/metrics";
import { NewProjectCard } from "@/components/projects/NewProjectCard";
import { ScrollHint } from "@/components/ui/scroll-hint";
import { Board as BoardIcon, JiraMark, Users } from "@/components/icons";
import { SpaceLink } from "@/components/shell/NavigationPending";
import { cn } from "@/lib/utils";
import { hrefWithLife, type LifeView } from "@/lib/life-area";
import type { LifeArea } from "@/lib/types";
import { iso } from "@/lib/date";
import { isViewOnly } from "@/lib/sharing/rules";
import { projectSaid } from "@/lib/task-dates";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { paint } from "@/lib/themes";
import { useIsDesktop } from "@/lib/use-media-query";
import { useWheelSideways } from "@/lib/use-wheel-sideways";

/**
 * The strip of project cards above the board. A card opens the project's own
 * page, the button in its corner puts its board below, and while a kanban card
 * is in hand it is the drop target that moves a task into it. On a phone the
 * cards are the tabs of the board under them, with no room for the button.
 *
 * `droppable` is off unless this is rendered inside the board's DndContext,
 * since useDroppable outside one would register nothing and quietly do nothing.
 * `sortable` rides on the same context: a card can then be dragged onto
 * another card to take its place in the rail.
 */
export function ProjectRail({
  projects,
  tasks,
  selectedId,
  onSelect,
  lifeArea,
  lifeView,
  droppable = false,
  sortable = false,
  onFromJira,
}: {
  projects: Project[];
  tasks: Task[];
  selectedId?: string;
  onSelect: (id: string) => void;
  lifeArea: LifeArea;
  lifeView: LifeView;
  droppable?: boolean;
  sortable?: boolean;
  /** Opens the sheet that brings tickets in. Left out when no Jira is connected, and then there is no card. */
  onFromJira?: () => void;
}) {
  const railRef = useRef<HTMLDivElement>(null);
  useWheelSideways(railRef);

  // Keep the selected card on screen. A project created from the end of the
  // rail lands first under "Newest", scrolled out of view, so it read as a card
  // that could not be clicked. Runs again when the list grows, since the new
  // card can arrive after the selection does.
  useEffect(() => {
    const rail = railRef.current;
    if (!rail || !selectedId) return;
    const card = rail.querySelector<HTMLElement>(
      `[data-project-id="${CSS.escape(selectedId)}"]`,
    );
    if (!card) return;
    const c = card.getBoundingClientRect();
    const r = rail.getBoundingClientRect();
    if (c.left >= r.left && c.right <= r.right) return;
    // Always to the card's start edge: on a touch screen the cards snap by
    // their start, so lining up the right edge would get snapped somewhere else.
    rail.scrollBy({ left: c.left - r.left, behavior: "smooth" });
  }, [selectedId, projects.length]);

  return (
    <div className="relative lg:mb-4">
      <div
        ref={railRef}
        // Snapping is for fingers: a wheel's small moves get pulled back to a card's edge.
        className="flex gap-2 overflow-x-auto max-lg:[scrollbar-width:none] lg:pb-1 lg:[scrollbar-width:thin] pointer-coarse:snap-x"
      >
        {projects.map((p) => (
          <ProjectRailCard
            key={p.id}
            project={p}
            href={hrefWithLife(`/projects/${p.id}`, lifeView)}
            progress={projectProgress(p.id, tasks)}
            active={p.id === selectedId}
            droppable={droppable}
            sortable={droppable && sortable}
            onSelect={() => onSelect(p.id)}
          />
        ))}
        {/* Narrow screens only: a wide one has both doors beside the page's title. */}
        <NewProjectCard
          lifeArea={lifeArea}
          onCreated={(id) => onSelect(id)}
          className="min-h-10 min-w-[124px] shrink-0 flex-row px-3 py-1 lg:hidden"
        />
        {onFromJira && (
          <FromJiraCard onClick={onFromJira} className="min-h-10 min-w-[124px] shrink-0 flex-row px-3 py-1 lg:hidden" />
        )}
      </div>
      <ScrollHint targetRef={railRef} direction="right" className="max-lg:hidden" />
    </div>
  );
}

/** The door to bringing tickets in, drawn like the New project card beside it. */
export function FromJiraCard({
  onClick,
  className,
}: {
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex min-h-[88px] min-w-[160px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[11px] border border-dashed border-border bg-surface/50 p-[11px_14px] text-faint transition-colors hover:border-faint2 hover:bg-surface hover:text-muted",
        className,
      )}
    >
      <JiraMark className="h-4 w-4 text-jira" />
      <span className="text-[12px] font-semibold">From Jira</span>
    </button>
  );
}

/** The whole card answers a click, and the button in its corner lies over this. */
const OVER_CARD = "!absolute inset-0 cursor-pointer rounded-[inherit]";

function ProjectRailCard({
  project: p,
  href,
  progress: prog,
  active,
  droppable,
  sortable,
  onSelect,
}: {
  project: Project;
  href: string;
  progress: { progress: number; label: string };
  active: boolean;
  droppable: boolean;
  sortable: boolean;
  onSelect: () => void;
}) {
  const {
    setNodeRef: setDropRef,
    isOver: somethingOver,
    active: dragged,
  } = useDroppable({
    id: `project-card:${p.id}`,
    disabled: !droppable,
    data: { type: "project-card", projectId: p.id },
  });
  const {
    setNodeRef: setDragRef,
    listeners,
    transform,
    isDragging,
  } = useDraggable({
    id: `project-drag:${p.id}`,
    disabled: !sortable,
    data: { type: "project-drag", projectId: p.id },
  });
  // Pointer and touch only. The key handler would take Enter and Space away from the button, which is how a keyboard picks a project.
  const { onKeyDown: _keyboardDrag, ...pointerListeners } = listeners ?? {};
  void _keyboardDrag;

  // What is over this card decides what the card says: a task is moving in, another project is taking this place.
  const projectDrag = dragged?.data.current?.type === "project-drag";
  const isOver = somethingOver && !projectDrag;
  const takingPlace =
    somethingOver && projectDrag && dragged?.data.current?.projectId !== p.id;

  const isDesktop = useIsDesktop();
  const timeZone = useTimezone();
  const left = projectSaid(p, iso(new Date(), timeZone), prog.progress === 100);

  // Two or more once somebody else is in it; a link nobody used yet does not count.
  const people = p.sharing?.people.length ?? 1;

  // The browser still fires a click on the card a drag ends on; swallow it so letting go never switches project.
  const justDragged = useRef(false);
  useEffect(() => {
    if (isDragging) {
      justDragged.current = true;
      return;
    }
    if (!justDragged.current) return;
    const t = window.setTimeout(() => {
      justDragged.current = false;
    }, 150);
    return () => window.clearTimeout(t);
  }, [isDragging]);

  return (
    <div
      ref={
        droppable
          ? (node) => {
              setDropRef(node);
              setDragRef(node);
            }
          : undefined
      }
      data-project-id={p.id}
      {...(sortable ? pointerListeners : {})}
      className={cn(
        "relative min-w-[160px] max-w-[240px] shrink-0 snap-start cursor-pointer rounded-[11px] max-lg:h-10 max-lg:min-w-0 max-lg:max-w-[80%] max-lg:px-3 max-lg:py-1 border-[1.5px] p-[11px_14px] text-left transition-all hover:border-faint2",
        active ? "" : "border-border bg-surface",
        // A task is hovering over this card — say so loudly, since the card
        // otherwise looks identical to the one you're dragging away from.
        isOver && "scale-[1.02] border-dashed shadow-[2px_2px_0_var(--shadow)]",
        takingPlace && "ring-2 ring-primary ring-offset-1 ring-offset-background",
        // In the hand: above its neighbours, and following the pointer with no easing.
        isDragging &&
          "z-20 cursor-grabbing shadow-[3px_3px_0_var(--shadow)] transition-none",
      )}
      style={{
        ...(active || isOver
          ? {
              borderColor: paint(p.color),
              background: paint(p.color, isOver ? 0.16 : 0.06),
            }
          : {}),
        ...(transform ? { transform: DragCSS.Translate.toString(transform) } : {}),
      }}
    >
      {isDesktop ? (
        <SpaceLink
          href={href}
          aria-label={p.title}
          title={p.title}
          draggable={false}
          onClick={(e) => {
            if (justDragged.current) e.preventDefault();
          }}
          className={OVER_CARD}
        />
      ) : (
        <button
          type="button"
          aria-label={p.title}
          aria-pressed={active}
          onClick={() => {
            if (!justDragged.current) onSelect();
          }}
          className={OVER_CARD}
        />
      )}
      <div className="mb-2 flex items-center gap-1.5 text-[13.5px] font-bold max-lg:mb-0">
        <span
          className="h-[9px] w-[9px] shrink-0 rounded-[2px]"
          style={{ background: paint(p.color) }}
        />
        <span className="min-w-0 truncate">{p.title}</span>
        {active && <span className="font-mono text-[10px] text-muted lg:hidden">{prog.progress}%</span>}
        {people > 1 && (
          <span
            title={`${people} people`}
            className="ml-auto flex shrink-0 items-center gap-1 pl-1 font-mono text-[10px] font-medium text-faint"
          >
            <Users aria-hidden className="size-3" strokeWidth={2.2} />
            <span className="sr-only">Shared, </span>
            {people}
            <span className="sr-only"> people</span>
          </span>
        )}
        {isDesktop && (
          <button
            type="button"
            aria-pressed={active}
            aria-label={`Board of ${p.title}`}
            title={active ? "This board is open below" : "Open its board below"}
            onClick={() => {
              if (!justDragged.current) onSelect();
            }}
            className={cn(
              "relative -my-1 -mr-1.5 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors",
              people > 1 ? "" : "ml-auto",
              active ? "text-ink" : "text-faint2 hover:bg-hover hover:text-ink",
            )}
            style={active ? { background: paint(p.color, 0.18) } : undefined}
          >
            <BoardIcon className="size-3.5" />
          </button>
        )}
      </div>
      <div className="mb-1.5 h-1.5 overflow-hidden max-lg:hidden rounded-full bg-border2">
        <div
          className="h-full transition-[width] duration-300"
          style={{ width: `${prog.progress}%`, background: paint(p.color) }}
        />
      </div>
      <div className="flex justify-between font-mono text-[10px] text-faint max-lg:hidden">
        <span>
          {!isOver
            ? prog.label
            : isViewOnly(p)
              ? "you can only view it"
              : "drop to move here"}
        </span>
        {left && !isOver && (
          <span className={left.late ? "text-[color:var(--prio-high-ink)]" : ""}>
            {left.text.toLowerCase()}
          </span>
        )}
        <span>{prog.progress}%</span>
      </div>
    </div>
  );
}
