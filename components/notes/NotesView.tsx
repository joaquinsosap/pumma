"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useTransition,
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useRef,
} from "react";
import { useAutosaveDraft } from "@/lib/use-autosave-draft";
import { useSyncedDraft } from "@/lib/use-synced-draft";
import { trySave } from "@/lib/try-save";
import { useIsDesktop } from "@/lib/use-media-query";
import { iso, oid, shortDate } from "@/lib/date";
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
  createNote,
  tagNoteFromWords,
  updateNoteAction,
  toggleNotePin,
  deleteNoteAction,
  convertNoteToTask,
  setNoteColor,
  setNoteGroupTag,
  setNoteHidden,
} from "@/lib/actions/notes";
import { NOTE_COLORS, noteColorName } from "@/lib/note-color";
import { ColorSwatch } from "@/components/ui/color-swatch";
import { Topbar } from "@/components/shell/Topbar";
import { SharedFrom, SiteChip } from "@/components/tasks/SiteChip";
import { toast } from "sonner";
import { DeleteButton } from "@/components/ui/delete-button";
import { EditableTitle } from "@/components/ui/editable-title";
import { cn } from "@/lib/utils";
import { hrefWithLife, type LifeView } from "@/lib/life-area";
import { hasLifeTag, isLifeTag, withLifeTags } from "@/lib/life-area-sync";
import { noteGroupTag } from "@/lib/note-folders";
import { noteHref } from "@/lib/note-href";
import { notePreview } from "@/lib/note-preview";
import { tagsForNotes, newTagWords, tagWords } from "@/lib/note-tags";
import { nextNoteName } from "@/lib/note-name";
import { onNewNote } from "@/lib/new-note-arrival";
import { isEditableTarget } from "@/lib/is-editable-target";
import { isTutorialActive } from "@/lib/tutorial-lock";
import { toggleEntityTag } from "@/lib/actions/tags";
import { EntityTagRow } from "@/components/tags/EntityTagRow";
import { TagPicker } from "@/components/tags/TagPicker";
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

/** The empty note Notes opens on: an id waiting for words, and the note it became once they were saved. */
type BlankNote = { id: string; used: boolean; note: Note | null };

function freshBlank(): BlankNote {
  return { id: oid(), used: false, note: null };
}

