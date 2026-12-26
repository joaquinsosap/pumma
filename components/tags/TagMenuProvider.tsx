"use client";

import { useMenuPress } from "@/lib/use-menu-press";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  useMemo,
} from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  CheckSquare,
  ListChecks,
  Minus,
  Plus,
  Square,
  Trash2,
} from "@/components/icons";
import type { Tag, ShellTask, ShellNote, TaskSharing } from "@/lib/schemas";
import type { EntityLifeArea } from "@/lib/types";
import {
  bulkToggleEntityTag,
  toggleEntityTag,
  type TaggableEntity,
} from "@/lib/actions/tags";
import {
  bulkUpdateTasks,
  deleteTaskAction,
  undoDeleteTask,
} from "@/lib/actions/tasks";
import { deleteNoteAction } from "@/lib/actions/notes";
import { removalKey, useRemoval } from "@/components/shell/RemovalProvider";
import { addTagAction } from "@/lib/actions/settings";
import { addDays, iso } from "@/lib/date";
import { selectionTagState as getSelectionTagState, tagsByUsage } from "@/lib/metrics";
import { isLifeTag, SPECIAL_LIFE_TAGS } from "@/lib/life-area-sync";
import { toast } from "sonner";
import { trySave } from "@/lib/try-save";
import { isTutorialActive } from "@/lib/tutorial-lock";
import { cn } from "@/lib/utils";
import {
  withSingleProjectTag,
  projectIdFromTags,
  tagsUsedInProject,
} from "@/lib/project-tags";
import { paint } from "@/lib/themes";
import { CalmRows } from "@/components/tags/CalmRows";
import { canCreateTag, filterTagsByName, tagQuery } from "@/lib/tag-suggest";
import { isReservedTagName } from "@/lib/omni-reserved";
import {
  capturableTags,
  taskRefusal,
  VIEW_ONLY,
} from "@/lib/sharing/rules";

/**
 * Multi-select, offered by whoever opened the menu. On a phone this menu IS
 * the long-press menu, so these two items are how selection works without a
 * keyboard: "Select" is ctrl-click, "Select through here" is shift-click.
 */
export type MenuSelection = {
  selected: boolean;
  /** True when something is already selected, so a range has an anchor. */
  active: boolean;
  /**
   * Every id currently selected.
   *
   * What a bulk action in this menu applies to — but only when the row you
   * right-clicked is one of them. Right-clicking OUTSIDE the selection is a
   * question about that row, not about the selection, and quietly retargeting
   * a "set to high" at four other tasks would be the worst kind of surprise.
   */
  ids: string[];
  onToggle: () => void;
  onThrough: () => void;
};

/** A row a surface adds to its own menu, above Delete: a note's Hide. */
export type MenuAction = {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
};

/** What a bulk row in this menu will act on, and how to say so. */
const PRIORITIES: { value: "low" | "med" | "high"; label: string; ink: string }[] =
  [
    { value: "low", label: "Low", ink: "var(--prio-low)" },
    { value: "med", label: "Mid", ink: "var(--prio-med)" },
    { value: "high", label: "High", ink: "var(--prio-high)" },
  ];

type TagTarget = {
  entity: TaggableEntity;
  id: string;
  tagIds: string[];
  lifeArea: EntityLifeArea;
  /** Set by surfaces that want the project's usual tags offered first. */
  projectId?: string | null;
  /** A task in a shared project: what may be done with it. */
  shared?: TaskSharing;
  x: number;
  y: number;
  selection?: MenuSelection;
  actions?: MenuAction[];
};

type TagMenuContextValue = {
  /**
   * The row the open menu points at, or null.
   *
   * Rows read this to mark themselves while the menu is up. Without it a
   * right-click on an unselected row in a list of forty gives no clue which
   * one the menu is about to act on.
   */
  activeId: string | null;
  /** Tasks changed from this menu whose change is not on screen yet: their rows step back. */
  changing: ReadonlySet<string>;
  open: (target: Omit<TagTarget, "x" | "y"> & { x: number; y: number }) => void;
  /** Dismiss it — used when the thing it points at is about to move away. */
  close: () => void;
  /**
   * Tell the menu a drag is in flight. On a phone a long press both opens this
   * menu and arms a drag, so without this the menu ends up hovering over the
   * board pointing at a card that has since moved somewhere else.
   */
  setDragActive: (active: boolean) => void;
};

