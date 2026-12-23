"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useTransition,
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { useAutosaveDraft } from "@/lib/use-autosave-draft";
import { useSyncedDraft } from "@/lib/use-synced-draft";
import { trySave } from "@/lib/try-save";
import { useIsDesktop } from "@/lib/use-media-query";
import { shortDate } from "@/lib/date";
import {
  setReversedIn,
  sortNotes,
  NOTE_SORTS,
  type NoteSort,
} from "@/lib/collection-sort";
import { SortMenu } from "@/components/ui/sort-menu";
import { updateSettingsAction } from "@/lib/actions/settings";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FolderClosed,
  MoreHorizontal,
  Star,
  Users,
} from "@/components/icons";
import {
  NoteGroups,
  NoteGroupSwitch,
  type NoteGroupMode,
} from "@/components/notes/NoteGroups";
import type { Note, Tag } from "@/lib/schemas";
import { tagBg } from "@/lib/parse";
import {
  updateNoteAction,
  toggleNotePin,
  deleteNoteAction,
  convertNoteToTask,
  setNoteColor,
  setNoteHidden,
} from "@/lib/actions/notes";
import { NOTE_COLORS, noteColorName } from "@/lib/note-color";
import { ColorSwatch } from "@/components/ui/color-swatch";
import { Topbar } from "@/components/shell/Topbar";
import { toast } from "sonner";
import { DeleteButton } from "@/components/ui/delete-button";
import { EditableTitle } from "@/components/ui/editable-title";
import { cn } from "@/lib/utils";
import { hrefWithLife, type LifeView } from "@/lib/life-area";
import { isLifeTag } from "@/lib/life-area-sync";
import { noteHref } from "@/lib/note-href";
import { notePreview } from "@/lib/note-preview";
import { mostUsedTags } from "@/lib/note-tags";
import { EntityTagRow } from "@/components/tags/EntityTagRow";
import {
  Taggable,
  useTagMenu,
  type MenuAction,
} from "@/components/tags/TagMenuProvider";
import { removalKey, useRemoval } from "@/components/shell/RemovalProvider";
import { FindButton } from "@/components/find/QuickFind";
import { paint } from "@/lib/themes";

type Props = {
  notes: Note[];
  tags: Tag[];
  selectedId: string | null;
  stats: { dayPct: number; habitsLabel: string; topStreak: number };
  lifeView?: LifeView;
  birthDate?: string | null;
  lifeSpanYears?: number;
  noteSort?: NoteSort;
  sortReversed?: string[];
};

function NotePinButton({
  pinned,
  onToggle,
  className,
}: {
  pinned: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle();
      }}
      className={cn(
        "shrink-0 rounded-md p-1 transition-colors hover:bg-hover",
        pinned ? "text-amber-500" : "text-faint2 hover:text-faint",
        className,
      )}
      title={pinned ? "Remove from favorites" : "Add to favorites"}
      aria-label={pinned ? "Unfavorite note" : "Favorite note"}
    >
      <Star
        className="h-[18px] w-[18px]"
        strokeWidth={2}
        fill={pinned ? "currentColor" : "none"}
      />
    </button>
  );
}

/** Where this device remembers that the list of notes is folded away. */
const FOLDED_KEY = "pumma:notes-list-folded";
/** Where this device remembers the list is grouped, and how: "tag" or "folder". Absent is the plain list. */
const GROUPED_KEY = "pumma:notes-grouped";
/** The way of grouping last picked, so the folder button brings it back. */
const GROUP_MODE_KEY = "pumma:notes-group-mode";

/** A card is as tall as its note: with nothing to say beyond the title, there is no text block. */
function NoteCardText({ note }: { note: Note }) {
  const preview = notePreview(note.title, note.body);
  if (!preview) return null;
  return (
    <div className="mt-1 line-clamp-3 text-xs leading-snug text-muted">
      {preview}
    </div>
  );
}