/** The empty note, in the shape the editor takes. Nothing here is stored anywhere. */
function unwritten(id: string): Note {
  return {
    id,
    userId: "",
    title: "",
    body: "",
    tagIds: [],
    pinned: false,
    lifeArea: "both",
    createdAt: "",
    updatedAt: "",
  };
}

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
  // Clicking Notes with a note open asks for the empty one. Picking a note here moved the address without the page hearing of it, so the address is what says so.
  const inAddress = useSearchParams().get("note");
  useEffect(() => {
    if (!inAddress) setOpenId(null);
  }, [inAddress]);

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
  const ordered = useMemo(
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
  // The editor and list move together. A failed save leaves both on the last saved tag.
  const [sorted, moveNote] = useOptimistic(
    ordered,
    (list, { id, groupTagId }: { id: string; groupTagId: string }) =>
      list.map((n) => (n.id === id ? { ...n, groupTagId } : n)),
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

  // The empty note is the same box before and after its words are saved, so the caret stays put. The next empty one gets its own id.
  const [blank, setBlank] = useState(freshBlank);
  const landed = notes.find((n) => n.id === blank.id);
  if (blank.used && (openId !== blank.id || gone.has(removalKey.note(blank.id)))) {
    setBlank(freshBlank());
  } else if (landed && landed !== blank.note) {
    setBlank({ ...blank, note: landed });
  }

  // A link can still open a hidden note; the list shows it only once opened up. With none open it is null, and the empty note is on screen.
  const selected = sorted.find((n) => n.id === openId) ?? null;
  // A note tagged #personal while Work is on screen leaves the list, and stays open until its writer is done with it.
  const editing = selected ?? blank.note ?? unwritten(blank.id);
  // What a hide reads when it lands. A card's menu holds the Hide it was drawn with, from before its right-click opened that note.
  const now = useRef({ openId, listed, showHidden });
  useLayoutEffect(() => {
    now.current = { openId, listed, showHidden };
  });
  // With no notes there is nothing to fold to: the list shows, so its count and sort stay in reach.
  const showFolded = folded && listed.length > 0;
  // Phone master-detail: the list, or the editor with a back link, never both.
  // Wider screens show both side by side.
  const explicit = Boolean(selected);
  const tagMap = new Map(tags.map((t) => [t.id, t]));
  const quickTags = useMemo(() => tagsForNotes(notes, tags), [notes, tags]);

  // Every way of picking a note keeps the address in step: ?note= drives the selection, so a stale one would snap the editor back on the next save.
  const pickNote = (id: string) => {
    setOpenId(id);
    window.history.replaceState(null, "", hrefWithLife(noteHref(id), lifeView));
  };

  // A note from the capture bar opens here when nothing else is open.
  useEffect(
    () =>
      onNewNote((id) => {
        if (now.current.openId) return;
        // A phone shows the list or a note, never both, and the list is what it was on.
        if (window.matchMedia("(min-width: 768px)").matches) pickNote(id);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lifeView],
  );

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
        {n.sourceUrl && (
          <div className="mt-1.5 flex">
            <SiteChip url={n.sourceUrl} nested />
          </div>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {n.tagIds.map((id) => {
            const tg = tagMap.get(id);
            if (!tg) return null;
            return (
              <span
                key={id}
                className="max-w-full truncate rounded px-1.5 py-px font-mono text-[9px]"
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
                // One tag to tell notes apart by: the one it is grouped under.
                const tag = noteGroupTag(n, tagMap);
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
                // A newly written note only opens a group if its writer picked one.
                openNoteId={
                  selected && (selected.id !== blank.id || selected.groupTagId)
                    ? selected.id
                    : null
                }
                renderNote={renderCard}
                onModeChange={changeGroupMode}
              />
            ) : (
              listed.map(renderCard)
            )}
          </div>
          </div>
        </div>
        <div
          key={editing.id}
          className={cn(
            "animate-pumma-swap flex min-h-0 min-w-0 flex-1 flex-col",
            !explicit && "max-md:hidden",
          )}
        >
          {editing.shared?.by ? (
            <NoteToRead
              note={editing}
              by={editing.shared.by}
              project={editing.shared.project}
            />
          ) : (
            <NoteEditor
              key={editing.id}
              note={editing}
              // A joined project's other tags go on its tasks only.
              tags={tags.filter((t) => !t.shared)}
              quickTags={quickTags}
              lifeView={lifeView}
              blank={
                editing.id === blank.id && !blank.note
                  ? {
                      name: nextNoteName(notes),
                      onWrite: () => {
                        if (openId !== editing.id) pickNote(editing.id);
                      },
                      onSend: () =>
                        setBlank((b) =>
                          b.id === editing.id ? { ...b, used: true } : b,
                        ),
                      onSaved: (words) =>
                        setBlank((b) =>
                          b.id === editing.id && !b.note
                            ? {
                                ...b,
                                note: {
                                  ...unwritten(b.id),
                                  ...words,
                                  createdAt: iso(),
                                  updatedAt: iso(),
                                },
                              }
                            : b,
                        ),
                    }
                  : undefined
              }
              // Only for a note its new tag took out of the list: any other gets them with the page.
              onTagged={(change) =>
                setBlank((b) => {
                  if (b.id !== editing.id || !b.note) return b;
                  const note = { ...b.note, ...change };
                  if (note.groupTagId && !note.tagIds.includes(note.groupTagId)) {
                    note.groupTagId = null;
                  }
                  return { ...b, note };
                })
              }
              onRefresh={() => router.refresh()}
              onGroupTag={(groupTagId) => moveNote({ id: editing.id, groupTagId })}
              onTogglePin={(pinned) => togglePin(editing.id, pinned)}
              actions={[hideAction(editing)]}
            />
          )}
        </div>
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

/** The link of a note that was shared from a phone, over its words. */
function SourceStrip({ note }: { note: Note }) {
  if (!note.sourceAt) return null;
  return (
    <div className="flex shrink-0 border-b border-border2 px-5 py-2 max-lg:px-3">
      <SharedFrom item={note} />
    </div>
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
      <SourceStrip note={note} />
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
  lifeView,
  blank,
  onTagged,
  onRefresh,
  onGroupTag,
  onTogglePin,
  actions,
}: {
  note: Note;
  tags: Tag[];
  /** The tags most used on notes, offered under the text. */
  quickTags: Tag[];
  lifeView: LifeView;
  /** The empty note, until its first words are saved. */
  blank?: {
    /** What it is called when nobody names it. */
    name: string;
    /** A key was pressed in it. The address moves now: written as the save goes out, Next would throw the save's page away. */
    onWrite: () => void;
    /** Its first words are on their way. */
    onSend: () => void;
    /** They are saved, whether or not the list on screen will show them. */
    onSaved: (
      note: Pick<Note, "title" | "body" | "tagIds" | "groupTagId">,
    ) => void;
  };
  /** Keep the saved tags for a new note outside the current life view. */
  onTagged: (change: Partial<Pick<Note, "tagIds" | "groupTagId">>) => void;
  /** Re-read from the server. For changes that alter the list, not the text. */
  onRefresh: () => void;
  onGroupTag: (tagId: string) => void;
  onTogglePin: (pinned: boolean) => void;
  /** Rows of the ⋯ menu above Delete: Hide or Show. */
  actions: MenuAction[];
}) {
  const [, startTransition] = useTransition();
  const menu = useTagMenu();
  const bodyBox = useRef<HTMLTextAreaElement>(null);

  // The tags the empty note will be saved with. Its side of life is the view's until somebody says otherwise.
  const [picked, setPicked] = useState(() => withLifeTags([], lifeView, tags));
  const sideAssumed = useRef(Boolean(blank));

  const [pickedGroup, setPickedGroup] = useState<string | null>(null);
  const groupTagId = blank ? pickedGroup : note.groupTagId ?? null;

  // What is in both boxes right now, for the save that makes the note out of them.
  const written = useRef({ title: note.title, body: note.body });
  const stored = useRef(!blank);
  const making = useRef<Promise<unknown> | null>(null);
  // Read when a save goes out, so a box that is closing still finds the last of each.
  const about = useRef({ blank, picked, lifeView, groupTagId });
  useLayoutEffect(() => {
    about.current = { blank, picked, lifeView, groupTagId };
  });

  // The first words make the note, and everything after changes it. What is typed while it is being made waits for that answer.
  const save = useCallback(
    (
      id: string,
      field: "title" | "body",
      value: string,
    ): Promise<{ ok: boolean; error?: string }> => {
      if (making.current) {
        return making.current.then(() => save(id, field, value));
      }
      if (stored.current) return updateNoteAction(id, field, value);
      const { title, body } = written.current;
      if (!title.trim() && !body.trim()) return Promise.resolve({ ok: true });
      const { blank: first, picked: tagIds, lifeView: view, groupTagId } =
        about.current;
      first?.onSend();
      const words = {
        title: title.trim() || first?.name || "New note",
        body,
        tagIds,
        groupTagId,
      };
      const sent = createNote({ id, ...words, view });
      const settled = sent.then(
        (res) => {
          stored.current = res.ok;
          making.current = null;
          if (res.ok) first?.onSaved(words);
        },
        () => {
          making.current = null;
        },
      );
      making.current = settled;
      return sent;
    },
    [],
  );

  // The editor advertises "autosaves", so it must actually survive closing the
  // note or switching to another one mid-sentence, not just blur.
  const [title, setTitle, flushTitle, cancelTitle] = useAutosaveDraft(
    note.title,
    note.id,
    useCallback(
      (id: string, value: string) => save(id, "title", value),
      [save],
    ),
    { required: true },
  );
  const [body, setBody, flushBody, cancelBody] = useAutosaveDraft(
    note.body,
    note.id,
    useCallback((id: string, value: string) => save(id, "body", value), [save]),
  );

  // Escape in the title and a save that came back change the boxes without a key.
  useLayoutEffect(() => {
    written.current = { title, body };
  }, [title, body]);

  // The empty note is there to be written in, so it has the caret. Never over a box somebody is in, and never on a touch screen, where it would raise the keyboard.
  const [untouched, setUntouched] = useState(Boolean(blank));
  useEffect(() => {
    if (!blank || isTutorialActive() || isEditableTarget(document.activeElement))
      return;
    if (!window.matchMedia("(pointer: fine)").matches) return;
    if (document.querySelector('[role="dialog"]')) return;
    bodyBox.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A # word puts its tag on once the caret has left it.
  const seenWords = useRef(tagWords(note.body));
  const seenBody = useRef(note.body);
  const refusedWords = useRef<string[]>([]);
  const hearWords = (text: string, caret: number | null, pasted = false) => {
    // Words that came in from another device were tagged there, or not, already.
    if (seenBody.current !== body) {
      seenWords.current = [...new Set([...seenWords.current, ...tagWords(body)])];
    }
    seenBody.current = text;
    const heard = newTagWords(seenWords.current, text, pasted ? null : caret);
    seenWords.current = heard.seen;
    // Pasted text is full of # words that were never meant as tags.
    if (pasted || heard.words.length === 0) return;
    // Its side is still the assumed one while nobody has put one on or taken one off by hand.
    const sides = (ids: string[]) =>
      ids.filter((id) => hasLifeTag([id], tags)).length;
    const fresh =
      sideAssumed.current &&
      (blank !== undefined || sides(note.tagIds) === sides(picked)) &&
      heard.words.some((w) => isLifeTag(w));
    if (fresh) sideAssumed.current = false;
    // The note has to be there before it can wear a tag.
    if (!stored.current) flushBody();
    startTransition(async () => {
      await making.current;
      const res =
        stored.current &&
        (await trySave(() => tagNoteFromWords(note.id, heard.words, fresh)));
      if (!res || !res.ok) refusedWords.current.push(...heard.words);
      else if (res.data) onTagged(res.data);
    });
  };
  const leaveBody = () => {
    flushBody();
    // A tag that could not be saved is asked for again here, not on every key.
    const again = refusedWords.current.splice(0);
    seenWords.current = seenWords.current.filter((w) => !again.includes(w));
    hearWords(body, null);
  };

  const togglePicked = (tagId: string) => {
    const apply = !picked.includes(tagId);
    if (hasLifeTag([tagId], tags)) sideAssumed.current = false;
    const tagIds = apply
      ? [...picked, tagId]
      : picked.filter((id) => id !== tagId);
    setPicked(tagIds);
    if (!apply && groupTagId === tagId) setPickedGroup(null);
    // Its first words are already on their way with the tags as they were.
    if (!making.current) return;
    startTransition(async () => {
      await making.current;
      if (!stored.current) return;
      const saved = await trySave(() =>
        toggleEntityTag("note", note.id, tagId, apply),
      );
      if (saved) onTagged({ tagIds });
    });
  };

  const pinTag = (tagId: string) => {
    // Until the first save starts, choosing a group must not create a note.
    if (blank) setPickedGroup(tagId);
    if (!stored.current && !making.current) return;
    startTransition(async () => {
      onGroupTag(tagId);
      if (making.current) await making.current;
      if (!stored.current) return;
      const saved = await trySave(() => setNoteGroupTag(note.id, tagId));
      if (saved) onTagged({ groupTagId: tagId });
    });
  };
  const groupPin = { tagId: groupTagId, onPin: pinTag };

  // The colour answers the click; the server's value takes over when it changes. Picking the one it wears takes it off.
  const [color, setColor] = useSyncedDraft<string | null>(
    note.color ?? null,
    note.id,
  );

  // A deleted note leaves at once; unsaved typing goes first, or the closing editor would save it to a note on its way out.
  const { remove } = useRemoval();
  const deleteIt = () => {
    cancelTitle();
    cancelBody();
    remove(
      removalKey.note(note.id),
      () => deleteNoteAction(note.id),
      () => toast.success("Note deleted"),
    );
  };
  const turning = useRef(false);
  const turnIntoTask = () => {
    if (turning.current) return;
    const typed = {
      title: title !== note.title && title.trim() ? title : undefined,
      body: body !== note.body ? body : undefined,
    };
    flushTitle();
    flushBody();
    // With words the page does not have yet, the boxes stay up until the task has them: a lost or refused save leaves them there. A note other people read stays anyway.
    const waits =
      note.shared || typed.title !== undefined || typed.body !== undefined;
    remove(
      waits ? [] : removalKey.note(note.id),
      async () => {
        turning.current = true;
        try {
          return await convertNoteToTask(note.id, typed);
        } finally {
          turning.current = false;
        }
      },
      (res) => {
        const staysIn = res.data?.staysIn;
        if (staysIn) {
          toast.success(
            `Converted to task. The note stays, everyone in ${staysIn} can read it.`,
          );
          return;
        }
        // The note is gone, so the closing boxes have nothing to save it to.
        cancelTitle();
        cancelBody();
        toast.success("Converted to task");
      },
    );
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
            blank?.onWrite();
            written.current.title = value;
            setTitle(value);
          }}
          onCommit={flushTitle}
          onCancel={cancelTitle}
          placeholder={blank?.name ?? "Untitled"}
          ariaLabel="Note title"
          wrapperClassName="flex-1 @max-[480px]/editor:basis-full"
          className="text-xl font-bold tracking-tight text-ink max-lg:text-lg"
        />
        {/* Nothing here has anything to act on before the note is saved. They keep their room, so the row does not jump when it is. */}
        <div className={cn("contents", blank && "invisible")}>
        <NotePinButton
          pinned={note.pinned}
          onToggle={() => onTogglePin(!note.pinned)}
        />
        <button
          type="button"
          className="rounded-md border border-tasks/40 bg-tasks/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-tasks/80"
          onClick={turnIntoTask}
        >
          → Task
        </button>
        <DeleteButton
          label="Delete note"
          onClick={deleteIt}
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
      </div>
      {note.shared && (
        <SharedStrip>
          Everyone in {note.shared.project} can read this note.
        </SharedStrip>
      )}
      <SourceStrip note={note} />
      <textarea
        ref={bodyBox}
        aria-label={blank ? "New note" : "Note body"}
        data-untouched={untouched ? "" : undefined}
        onPointerDown={() => setUntouched(false)}
        onKeyDown={(e) => {
          // Tab reaches the tag row even before the first word on a blank note.
          if (e.key === "Tab" && !e.shiftKey) e.stopPropagation();
        }}
        className="min-h-0 flex-1 resize-none max-lg:px-3 max-lg:py-2 border-none bg-transparent px-5 py-4 text-[14.5px] leading-relaxed text-ink outline-none"
        value={body}
        onChange={(e) => {
          const { value, selectionStart } = e.target;
          const how = (e.nativeEvent as InputEvent).inputType;
          setUntouched(false);
          blank?.onWrite();
          written.current.body = value;
          setBody(value);
          hearWords(
            value,
            selectionStart,
            how === "insertFromPaste" || how === "insertFromDrop",
          );
        }}
        onBlur={leaveBody}
        placeholder={
          blank
            ? "Write here and it becomes a new note. Type # to tag it."
            : "Start writing… markdown supported (# heading, **bold**, - list)"
        }
      />
      <div
        className="max-h-[40%] shrink-0 overflow-y-auto border-t border-border2 px-5 py-2.5 max-lg:px-3 max-lg:py-2"
        onKeyDown={(e) => {
          // Let the buttons keep their native keys instead of sending them to the capture bar.
          if (e.key === "Tab" || e.key === " ") e.stopPropagation();
        }}
      >
        {blank ? (
          <TagPicker
            tags={tags}
            selectedTagIds={picked}
            onToggle={togglePicked}
            quick={quickTags}
            groupPin={groupPin}
          />
        ) : (
          <EntityTagRow
            entity="note"
            entityId={note.id}
            tags={tags}
            selectedTagIds={note.tagIds}
            onTagsSaved={(tagIds) => onTagged({ tagIds })}
            quick={quickTags}
            allTags
            groupPin={groupPin}
          />
        )}
      </div>
      {/* When a note was written and when it was last touched are the two
          things you want from a note you have not opened in months, and they
          were previously a 10px whisper carrying only half of it. */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-border2 px-5 py-2.5 font-mono text-[11.5px] text-faint max-lg:px-3 max-lg:py-2">
        {blank ? (
          <span>Nothing is saved until you write.</span>
        ) : (
          <>
            <span>Created {shortDate(note.createdAt)}</span>
            <span className="text-faint2">·</span>
            <span>Edited {shortDate(note.updatedAt)}</span>
          </>
        )}
        <span
          role="group"
          aria-label="Note color"
          className={cn(
            "ml-auto flex items-center gap-1.5",
            blank && "invisible",
          )}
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
        <span className={cn("text-faint2", blank && "invisible")}>autosaves</span>
      </div>
    </div>
  );
}