const TagMenuContext = createContext<TagMenuContextValue | null>(null);

const NONE: ReadonlySet<string> = new Set();

/** One change from the menu, until the page with it is drawn. */
type Touch = {
  ids: string[];
  /** The tasks as they were when its save was answered: the page after them has it. Null while the save is out. */
  from: ShellTask[] | null;
};

export function useTagMenu() {
  const ctx = useContext(TagMenuContext);
  if (!ctx) {
    throw new Error("useTagMenu must be used within TagMenuProvider");
  }
  return ctx;
}

export function TagMenuProvider({
  tags,
  tasks,
  notes,
  children,
}: {
  tags: Tag[];
  tasks: ShellTask[];
  notes: ShellNote[];
  children: ReactNode;
}) {
  const router = useRouter();
  const { remove } = useRemoval();
  const menuRef = useRef<HTMLDivElement>(null);
  const dirtyRef = useRef(false);
  const [menu, setMenu] = useState<TagTarget | null>(null);
  const [menuTags, setMenuTags] = useState<Tag[]>([]);
  const [projectTags, setProjectTags] = useState<Tag[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [newTag, setNewTag] = useState("");
  const [pending, setPending] = useState(false);
  const [touches, setTouches] = useState<Touch[]>([]);
  const tasksNow = useRef(tasks);
  useLayoutEffect(() => {
    tasksNow.current = tasks;
  }, [tasks]);

  /** Called with the ids of a change, gives back what to call with its answer. */
  const touch = (ids: string[]) => {
    const sent: Touch = { ids, from: null };
    setTouches((all) => [...all, sent]);
    return (ok: boolean) => {
      const from = tasksNow.current;
      // Refused or lost: nothing moves, and the rows get their full colour back.
      setTouches((all) =>
        ok
          ? all.map((t) => (t === sent ? { ids, from } : t))
          : all.filter((t) => t !== sent),
      );
    };
  };
  const { landed, changing } = useMemo(() => {
    const here = touches.filter((t) => !menu && t.from && t.from !== tasks);
    const idsOf = (some: Touch[]) =>
      some.length ? new Set(some.flatMap((t) => t.ids)) : NONE;
    return {
      landed: idsOf(here),
      changing: idsOf(
        touches.filter(
          (t) => !here.includes(t) && !(menu && t.ids.includes(menu.id)),
        ),
      ),
    };
  }, [touches, menu, tasks]);
  const forgetLanded = () =>
    setTouches((all) => all.filter((t) => !t.from || t.from === tasks));

  useEffect(() => {
    if (menu) {
      setTagIds(menu.tagIds);
    }
  }, [menu]);

  const dragActiveRef = useRef(false);

  const close = useCallback(() => {
    setMenu(null);
    setMenuTags([]);
    setProjectTags([]);
    setNewTag("");
    if (dirtyRef.current) {
      dirtyRef.current = false;
      router.refresh();
    }
  }, [router]);

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTutorialActive()) return;
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu, close]);

  const setDragActive = useCallback(
    (active: boolean) => {
      dragActiveRef.current = active;
      // The press that armed the drag may already have opened the menu.
      if (active) close();
    },
    [close],
  );

  // A drag cannot outlive the pointer being down. dnd-kit normally tells us
  // when one ends, but not if its DndContext unmounts mid-drag (a route change,
  // a regrouped list) — and a flag left stuck at true silently swallows every
  // context menu in the app from then on. Releasing the pointer clears it
  // whatever happened, which still leaves the flag set for the whole of a
  // touch long-press: that press is exactly what it's there to suppress.
  useEffect(() => {
    const release = () => {
      dragActiveRef.current = false;
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
  }, []);

  const open = useCallback(
    (target: TagTarget) => {
      // A long press that turned into a drag isn't a request for the menu.
      if (dragActiveRef.current) return;
      // Drop whatever the press already selected. `select-none` stops a
      // selection STARTING on these rows, but a press that began a fraction
      // outside one, or on a child that re-enables selection, can still leave
      // a live range behind — and it survives the menu opening on top of it.
      window.getSelection?.()?.removeAllRanges();
      dirtyRef.current = false;
      setMenu(target);
      setTagIds(target.tagIds);
      const usable = capturableTags(tags, target.entity === "task");
      setMenuTags(tagsByUsage(usable, tasks, notes));
      setProjectTags(
        target.projectId
          ? tagsUsedInProject(usable, tasks, target.projectId)
          : [],
      );
      setNewTag("");
    },
    [tags, tasks, notes],
  );

  /**
   * Tagging across a selection.
   *
   * The bulk rows above (priority, due) always respected the selection; the
   * tag rows did not, because they called the single-target action with
   * `menu.id` and never looked at it. Right-clicking four selected tasks and
   * picking a tag quietly tagged one.
   *
   * Tri-state, because a selection is rarely uniform: the tick shows only
   * when EVERY selected row already carries the tag. Clicking when some do
   * adds it to the rest (the useful reading of a half-filled box), and only
   * a full house removes it.
   */
  const selectionIds =
    menu?.selection?.selected && menu.selection.ids.length > 1
      ? menu.selection.ids
      : null;

  const selectionTagState = useMemo(
    () => selectionIds
      ? getSelectionTagState(tasks, selectionIds)
      : (id: string) => tagIds.includes(id) ? "all" : "none",
    [tasks, selectionIds, tagIds],
  );

  const toggleAcrossSelection = async (tagId: string) => {
    if (!menu || !selectionIds || pending) return;
    const apply = selectionTagState(tagId) !== "all";
    const answered = menu.entity === "task" ? touch(selectionIds) : null;
    setPending(true);
    const res = await trySave(() =>
      bulkToggleEntityTag({
        entity: menu.entity,
        ids: selectionIds,
        tagId,
        apply,
      }),
    );
    setPending(false);
    answered?.(Boolean(res?.ok));
    if (!res?.ok) return;
    const { changed, failed, error, said } = res.data ?? {
      changed: 0,
      failed: 0,
    };
    dirtyRef.current = true;
    const name = tags.find((t) => t.id === tagId)?.name ?? "tag";
    if (failed && error) {
      toast.warning(`${changed} updated, ${failed} refused: ${error}`);
    } else if (changed) {
      toast.success(
        `${apply ? "Tagged" : "Untagged"} #${name} · ${changed} ${
          changed === 1 ? "item" : "items"
        }`,
        { description: said },
      );
    } else {
      toast.info(`Already ${apply ? "tagged" : "untagged"}`);
    }
    // A project tag moves everything it touched, so the open menu is now
    // pointing at rows that have gone elsewhere.
    if (tags.find((t) => t.id === tagId)?.projectId) close();
    router.refresh();
  };

  const toggle = async (tagId: string) => {
    if (selectionIds) return toggleAcrossSelection(tagId);
    if (!menu || pending) return;
    setPending(true);
    const applied = !tagIds.includes(tagId);
    let nextTagIds = applied
      ? [...tagIds, tagId]
      : tagIds.filter((id) => id !== tagId);
    // The server files the task under the project this tag belongs to and
    // drops any other project's tags. Mirror it, or the ticks would show a
    // state that lasts only until the next render.
    nextTagIds = withSingleProjectTag(
      nextTagIds,
      projectIdFromTags(nextTagIds, tags),
      tags,
    );
    setTagIds(nextTagIds);
    const answered = menu.entity === "task" ? touch([menu.id]) : null;
    const res = await trySave(
      () => toggleEntityTag(menu.entity, menu.id, tagId, applied),
      () => setTagIds(menu.tagIds),
    );
    setPending(false);
    answered?.(Boolean(res?.ok));
    if (!res?.ok) return;
    dirtyRef.current = true;
    if (res.data?.said) toast(res.data.said);

    // Picking another project's tag moves the task: its project, its life tags
    // and its other project tags all change at once. The menu was opened
    // against the old version, so keeping it up would show stale ticks against
    // a row that has already moved.
    const moved = tags.find((t) => t.id === tagId)?.projectId;
    if (moved) close();
  };

  // The menu closes and the row leaves its list at once; the toast, with UNDO
  // for a task, follows the server's yes, and a no brings the row back.
  const handleDelete = () => {
    if (!menu || pending) return;
    const { entity, id } = menu;
    // Only tasks and notes open this menu.
    if (entity !== "task" && entity !== "note") return;
    close();
    if (entity === "note") {
      remove(
        removalKey.note(id),
        () => deleteNoteAction(id),
        () => toast.success("Note deleted"),
      );
      return;
    }
    remove(
      removalKey.task(id),
      () => deleteTaskAction(id),
      (res) => {
        // JSON, not the object: undoDeleteTask parses a string, and handing it
        // the raw snapshot made UNDO fail silently.
        const undoSnapshot = res.undo
          ? JSON.stringify(res.undo.snapshot)
          : undefined;
        toast.success("Task deleted", {
          action: undoSnapshot
            ? {
                label: "UNDO",
                onClick: async () => {
                  const undone = await trySave(() =>
                    undoDeleteTask(undoSnapshot),
                  );
                  if (undone) router.refresh();
                },
              }
            : undefined,
        });
      },
    );
  };

  // Typed names go through toggle, like a click, so a selection gets the tag too.
  const handleAddTag = async () => {
    const name = tagQuery(newTag);
    if (!name || !menu || pending) return;
    const existing = menuTags.find((t) => t.name.toLowerCase() === name);
    if (existing) {
      setNewTag("");
      if (selectionTagState(existing.id) !== "all") await toggle(existing.id);
      return;
    }
    setPending(true);
    const res = await trySave(() => addTagAction(name));
    setPending(false);
    if (!res?.ok || !res.data) return;
    const made = res.data;
    setMenuTags((prev) => [...prev, made]);
    setNewTag("");
    await toggle(made.id);
  };

  // What the menu is about, when it is all in somebody else's project: only
  // that project's tags go on it, and somebody who can only look changes nothing.
  // The row says so for itself: the frame's own list can be on another side of life.
  const about =
    menu?.entity === "task"
      ? (selectionIds ?? [menu.id]).map((id) => {
          const known = tasks.find((t) => t.id === id);
          return id === menu.id || !known
            ? {
                shared: menu.shared ?? known?.shared,
                projectId: menu.projectId ?? known?.projectId ?? null,
              }
            : known;
        })
      : [];
  const theirs = about.length > 0 && about.every((t) => t.shared?.owner);
  const viewOnly = theirs && about.every((t) => !t.shared?.edit);
  const theirTags =
    theirs && about.every((t) => t.projectId === about[0].projectId)
      ? tags.filter((t) => t.shared && t.projectId === about[0].projectId)
      : [];
  // Delete is about the row under the pointer, selection or not.
  const pointed = tasks.find((t) => t.id === menu?.id);
  const canDelete = !taskRefusal(
    { shared: menu?.shared ?? pointed?.shared },
    "remove",
  );

  // Life tags are the personal/work split, not labels — they get their own
  // outlined box so they read as a different kind of thing, while still being
  // tags you toggle rather than a separate control.
  const lifeTags = menu && !theirs
    ? SPECIAL_LIFE_TAGS.map((name) =>
        menuTags.find((t) => t.name.toLowerCase() === name),
      ).filter((t): t is NonNullable<typeof t> => Boolean(t))
    : [];
  // The project's usual tags sit above the full list, so they leave it.
  const ranked = menu
    ? menuTags.filter(
        (t) => !isLifeTag(t.name) && !projectTags.some((p) => p.id === t.id),
      )
    : [];
  const shownProject = theirs ? theirTags : filterTagsByName(projectTags, newTag);
  const shownRanked = theirs ? [] : filterTagsByName(ranked, newTag);
  const offerCreate = !theirs && canCreateTag(menuTags, newTag);
  // Enter: the tag of that exact name, else the first one listed, else a new one.
  const pickTyped = () => {
    const q = tagQuery(newTag);
    if (!q) return;
    if (menuTags.some((t) => t.name.toLowerCase() === q)) {
      void handleAddTag();
      return;
    }
    const first = shownProject[0] ?? shownRanked[0];
    if (first) {
      void toggle(first.id);
      setNewTag("");
      return;
    }
    if (offerCreate) void handleAddTag();
  };

  const tagRow = (tag: Tag) => {
    const state = selectionTagState(tag.id);
    return (
      <button
        key={tag.id}
        type="button"
        disabled={pending}
        onClick={() => toggle(tag.id)}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-ink hover:bg-hover disabled:opacity-50"
      >
        <span
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ background: paint(tag.color) }}
        />
        <span className="min-w-0 flex-1 truncate">{tag.name}</span>
        <TagMark state={state} />
      </button>
    );
  };

  // Placed once drawn, by its real height: an estimate of the rows ran a task menu off the bottom of the screen.
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el || !menu) return;
    const h = el.offsetHeight;
    // Prefer opening at the point you pressed. When the menu will not fit
    // below it, put it ABOVE the point rather than sliding it down the
    // screen: pressing something near the bottom used to throw the menu
    // to a fixed spot far from the row it belongs to, which reads as the
    // menu having nothing to do with what you pressed.
    const top = menu.y + h + 8 <= window.innerHeight ? menu.y : menu.y - h - 8;
    el.style.top = `${Math.max(8, top)}px`;
    // On open only: typing shrinks the list, and moving then slid the box out from under the caret.
  }, [menu]);

  const pos = menu
    ? {
        left: Math.max(8, Math.min(menu.x, window.innerWidth - 200 - 8)),
        // A menu taller than the screen scrolls instead of hiding Create and Delete.
        maxHeight: window.innerHeight - 16,
      }
    : null;

  /**
   * What the bulk rows act on.
   *
   * The selection only counts when the right-clicked row is IN it. Outside it,
   * the menu is a question about that one row.
   */
  const bulkTargets =
    menu?.selection?.selected && menu.selection.ids.length
      ? menu.selection.ids
      : menu
        ? [menu.id]
        : [];

  const applyBulk = (
    patch: Omit<Parameters<typeof bulkUpdateTasks>[0], "ids">,
    label: string,
  ) => {
    if (!menu || bulkTargets.length === 0) return;
    const ids = bulkTargets;
    setPending(true);
    const answered = touch(ids);
    close();
    void (async () => {
      const res = await trySave(() => bulkUpdateTasks({ ids, ...patch }));
      setPending(false);
      answered(Boolean(res?.ok));
      if (!res?.ok) return;
      const { updated, refused, why } = res.data ?? {
        updated: ids.length,
        refused: 0,
        why: null,
      };
      if (refused && why) {
        toast.warning(updated ? `${updated} updated, ${refused} refused: ${why}` : why);
      } else {
        toast.success(ids.length > 1 ? `${label} · ${ids.length} tasks` : label);
      }
      router.refresh();
    })();
  };

  const tagMenuValue = useMemo(
    () => ({
      activeId: menu?.id ?? null,
      changing,
      open,
      close,
      setDragActive,
    }),
    [menu?.id, changing, open, close, setDragActive],
  );

  return (
    <TagMenuContext.Provider value={tagMenuValue}>
      <CalmRows landed={landed} onLanded={forgetLanded}>
        {children}
      </CalmRows>
      {menu && pos && (
        <>
          {/* The backdrop and the menu both refuse selection.
              A long press is the browser's own "select a word" gesture, so by
              the time our timer fires a selection may already be forming. It
              then extends across whatever the finger passes over, which is
              this menu, and picking an item turns into dragging over its
              text. The row was already select-none; these two were not. */}
          <div
            className="fixed inset-0 z-[100] select-none [-webkit-touch-callout:none]"
            onClick={close}
            onContextMenu={(e) => {
              e.preventDefault();
              close();
            }}
          />
          <div
            ref={menuRef}
            className="pumma-floating fixed z-[101] w-[200px] select-none overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-lg [-ms-overflow-style:none] [-webkit-touch-callout:none] [scrollbar-width:none]"
            style={{ left: pos.left, maxHeight: pos.maxHeight }}
            onContextMenu={(e) => e.preventDefault()}
          >
            {/* Priority and due, at the top, because they are the two things
                anybody opens this menu to change and they were both a trip to
                the detail panel away.

                They act on the SELECTION when the row you right-clicked is
                part of it, and on that row alone when it is not. Silently
                retargeting a "set to high" at four other tasks because
                something was selected elsewhere would be the worst kind of
                surprise, so the count is spelled out above them. */}
            {viewOnly && (
              <p className="m-0 px-2 py-1.5 text-[11px] leading-snug text-faint">
                {VIEW_ONLY}
              </p>
            )}
            {menu.entity === "task" && !viewOnly && (
              <div className="mb-1 border-b border-border2 pb-1">
                {bulkTargets.length > 1 && (
                  <p className="m-0 px-2 pb-1 pt-0.5 font-mono text-[10px] uppercase tracking-widest text-faint2">
                    {bulkTargets.length} selected
                  </p>
                )}
                <div className="flex items-center gap-1 px-1 pb-1">
                  {PRIORITIES.map((p) => (
                    <button
                      key={p.value}
                      type="button"
                      disabled={pending}
                      onClick={() => applyBulk({ priority: p.value }, p.label)}
                      className="flex flex-1 items-center justify-center gap-1 rounded-md border border-border px-1.5 py-1 font-mono text-[10.5px] font-bold uppercase transition-colors hover:bg-hover disabled:opacity-50"
                      style={{ color: p.ink }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1 px-1">
                  {[
                    { label: "Today", patch: { day: iso() } },
                    { label: "Tomorrow", patch: { day: iso(addDays(1)) } },
                    {
                      label: "Clear",
                      patch: { due: null, start: null, end: null },
                    },
                  ].map((d) => (
                    <button
                      key={d.label}
                      type="button"
                      disabled={pending}
                      onClick={() => applyBulk(d.patch, d.label)}
                      className="flex flex-1 items-center justify-center rounded-md border border-border px-1.5 py-1 font-mono text-[10.5px] text-muted transition-colors hover:bg-hover hover:text-ink disabled:opacity-50"
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {menu.selection && (
              <div className="mb-1 border-b border-border2 pb-1">
                <button
                  type="button"
                  onClick={() => {
                    menu.selection!.onToggle();
                    close();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-ink transition-colors hover:bg-hover"
                >
                  {menu.selection.selected ? (
                    <CheckSquare className="h-3.5 w-3.5 text-primary" />
                  ) : (
                    <Square className="h-3.5 w-3.5 text-faint" />
                  )}
                  {menu.selection.selected ? "Deselect" : "Select"}
                </button>
                <button
                  type="button"
                  disabled={!menu.selection.active}
                  onClick={() => {
                    menu.selection!.onThrough();
                    close();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-ink transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:text-faint2 disabled:hover:bg-transparent"
                  title={
                    menu.selection.active
                      ? undefined
                      : "Select one first, then pick the far end"
                  }
                >
                  <ListChecks className="h-3.5 w-3.5 text-faint" />
                  Select through here
                </button>
              </div>
            )}
            {lifeTags.length > 0 && (
              <div className="mb-1 rounded-md border border-dashed border-border2 bg-surface2/50 p-1">
                <div className="px-1 pb-0.5 pt-0.5 font-mono text-[9px] font-medium tracking-widest text-faint2">
                  LIFE AREA
                </div>
                {lifeTags.map((tag) => {
                  const state = selectionTagState(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      disabled={pending}
                      onClick={() => toggle(tag.id)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[12px] transition-colors hover:bg-hover disabled:opacity-50",
                        state === "all" ? "font-semibold text-ink" : "text-muted",
                      )}
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ background: paint(tag.color) }}
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {tag.name}
                      </span>
                      <TagMark state={state} />
                    </button>
                  );
                })}
              </div>
            )}
            {!theirs && (
            <div className="px-1 pb-1 pt-0.5">
              <input
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    pickTyped();
                  } else if (e.key === "Escape" && newTag) {
                    // The first Escape clears the box, the next one closes the menu.
                    e.stopPropagation();
                    setNewTag("");
                  }
                }}
                placeholder="type a tag"
                aria-label="Find or make a tag"
                className="w-full select-text rounded-md border border-border bg-surface2 px-2 py-1 font-mono text-[11px] outline-none focus:border-faint"
              />
            </div>
            )}
            {shownProject.length > 0 && !viewOnly && (
              <>
                <div className="px-2 py-1.5 font-mono text-[9px] font-medium tracking-widest text-faint2">
                  {theirs ? "TAGS OF THIS PROJECT" : "USED IN THIS PROJECT"}
                </div>
                {shownProject.map(tagRow)}
              </>
            )}
            {shownProject.length > 0 && shownRanked.length > 0 && (
              <div className="px-2 py-1.5 font-mono text-[9px] font-medium tracking-widest text-faint2">
                TAG
              </div>
            )}
            <div className="max-h-[220px] overflow-y-auto [-ms-overflow-style:none] [scrollbar-width:none]">
              {!theirs &&
                shownRanked.length === 0 &&
                shownProject.length === 0 &&
                !offerCreate &&
                !menuTags.some((t) => t.name.toLowerCase() === tagQuery(newTag)) && (
                  <p className="px-2 py-1.5 text-[11px] text-faint">
                    {!tagQuery(newTag)
                      ? "No tags yet"
                      : isReservedTagName(tagQuery(newTag))
                        ? "That word is kept for dates and priorities"
                        : "No tag by that name"}
                  </p>
                )}
              {shownRanked.map(tagRow)}
              {offerCreate && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => void handleAddTag()}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-muted hover:bg-hover disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 truncate">
                    Create &ldquo;{tagQuery(newTag)}&rdquo;
                  </span>
                </button>
              )}
            </div>
            {(canDelete || Boolean(menu.actions?.length)) && (
            <div className="mt-1 border-t border-border2 pt-1">
              {menu.actions?.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    close();
                    action.onSelect();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-ink transition-colors hover:bg-hover disabled:opacity-50 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0 [&_svg]:text-muted"
                >
                  {action.icon}
                  {action.label}
                </button>
              ))}
              {canDelete && (
              <button
                type="button"
                disabled={pending}
                onClick={() => void handleDelete()}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-tasks transition-colors hover:bg-tasks/10 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete {menu.entity}
              </button>
              )}
            </div>
            )}
          </div>
        </>
      )}
    </TagMenuContext.Provider>
  );
}

export function Taggable({
  entity,
  id,
  tagIds,
  lifeArea,
  shared,
  className,
  style,
  children,
  onClick,
  selection,
  onContextSelect,
  actions,
}: {
  entity: TaggableEntity;
  id: string;
  tagIds: string[];
  lifeArea: EntityLifeArea;
  /** The task's own: what may be done with it in a shared project. */
  shared?: TaskSharing;
  className?: string;
  /** Inline overrides for things a utility class cannot win, such as a
   *  border-left colour competing with the border-color shorthand. */
  style?: React.CSSProperties;
  children: ReactNode;
  /** Gets the event so callers can read ctrl/shift off the click. */
  onClick?: (e: React.MouseEvent) => void;
  selection?: MenuSelection;
  /**
   * For surfaces with no multi-select, like notes.
   *
   * There, "which one is this menu about" cannot be answered with a lighter
   * shade of selected, because there is no selected. So the right-click just
   * makes it the open one, which is both the answer and what you were
   * probably about to do anyway.
   */
  onContextSelect?: () => void;
  /** Rows of this surface's own, drawn above Delete. */
  actions?: MenuAction[];
}) {
  const { open, activeId, changing } = useTagMenu();
  // Lighter than a real selection on purpose: this is "the menu is about to
  // act on THIS one", not "this is selected". Two states that look the same
  // would be worse than no marker at all.
  const menuTarget = activeId === id;
  const menuPress = useMenuPress();
  const openAt = (x: number, y: number) => {
    onContextSelect?.();
    open({ entity, id, tagIds, lifeArea, shared, x, y, selection, actions });
  };

  return (
    <div
      className={cn(
        // No selecting, and no iOS callout. These rows are things you tap,
        // drag and press-and-hold; none of that wants a text cursor, and the
        // selection was competing with the gesture rather than accompanying
        // it. Inputs inside re-enable it for themselves below.
        "select-none [-webkit-touch-callout:none] [&_input]:select-text [&_textarea]:select-text",
        menuTarget && !selection?.selected && "bg-primary/[0.09]",
        className,
        changing.has(id) && "opacity-40",
      )}
      style={style}
      data-task-id={entity === "task" ? id : undefined}
      onClick={onClick}
      {...menuPress(openAt)}
    >
      {children}
    </div>
  );
}

/**
 * All / some / none, as one glyph.
 *
 * A tick that means "at least one of these has it" is a lie you only catch
 * after untagging four rows you meant to leave alone, so the half state gets
 * its own mark: a dash, the same thing an indeterminate checkbox has always
 * used. Nothing at all for none, which keeps the common case quiet.
 */
function TagMark({ state }: { state: "all" | "some" | "none" }) {
  if (state === "none") return null;
  if (state === "some") {
    return (
      <span
        aria-label="Some selected"
        className="h-3.5 w-3.5 shrink-0 text-habits"
      >
        <Minus className="h-3.5 w-3.5" strokeWidth={3} />
      </span>
    );
  }
  return <Check className="h-3.5 w-3.5 shrink-0 text-habits" strokeWidth={2.5} />;
}