export function NotesView({
  notes,
  tags,
  selectedId,
  stats,
  lifeView = "both",
  birthDate = null,
  lifeSpanYears,
  noteSort = "edited",
  sortReversed: sortReversedSetting = [],
}: Props) {
  const router = useRouter();
  const [sort, setSortState] = useState<NoteSort>(noteSort);
  useEffect(() => setSortState(noteSort), [noteSort]);
  const [reversed, setReversed] = useState(sortReversedSetting.includes("note"));
  useEffect(
    () => setReversed(sortReversedSetting.includes("note")),
    [sortReversedSetting],
  );
  const changeReversed = (next: boolean) => {
    setReversed(next);
    void updateSettingsAction({
      sortReversed: setReversedIn(sortReversedSetting, "note", next),
    });
  };
  const changeSort = (next: NoteSort) => {
    setSortState(next);
    setReversed(false);
    void updateSettingsAction({
      noteSort: next,
      sortReversed: setReversedIn(sortReversedSetting, "note", false),
    });
  };
  const [, startTransition] = useTransition();
  const isDesktop = useIsDesktop();

  // The list folded to a strip. Kept on this device, read once the page is in but before it is painted, so nothing jumps.
  const [folded, setFolded] = useState(false);
  // Folding slides only after the remembered state is on screen, or every load would open with the list sliding shut.
  const [moves, setMoves] = useState(false);
  // Grouped into folders, and how. Kept on this device like the fold.
  const [grouped, setGrouped] = useState(false);
  const [groupMode, setGroupMode] = useState<NoteGroupMode>("tag");
  useLayoutEffect(() => {
    try {
      setFolded(window.localStorage.getItem(FOLDED_KEY) === "1");
      const mode = window.localStorage.getItem(GROUP_MODE_KEY);
      if (mode === "tag" || mode === "folder") setGroupMode(mode);
      setGrouped(window.localStorage.getItem(GROUPED_KEY) === "1");
    } catch {
      // No storage (private mode): the list simply starts open and flat.
    }
    const frame = requestAnimationFrame(() => setMoves(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const changeGrouped = (next: boolean) => {
    setGrouped(next);
    try {
      if (next) window.localStorage.setItem(GROUPED_KEY, "1");
      else window.localStorage.removeItem(GROUPED_KEY);
    } catch {
      // Not remembered, still grouped for this visit.
    }
  };
  const changeGroupMode = (next: NoteGroupMode) => {
    setGroupMode(next);
    changeGrouped(true);
    try {
      window.localStorage.setItem(GROUP_MODE_KEY, next);
    } catch {
      // Not remembered, still this way for this visit.
    }
  };
  const changeFolded = (next: boolean) => {
    setFolded(next);
    try {
      if (next) window.localStorage.setItem(FOLDED_KEY, "1");
      else window.localStorage.removeItem(FOLDED_KEY);
    } catch {
      // Not remembered, still folded for this visit.
    }
  };

  // Which note the editor is showing. Held here rather than read straight off
  // the route, so that picking one on a desktop is a click instead of a page
  // load. See the list item's onClick for why.
  const [openId, setOpenId] = useState<string | null>(selectedId);
  useEffect(() => setOpenId(selectedId), [selectedId]);

  // A star answers the click: the pick shows at once and the server's value takes over when it changes.
  const [pins, setPins] = useSyncedDraft<Record<string, boolean>>(
    Object.fromEntries(notes.map((n) => [n.id, n.pinned])),
    "notes",
  );
  // A hide answers the click the same way: the note leaves at once, and a refused save brings it back.
  const [hides, setHides] = useSyncedDraft<Record<string, boolean>>(
    Object.fromEntries(notes.map((n) => [n.id, Boolean(n.hidden)])),
    "notes",
  );
  // Hidden notes in sight, from a click on the count. Never kept, so every visit starts with them away.
  const [showHidden, setShowHidden] = useState(false);
  // Less any a delete, or turning one into a task, has just taken away.
  const { gone } = useRemoval();
  const sorted = useMemo(
    () =>
      sortNotes(
        notes
          .filter((n) => !gone.has(removalKey.note(n.id)))
          .map((n) => {
            const pinned = pins[n.id] ?? n.pinned;
            const hidden = hides[n.id] ?? Boolean(n.hidden);
            return pinned === n.pinned && hidden === Boolean(n.hidden)
              ? n
              : { ...n, pinned, hidden };
          }),
        sort,
        reversed,
      ),
    [notes, pins, hides, sort, reversed, gone],
  );
  const hiddenCount = sorted.filter((n) => n.hidden).length;
  const shownCount = sorted.length - hiddenCount;
  // What the list, its folders and the folded strip show.
  const listed = useMemo(
    () => (showHidden ? sorted : sorted.filter((n) => !n.hidden)),
    [sorted, showHidden],
  );

  // Nothing hidden is nothing to open, so the next hide leaves the list as it should.
  useEffect(() => {
    if (!hiddenCount) setShowHidden(false);
  }, [hiddenCount]);

  // A link can still open a hidden note; the list shows it only once opened up.
  const selected = sorted.find((n) => n.id === openId) ?? listed[0] ?? null;
  // What a hide reads when it lands. A card's menu holds the Hide it was drawn with, from before its right-click opened that note.
  const now = useRef({ openId, listed, showHidden });
  useLayoutEffect(() => {
    now.current = { openId, listed, showHidden };
  });
  // With no notes there is nothing to fold to: the list shows, so its count and sort stay in reach.
  const showFolded = folded && listed.length > 0;
  // Phone master-detail: the list, or the editor with a back link, never both.
  // Wider screens show both side by side.
  const explicit = Boolean(openId && sorted.some((n) => n.id === openId));
  const tagMap = new Map(tags.map((t) => [t.id, t]));
  const quickTags = useMemo(() => mostUsedTags(notes, tags), [notes, tags]);

  // Every way of picking a note keeps the address in step: ?note= drives the selection, so a stale one would snap the editor back on the next save.
  const pickNote = (id: string) => {
    setOpenId(id);
    window.history.replaceState(null, "", hrefWithLife(noteHref(id), lifeView));
  };

  const openNote = (e: React.MouseEvent, id: string) => {
    // A phone genuinely changes page here: the list and the editor are never
    // on screen together, so the back button has to mean something. On a
    // desktop both panes are already there, and all a navigation buys is a
    // server round trip and a flash of skeleton over content that never
    // changed. Modified clicks are left alone so "open in new tab" still works.
    if (!isDesktop || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    // replaceState rather than push: the address stays copyable and reloadable
    // without burying wherever you came from under a note-sized history entry
    // for every note you glanced at.
    pickNote(id);
  };

  const togglePin = (noteId: string, pinned: boolean) => {
    setPins((p) => ({ ...p, [noteId]: pinned }));
    startTransition(async () => {
      const res = await trySave(
        () => toggleNotePin(noteId, pinned),
        () => setPins((p) => ({ ...p, [noteId]: !pinned })),
      );
      if (res) router.refresh();
    });
  };

  const setHidden = (note: Note, hidden: boolean) => {
    const { openId: open, listed: shown, showHidden: showing } = now.current;
    setHides((h) => ({ ...h, [note.id]: hidden }));
    // Hiding the open note moves on to its neighbour, so the address stops pointing at it.
    if (hidden && !showing && open === note.id) {
      const at = shown.findIndex((n) => n.id === note.id);
      const next = shown[at + 1] ?? shown[at - 1];
      if (next) pickNote(next.id);
      else {
        setOpenId(null);
        window.history.replaceState(null, "", hrefWithLife("/notes", lifeView));
      }
    }
    startTransition(async () => {
      const res = await trySave(
        () => setNoteHidden(note.id, hidden),
        () => setHides((h) => ({ ...h, [note.id]: !hidden })),
      );
      if (!res) return;
      router.refresh();
      if (hidden) {
        // Hidden notes already in sight need no directions back to them.
        toast.success(
          showing
            ? "Note hidden"
            : "Note hidden. Click the notes count to see hidden notes.",
          { action: { label: "UNDO", onClick: () => setHidden(note, false) } },
        );
      }
    });
  };
  const hideAction = (n: Note): MenuAction =>
    n.hidden
      ? { label: "Show note", icon: <Eye />, onSelect: () => setHidden(n, false) }
      : { label: "Hide note", icon: <EyeOff />, onSelect: () => setHidden(n, true) };

  // One card, the same in the plain list and inside a folder.
  const renderCard = (n: Note) => {
    const className = cn(
      "flex items-start gap-1 rounded-[10px] border p-3 hover:bg-hover",
      n.hidden && "opacity-60",
      // The theme's hover fill beats an inline one, so a coloured card that is open leaves it out.
      selected?.id === n.id
        ? cn("border-faint2", !n.color && "bg-hover")
        : "border-border",
    );
    // Somebody else's note is read here and nothing more: no menu, no star.
    if (n.shared?.by) {
      return (
        <div key={n.id} className={className}>
          {cardLink(n)}
        </div>
      );
    }
    return (
    <Taggable
      key={n.id}
      entity="note"
      id={n.id}
      tagIds={n.tagIds}
      lifeArea={n.lifeArea}
      actions={[hideAction(n)]}
      // No multi-select here, so a right-click simply opens the
      // note it lands on. Otherwise the menu would be about a note
      // while a different one sat highlighted beside it.
      onContextSelect={() => pickNote(n.id)}
      className={className}
      // A picked colour tints the card and its edge, a little stronger on the open note.
      style={
        n.color
          ? {
              background: paint(
                n.color,
                selected?.id === n.id ? 0.18 : 0.09,
              ),
              borderColor: paint(n.color, 0.5),
            }
          : undefined
      }
    >
      {cardLink(n)}
      <NotePinButton
        pinned={n.pinned}
        onToggle={() => togglePin(n.id, !n.pinned)}
      />
    </Taggable>
    );
  };

  /** The card's words, a link to the note. */
  function cardLink(n: Note) {
    return (
      <Link
        href={hrefWithLife(noteHref(n.id), lifeView)}
        className="min-w-0 flex-1"
        onClick={(e) => openNote(e, n.id)}
      >
        <div className="flex items-center gap-1.5">
          {n.hidden && (
            <EyeOff
              className="h-3.5 w-3.5 shrink-0 text-faint"
              aria-label="Hidden"
            />
          )}
          <span className="flex-1 truncate text-[13.5px] font-bold">
            {n.title}
          </span>
        </div>
        <NoteCardText note={n} />
        <div className="mt-1.5 flex items-center gap-1.5">
          {n.tagIds.map((id) => {
            const tg = tagMap.get(id);
            if (!tg) return null;
            return (
              <span
                key={id}
                className="rounded px-1.5 py-px font-mono text-[9px]"
                style={{
                  color: paint(tg.color),
                  background: tagBg(tg.color),
                }}
              >
                {tg.name}
              </span>
            );
          })}
          <span className="ml-auto flex min-w-0 items-center gap-1.5 font-mono text-[9px] text-faint2">
            {n.shared?.by && (
              <span className="truncate text-faint">by {n.shared.by}</span>
            )}
            {n.shared && !n.shared.by && (
              <Users className="size-3 shrink-0 text-faint" aria-label="Shared" />
            )}
            <span className="shrink-0">{n.updatedAt.slice(5)}</span>
          </span>
        </div>
      </Link>
    );
  }

  return (
    <>
      <Topbar
        title="Notes"
        mobileAction={
          explicit &&
          selected && (
            <Link
              href={hrefWithLife("/notes", lifeView)}
              className="inline-flex h-9 items-center gap-1 self-start rounded-lg border border-border bg-surface px-2.5 py-1 text-[12px] font-semibold text-muted md:hidden"
            >
              ← All notes
            </Link>
          )
        }
        dayPct={stats.dayPct}
        habitsLabel={stats.habitsLabel}
        topStreak={stats.topStreak}
        birthDate={birthDate}
        lifeSpanYears={lifeSpanYears}
      />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden lg:pb-6 md:flex-row md:gap-[18px]">
        {/* The list, and folded, a strip of one tile per note. On a wide screen the column's width is what folds, so the open note grows as the list goes. */}
        <div
          className={cn(
            "relative flex min-h-0 shrink-0 flex-col md:overflow-hidden",
            moves && "md:transition-[width] md:duration-300 md:ease-out",
            showFolded ? "md:w-11" : "md:w-[260px] lg:w-[300px]",
            explicit ? "max-md:hidden" : "max-md:min-h-0 max-md:flex-1",
          )}
        >
          <div
            className={cn(
              "absolute inset-y-0 left-0 hidden w-11 flex-col items-center md:flex",
              moves && "transition-[opacity,visibility] duration-200",
              showFolded ? "visible opacity-100" : "invisible opacity-0",
            )}
          >
            {/* Same height as the list's own top row, so the arrow only moves sideways. */}
            <div className="mb-2 flex h-8 shrink-0 items-center">
              <button
                type="button"
                onClick={() => changeFolded(false)}
                title="Show the list"
                aria-label="Show the list of notes"
                className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-surface"
              >
                <ChevronRight className="h-4 w-4 text-muted" />
              </button>
            </div>
            <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-1.5 overflow-y-auto pb-2 pt-1 [scrollbar-width:none]">
              {listed.map((n) => {
                // One tag to tell notes apart by: the first that is not personal or work.
                const tag = n.tagIds
                  .map((id) => tagMap.get(id))
                  .find((t) => t && !isLifeTag(t.name));
                return (
                <div
                  key={n.id}
                  className="flex w-full flex-col items-center gap-0.5"
                >
                <button
                  type="button"
                  onClick={() => pickNote(n.id)}
                  title={n.title}
                  aria-label={n.title}
                  aria-current={selected?.id === n.id ? "true" : undefined}
                  className={cn(
                    "relative flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] border text-[11px] font-bold uppercase",
                    n.hidden && "opacity-60",
                    // The open note's tile is solid. The theme redraws a button naming a border or surface colour, so its fill is inline.
                    selected?.id === n.id
                      ? "border-transparent text-background"
                      : "border-border bg-surface",
                  )}
                  style={
                    selected?.id === n.id
                      ? { background: "var(--ink)" }
                      : undefined
                  }
                >
                  {Array.from(n.title.trim())[0] ?? "·"}
                  {/* The note's colour as a dot: a colour on the tile itself is redrawn by the theme. */}
                  {n.color && (
                    <span
                      aria-hidden
                      className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-background"
                      style={{ background: paint(n.color) }}
                    />
                  )}
                </button>
                {tag && (
                  <span
                    title={tag.name}
                    className="max-w-full truncate px-0.5 font-mono text-[8px] leading-none"
                    style={{ color: paint(tag.color) }}
                  >
                    {tag.name}
                  </span>
                )}
                </div>
                );
              })}
            </div>
          </div>
          <div
            className={cn(
              // Its own fixed width on a wide screen, so the cards do not reflow while the column narrows over them.
              "flex min-h-0 flex-1 flex-col md:w-[260px] lg:w-[300px]",
              moves && "md:transition-[opacity,visibility] md:duration-200",
              showFolded && "md:invisible md:opacity-0",
            )}
          >
          <div className="mb-2 flex h-8 shrink-0 items-center justify-between">
            {/* The way to hidden notes, made to look like the count it is: the toast after a hide says where it is.
                Opened up, it counts the hidden ones; the header has no room for both numbers. */}
            <button
              type="button"
              onClick={() => {
                if (hiddenCount) setShowHidden((v) => !v);
              }}
              aria-pressed={showHidden}
              className={cn(
                "cursor-default whitespace-nowrap font-mono text-[10px] uppercase tracking-widest",
                showHidden && hiddenCount > 0 ? "text-muted" : "text-faint2",
              )}
            >
              {showHidden && hiddenCount > 0
                ? `${hiddenCount} hidden`
                : `${shownCount} ${shownCount === 1 ? "note" : "notes"}`}
              <span className="sr-only">
                {showHidden ? ", put hidden notes away" : ", show hidden notes"}
              </span>
            </button>
            {/* Tighter in the 260 wide column, or a two-digit count pushes the fold arrow out. */}
            <div className="flex items-center gap-1 lg:gap-1.5">
              {/* On, it is drawn solid and flat: the theme redraws a button naming a border or surface colour, so "on" drops both. */}
              <button
                type="button"
                onClick={() => changeGrouped(!grouped)}
                aria-pressed={grouped}
                title={grouped ? "Back to one list" : "Group into folders"}
                aria-label={grouped ? "Show the notes as one list" : "Group the notes into folders"}
                className={cn(
                  "flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors",
                  grouped ? "text-background" : "border border-border bg-surface",
                )}
                style={grouped ? { background: "var(--ink)" } : undefined}
              >
                <FolderClosed
                  className={cn("h-[15px] w-[15px]", !grouped && "text-muted")}
                  strokeWidth={2.2}
                />
              </button>
              <FindButton
                variant="icon"
                scope="note"
                className="h-7 w-7 rounded-lg border border-border bg-surface"
                iconClassName="h-[15px] w-[15px] text-muted"
              />
              <SortMenu
                options={NOTE_SORTS}
                value={sort}
                onChange={changeSort}
                reversed={reversed}
                onReversedChange={changeReversed}
              />
              <button
                type="button"
                onClick={() => changeFolded(true)}
                title="Fold the list away"
                aria-label="Fold the list of notes away"
                className="hidden h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-surface md:flex"
              >
                <ChevronLeft className="h-4 w-4 text-muted" />
              </button>
            </div>
          </div>
          {grouped && (
            <NoteGroupSwitch mode={groupMode} onChange={changeGroupMode} />
          )}
          <div
            key={grouped ? groupMode : "list"}
            className="animate-pumma-view flex flex-1 flex-col gap-2 overflow-y-auto"
          >
            {grouped ? (
              <NoteGroups
                mode={groupMode}
                notes={listed}
                // A joined project's other tags are its owner's: they go in nobody else's folders.
                tags={tags.filter((t) => !t.shared)}
                openNoteId={selected?.id ?? null}
                renderNote={renderCard}
                onModeChange={changeGroupMode}
              />
            ) : (
              listed.map(renderCard)
            )}
          </div>
          </div>
        </div>
        {selected && (
          <div
            key={selected.id}
            className={cn(
              "animate-pumma-swap flex min-h-0 min-w-0 flex-1 flex-col",
              !explicit && "max-md:hidden",
            )}
          >
            {selected.shared?.by ? (
              <NoteToRead
                note={selected}
                by={selected.shared.by}
                project={selected.shared.project}
              />
            ) : (
              <NoteEditor
                key={selected.id}
                note={selected}
                // A joined project's other tags go on its tasks only.
                tags={tags.filter((t) => !t.shared)}
                quickTags={quickTags}
                onWrite={() => {
                  if (openId !== selected.id) pickNote(selected.id);
                }}
                onRefresh={() => router.refresh()}
                onTogglePin={(pinned) => togglePin(selected.id, pinned)}
                actions={[hideAction(selected)]}
              />
            )}
          </div>
        )}
      </div>
    </>
  );
}

/** Whose note it is, or who reads it, over a note that is shared. */
function SharedStrip({ children }: { children: React.ReactNode }) {
  return (
    <p className="m-0 flex shrink-0 items-center gap-2 border-b border-border2 bg-surface2/60 px-5 py-2 text-[12px] text-muted max-lg:px-3">
      <Users aria-hidden className="size-3.5 shrink-0 text-faint" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** Somebody else's note, shared in a project you are both in. */
function NoteToRead({
  note,
  by,
  project,
}: {
  note: Note;
  by: string;
  project: string;
}) {
  return (
    <article className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[13px] border border-border bg-surface">
      <h2 className="m-0 shrink-0 break-words border-b border-border2 px-5 py-4 text-xl font-bold tracking-tight text-ink max-lg:px-3 max-lg:py-2 max-lg:text-lg">
        {note.title}
      </h2>
      <SharedStrip>
        {by} shares this in {project}. Only {by} can change it.
      </SharedStrip>
      <div className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap break-words px-5 py-4 text-[14.5px] leading-relaxed text-ink max-lg:px-3 max-lg:py-2">
        {note.body}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-border2 px-5 py-2.5 font-mono text-[11.5px] text-faint max-lg:px-3 max-lg:py-2">
        <span>Created {shortDate(note.createdAt)}</span>
        <span className="text-faint2">·</span>
        <span>Edited {shortDate(note.updatedAt)}</span>
      </div>
    </article>
  );
}

function NoteEditor({
  note,
  tags,
  quickTags,
  onWrite,
  onRefresh,
  onTogglePin,
  actions,
}: {
  note: Note;
  tags: Tag[];
  /** The tags most used on notes, offered under the text. */
  quickTags: Tag[];
  /** Words were typed. With no note picked the editor shows the first of the list, and a save can put another one first. */
  onWrite: () => void;
  /** Re-read from the server. For changes that alter the list, not the text. */
  onRefresh: () => void;
  onTogglePin: (pinned: boolean) => void;
  /** Rows of the ⋯ menu above Delete: Hide or Show. */
  actions: MenuAction[];
}) {
  const [, startTransition] = useTransition();
  const menu = useTagMenu();

  // The editor advertises "autosaves", so it must actually survive closing the
  // note or switching to another one mid-sentence, not just blur.
  const [title, setTitle, flushTitle, cancelTitle] = useAutosaveDraft(
    note.title,
    note.id,
    useCallback(
      (id: string, value: string) => updateNoteAction(id, "title", value),
      [],
    ),
    { required: true },
  );
  const [body, setBody, flushBody, cancelBody] = useAutosaveDraft(
    note.body,
    note.id,
    useCallback(
      (id: string, value: string) => updateNoteAction(id, "body", value),
      [],
    ),
  );

  // The colour answers the click; the server's value takes over when it changes. Picking the one it wears takes it off.
  const [color, setColor] = useSyncedDraft<string | null>(
    note.color ?? null,
    note.id,
  );

  // A delete or a turn into a task leaves at once; unsaved typing goes first, or the closing editor would save it to a note on its way out.
  const { remove } = useRemoval();
  const leave = (
    save: () => Promise<{ ok: boolean; error?: string }>,
    after: () => void,
  ) => {
    cancelTitle();
    cancelBody();
    remove(removalKey.note(note.id), save, after);
  };
  const pickColor = (picked: string) => {
    const next = color === picked ? null : picked;
    setColor(next);
    startTransition(async () => {
      const res = await trySave(
        () => setNoteColor(note.id, next),
        () => setColor(note.color ?? null),
      );
      if (res) onRefresh();
    });
  };

  return (
    <div className="@container/editor flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[13px] border border-border bg-surface">
      {/* The note's colour as a band along the top: the theme pins a surface's edge, so the edge cannot carry it. */}
      {color && (
        <div
          aria-hidden
          className="h-[3px] shrink-0"
          style={{ background: paint(color) }}
        />
      )}
      <div className="flex items-center gap-2.5 border-b border-border2 px-5 py-4 @max-[480px]/editor:flex-wrap max-lg:px-3 max-lg:py-2">
        {note.hidden && (
          <EyeOff
            className="h-4 w-4 shrink-0 text-faint"
            aria-label="Hidden note"
          />
        )}
        <EditableTitle
          value={title}
          onChange={(value) => {
            onWrite();
            setTitle(value);
          }}
          onCommit={flushTitle}
          onCancel={cancelTitle}
          placeholder="Untitled"
          ariaLabel="Note title"
          wrapperClassName="flex-1 @max-[480px]/editor:basis-full"
          className="text-xl font-bold tracking-tight text-ink max-lg:text-lg"
        />
        <NotePinButton
          pinned={note.pinned}
          onToggle={() => onTogglePin(!note.pinned)}
        />
        <button
          type="button"
          className="rounded-md border border-tasks/40 bg-tasks/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-tasks/80"
          onClick={() =>
            leave(
              () => convertNoteToTask(note.id),
              () => toast.success("Converted to task"),
            )
          }
        >
          → Task
        </button>
        <DeleteButton
          label="Delete note"
          onClick={() =>
            leave(
              () => deleteNoteAction(note.id),
              () => toast.success("Note deleted"),
            )
          }
        />
        {/* The note's menu, as a right-click on its card opens it, for a touch screen or anyone who did not know. */}
        <button
          type="button"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            menu.open({
              entity: "note",
              id: note.id,
              tagIds: note.tagIds,
              lifeArea: note.lifeArea,
              x: r.right - 200,
              y: r.bottom + 4,
              actions,
            });
          }}
          title="More"
          aria-label="More for this note"
          className="shrink-0 rounded-md p-1 text-faint2 transition-colors hover:bg-hover hover:text-faint"
        >
          <MoreHorizontal className="h-[18px] w-[18px]" />
        </button>
      </div>
      {note.shared && (
        <SharedStrip>
          Everyone in {note.shared.project} can read this note.
        </SharedStrip>
      )}
      <textarea
        aria-label="Note body"
        className="min-h-0 flex-1 resize-none max-lg:px-3 max-lg:py-2 border-none bg-transparent px-5 py-4 text-[14.5px] leading-relaxed text-ink outline-none"
        value={body}
        onChange={(e) => {
          onWrite();
          setBody(e.target.value);
        }}
        onBlur={flushBody}
        placeholder="Start writing… markdown supported (# heading, **bold**, - list)"
      />
      <div className="shrink-0 border-t border-border2 px-5 py-2.5 max-lg:px-3 max-lg:py-2">
        <EntityTagRow
          entity="note"
          entityId={note.id}
          tags={tags}
          selectedTagIds={note.tagIds}
          quick={quickTags}
          allTags
        />
      </div>
      {/* When a note was written and when it was last touched are the two
          things you want from a note you have not opened in months, and they
          were previously a 10px whisper carrying only half of it. */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-border2 px-5 py-2.5 font-mono text-[11.5px] text-faint max-lg:px-3 max-lg:py-2">
        <span>Created {shortDate(note.createdAt)}</span>
        <span className="text-faint2">·</span>
        <span>Edited {shortDate(note.updatedAt)}</span>
        <span
          role="group"
          aria-label="Note color"
          className="ml-auto flex items-center gap-1.5"
        >
          {NOTE_COLORS.map((c) => (
            <ColorSwatch
              key={c}
              color={c}
              picked={color === c}
              title={
                color === c
                  ? "Take the color off this note"
                  : `Make this note ${noteColorName(c)}`
              }
              onClick={() => pickColor(c)}
              className="h-5 w-5"
            />
          ))}
        </span>
        <span className="text-faint2">autosaves</span>
      </div>
    </div>
  );
}
