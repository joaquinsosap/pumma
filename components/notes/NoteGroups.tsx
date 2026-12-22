"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import type { Note, Tag } from "@/lib/schemas";
import {
  folderKey,
  foldersOf,
  noteFolderGroups,
  noteTagGroups,
  type Folder,
} from "@/lib/note-folders";
import {
  putTagsInFolderAction,
  removeFolderAction,
  renameFolderAction,
  setFolderTagsAction,
} from "@/lib/actions/note-folders";
import { trySave } from "@/lib/try-save";
import { removalKey, useRemoval } from "@/components/shell/RemovalProvider";
import { paint } from "@/lib/themes";
import { tagBg } from "@/lib/parse";
import { isLifeTag } from "@/lib/life-area-sync";
import { cn } from "@/lib/utils";
import { ChevronRight, MoreHorizontal, Plus, X } from "@/components/icons";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { AddTagButton, useTagSearch } from "@/components/tags/TagSearchBox";

export type NoteGroupMode = "tag" | "folder";

type Group = {
  key: string;
  label: string;
  /** The colour the folder wears; null for the group of what is left over. */
  color: string | null;
  notes: Note[];
  tag?: Tag;
  folder?: Folder<Tag>;
};

type Props = {
  mode: NoteGroupMode;
  /** Already sorted; each group keeps this order. */
  notes: Note[];
  tags: Tag[];
  openNoteId: string | null;
  renderNote: (note: Note) => ReactNode;
  onModeChange: (mode: NoteGroupMode) => void;
};

/** The By tag / Folders switch over the grouped list. */
export function NoteGroupSwitch({
  mode,
  onChange,
}: {
  mode: NoteGroupMode;
  onChange: (mode: NoteGroupMode) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Group notes"
      className="mb-2 flex shrink-0 rounded-[9px] bg-chip p-[3px]"
    >
      {(
        [
          ["tag", "By tag"],
          ["folder", "Folders"],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={mode === value}
          onClick={() => onChange(value)}
          className={cn(
            "flex-1 rounded-[7px] py-1 text-[12px] transition-colors",
            mode === value
              ? "bg-surface font-semibold text-ink shadow-sm"
              : "text-muted hover:text-ink",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** A folder, closed or opening, in the colour of what it holds. Dashed for the leftovers. */
function FolderGlyph({ color, open }: { color: string | null; open: boolean }) {
  const back =
    "M1 4a2 2 0 0 1 2-2h6l2 2.5h10a2 2 0 0 1 2 2V16a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2z";
  if (!color) {
    return (
      <svg viewBox="0 0 24 20" aria-hidden className="h-[15px] w-[18px] shrink-0">
        <path
          d={back}
          fill="none"
          stroke="var(--faint2)"
          strokeWidth={1.6}
          strokeDasharray="3 2"
        />
      </svg>
    );
  }
  const fill = paint(color);
  return (
    <svg viewBox="0 0 24 20" aria-hidden className="h-[15px] w-[18px] shrink-0">
      <path d={back} style={{ fill }} opacity={0.5} />
      {/* The front flap tips forward as the folder opens. */}
      <path
        d={
          open
            ? "M4 8.5h19.2l-2.4 7.9A2 2 0 0 1 18.9 18H3a2 2 0 0 1-2-2l3-7.5z"
            : "M1 7.5h22V16a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2z"
        }
        style={{ fill, transition: "d 0.25s cubic-bezier(0.22, 1, 0.36, 1)" }}
      />
    </svg>
  );
}

function TagMini({ tag }: { tag: Tag }) {
  return (
    <span
      className="truncate rounded px-1.5 py-px font-mono text-[9px] font-medium"
      style={{ color: paint(tag.color), background: tagBg(tag.color) }}
    >
      {tag.name}
    </span>
  );
}

/**
 * Picks the tags a folder holds: what is in, each with a cross, and the
 * type-in box. A tag already in another folder says it moves.
 */
function FolderTagsField({
  tags,
  picked,
  folderName,
  onChange,
}: {
  tags: Tag[];
  picked: string[];
  /** The folder being edited, so its own tags don't read as moving in. */
  folderName?: string;
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [made, setMade] = useState<Tag[]>([]);
  const all = [...tags, ...made.filter((m) => !tags.some((t) => t.id === m.id))];
  const byId = new Map(all.map((t) => [t.id, t]));
  const on = new Set(picked);
  const box = useTagSearch({
    open,
    tags: all,
    candidates: all.filter((t) => !on.has(t.id) && !isLifeTag(t.name)),
    onPick: (tag) => onChange([...picked, tag.id]),
    onCreated: (tag) => {
      setMade((prev) => [...prev, tag]);
      onChange([...picked, tag.id]);
    },
    onClose: () => setOpen(false),
    explainTaken: (tag) =>
      isLifeTag(tag.name)
        ? `#${tag.name} rides on nearly everything, so it can't be a folder's`
        : `#${tag.name} is already in`,
  });
  const moving = picked
    .map((id) => byId.get(id))
    .filter(
      (t): t is Tag =>
        Boolean(t?.folder) &&
        t!.folder!.trim().toLowerCase() !== (folderName ?? "").trim().toLowerCase(),
    );

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center gap-1.5">
        {picked.map((id) => {
          const tag = byId.get(id);
          if (!tag) return null;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(picked.filter((x) => x !== id))}
              title={`Take #${tag.name} out`}
              className="flex items-center gap-1.5 rounded-lg px-2 py-1 font-mono text-[11px] font-semibold"
              style={{ color: paint(tag.color), background: tagBg(tag.color) }}
            >
              <span
                aria-hidden
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: paint(tag.color) }}
              />
              {tag.name}
              <X className="h-2.5 w-2.5 opacity-60" />
            </button>
          );
        })}
        {open ? box.input : <AddTagButton onClick={() => setOpen(true)} />}
      </div>
      {open && box.list}
      {moving.length > 0 && (
        <p className="m-0 mt-1.5 font-mono text-[10px] text-faint">
          {moving
            .map((t) => `#${t.name} moves here from ${t.folder}`)
            .join(", ")}
        </p>
      )}
    </div>
  );
}

/** A press that leaves focus where it is: the tag box closes on blur, and the list closing under the
 * pointer would move the button before the click lands. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

/** The list grouped: by each note's first own tag, or by the folders made from tags. */
export function NoteGroups({
  mode,
  notes,
  tags,
  openNoteId,
  renderNote,
  onModeChange,
}: Props) {
  const [pending, startTransition] = useTransition();
  // A folder just removed lets go of its tags at once, so its notes show as
  // not in a folder while the server catches up.
  const { gone, remove: removeNow } = useRemoval();
  const shownTags = useMemo(
    () =>
      tags.map((t) =>
        t.folder && gone.has(removalKey.folder(folderKey(t.folder)))
          ? { ...t, folder: null }
          : t,
      ),
    [tags, gone],
  );
  const folders = useMemo(() => foldersOf(shownTags), [shownTags]);

  const groups: Group[] = useMemo(
    () =>
      mode === "tag"
        ? noteTagGroups(notes, shownTags).map((g) => ({
            key: g.key,
            label: g.tag ? g.tag.name : "No tag",
            color: g.tag?.color ?? null,
            notes: g.notes,
            tag: g.tag ?? undefined,
          }))
        : noteFolderGroups(notes, shownTags).map((g) => ({
            key: g.key,
            label: g.folder ? g.folder.name : "Not in a folder",
            color: g.folder?.tags[0]?.color ?? null,
            notes: g.notes,
            folder: g.folder ?? undefined,
          })),
    [mode, notes, shownTags],
  );

  // Which groups are open, per way of grouping, kept on this device.
  const storeKey = `pumma:notes-open:${mode}`;
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());
  // Which store the open groups were read from: switching modes must not write one mode's groups under the other's key.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  useLayoutEffect(() => {
    let stored: unknown = null;
    try {
      stored = JSON.parse(window.localStorage.getItem(storeKey) ?? "null");
    } catch {
      // No storage, or something unreadable in it: every group starts closed.
    }
    setOpenKeys(
      new Set(Array.isArray(stored) ? stored.filter((k) => typeof k === "string") : []),
    );
    setLoadedKey(storeKey);
  }, [storeKey]);
  const loaded = loadedKey === storeKey;
  const keep = (next: Set<string>) => {
    setOpenKeys(next);
    try {
      window.localStorage.setItem(storeKey, JSON.stringify([...next]));
    } catch {
      // Not remembered, still open for this visit.
    }
  };
  const toggle = (key: string) => {
    const next = new Set(openKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    keep(next);
  };

  // The open note's group opens by itself, once per note: closing it again sticks.
  const openNoteGroup = groups.find((g) =>
    g.notes.some((n) => n.id === openNoteId),
  )?.key;
  const openedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!loaded || !openNoteGroup || !openNoteId) return;
    const marker = `${mode}:${openNoteId}:${openNoteGroup}`;
    if (openedFor.current === marker) return;
    openedFor.current = marker;
    if (!openKeys.has(openNoteGroup)) keep(new Set([...openKeys, openNoteGroup]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, openNoteGroup, openNoteId, mode]);

  const [menu, setMenu] = useState<string | null>(null);
  const [menuView, setMenuView] = useState<"main" | "pick">("main");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [editingTags, setEditingTags] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newTags, setNewTags] = useState<string[]>([]);

  const openMenu = (key: string | null) => {
    setMenu(key);
    setMenuView("main");
  };

  const makeFolderFrom = (tag: Tag) =>
    startTransition(async () => {
      openMenu(null);
      const res = await trySave(() =>
        putTagsInFolderAction({ name: tag.name, tagIds: [tag.id] }),
      );
      if (!res?.ok) return;
      toast.success(`Folder ${res.data?.name ?? tag.name} made`, {
        action: { label: "Show", onClick: () => onModeChange("folder") },
      });
    });

  const putInFolder = (tag: Tag, folder: Folder<Tag>) =>
    startTransition(async () => {
      openMenu(null);
      const res = await trySave(() =>
        putTagsInFolderAction({ name: folder.name, tagIds: [tag.id] }),
      );
      if (!res?.ok) return;
      toast.success(`#${tag.name} is in ${folder.name} now`);
    });

  const takeOut = (tag: Tag) =>
    startTransition(async () => {
      openMenu(null);
      const folder = folders.find((f) => f.tags.some((t) => t.id === tag.id));
      if (!folder) return;
      const res = await trySave(() =>
        setFolderTagsAction({
          name: folder.name,
          tagIds: folder.tags.filter((t) => t.id !== tag.id).map((t) => t.id),
        }),
      );
      if (!res?.ok) return;
      toast.success(`#${tag.name} left ${folder.name}`);
    });

  const rename = (folder: Folder<Tag>, to: string) => {
    setRenaming(null);
    if (!to.trim() || to.trim() === folder.name) return;
    startTransition(async () => {
      const res = await trySave(() =>
        renameFolderAction({ from: folder.name, to }),
      );
      // An open folder stays open under its new name.
      const was = `folder:${folder.key}`;
      if (res?.ok && res.data && openKeys.has(was)) {
        const next = new Set(openKeys);
        next.delete(was);
        next.add(`folder:${res.data.name.toLowerCase()}`);
        keep(next);
      }
    });
  };

  const saveTags = (folder: Folder<Tag>, next: string[]) => {
    setEditingTags(null);
    const before = folder.tags.map((t) => t.id);
    if (next.length === before.length && next.every((id) => before.includes(id)))
      return;
    startTransition(async () => {
      // Tags joining go in first, so a tag moving from another folder leaves it.
      const joining = next.filter((id) => !before.includes(id));
      if (joining.length) {
        const res = await trySave(() =>
          putTagsInFolderAction({ name: folder.name, tagIds: joining }),
        );
        if (!res?.ok) return;
      }
      const res = await trySave(() =>
        setFolderTagsAction({ name: folder.name, tagIds: next }),
      );
      if (res?.ok && !next.length) {
        toast.success(`Folder ${folder.name} is gone, it had no tags left`);
      }
    });
  };

  const remove = (folder: Folder<Tag>) => {
    openMenu(null);
    const before = folder.tags.map((t) => t.id);
    removeNow(
      removalKey.folder(folder.key),
      () => removeFolderAction(folder.name),
      () =>
        toast.success(`Folder ${folder.name} removed, its notes stay`, {
          action: {
            label: "Undo",
            onClick: () =>
              startTransition(async () => {
                await trySave(() =>
                  putTagsInFolderAction({ name: folder.name, tagIds: before }),
                );
              }),
          },
        }),
    );
  };

  const create = () => {
    const name = newName.trim();
    if (!name) {
      toast.error("Give the folder a name");
      return;
    }
    const taken = folders.find((f) => f.key === folderKey(name));
    if (taken) {
      toast.error(`There is already a folder called ${taken.name}. Add tags to it from its menu.`);
      return;
    }
    if (!newTags.length) {
      toast.error("Pick a tag for the folder: its notes are the ones that go in");
      return;
    }
    startTransition(async () => {
      const res = await trySave(() =>
        putTagsInFolderAction({ name, tagIds: newTags, fresh: true }),
      );
      if (!res?.ok) return;
      setCreating(false);
      setNewName("");
      setNewTags([]);
      const made = res.data?.name ?? name;
      keep(new Set([...openKeys, `folder:${made.toLowerCase()}`]));
    });
  };

  const menuItem = (label: ReactNode, onClick: () => void, danger = false) => (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] font-medium hover:bg-hover",
        danger ? "text-tasks" : "text-ink",
      )}
    >
      {label}
    </button>
  );

  const menuFor = (group: Group) => {
    if (group.tag) {
      const tag = group.tag;
      const home = folders.find((f) => f.tags.some((t) => t.id === tag.id));
      const others = folders.filter((f) => f !== home);
      if (menuView === "pick") {
        return (
          <>
            <p className="m-0 px-2 pb-1 pt-0.5 font-mono text-[10px] uppercase tracking-widest text-faint2">
              Put #{tag.name} in
            </p>
            {others.map((f) => (
              <div key={f.key}>
                {menuItem(
                  <>
                    <FolderGlyph color={f.tags[0]?.color ?? null} open={false} />
                    <span className="truncate">{f.name}</span>
                  </>,
                  () => putInFolder(tag, f),
                )}
              </div>
            ))}
          </>
        );
      }
      return (
        <>
          {home ? (
            <>
              <p className="m-0 px-2 pb-1 pt-0.5 text-[11.5px] text-faint">
                In the folder {home.name}
              </p>
              {menuItem(`Take #${tag.name} out of ${home.name}`, () => takeOut(tag))}
            </>
          ) : (
            menuItem(
              <>
                <Plus className="h-3.5 w-3.5 text-faint" />
                Make a folder from #{tag.name}
              </>,
              () => makeFolderFrom(tag),
            )
          )}
          {others.length > 0 &&
            menuItem(
              <>
                <span className="flex-1">Put #{tag.name} in a folder</span>
                <ChevronRight className="h-3 w-3 text-faint" />
              </>,
              () => setMenuView("pick"),
            )}
        </>
      );
    }
    if (group.folder) {
      const folder = group.folder;
      return (
        <>
          {menuItem("Rename", () => {
            openMenu(null);
            setRenaming(group.key);
          })}
          {menuItem("Tags in this folder", () => {
            openMenu(null);
            setTagDraft(folder.tags.map((t) => t.id));
            setEditingTags(group.key);
          })}
          <div className="my-1 h-px bg-border2" />
          {menuItem(
            <>
              <span className="flex-1">Remove folder</span>
              <span className="font-mono text-[10px] text-faint">notes stay</span>
            </>,
            () => remove(folder),
            true,
          )}
        </>
      );
    }
    return null;
  };

  const emptyFolders = mode === "folder" && folders.length === 0;

  return (
    // Dims only for a slow save: a quick one would blink the whole list.
    <div className={cn("flex flex-col gap-0.5", pending && "opacity-80 transition-opacity delay-[600ms]")}>
      {emptyFolders && !creating && (
        <div className="mb-2 rounded-[10px] border border-dashed border-border px-3 py-3 text-[12px] leading-snug text-muted">
          No folders yet. A folder gathers the notes of the tags you give it.
          Make one below, or{" "}
          <span className="[@media(hover:none)]:hidden">right-click a group in By tag.</span>
          <span className="hidden [@media(hover:none)]:inline">tap ⋯ on a group in By tag.</span>
        </div>
      )}
      {groups.map((group) => {
        const open = openKeys.has(group.key);
        const menuable = Boolean(group.tag || group.folder);
        return (
          <div key={group.key} className="animate-pumma-view">
            <div
              className="group/head relative flex items-center gap-1 rounded-[9px] pr-1 hover:bg-hover"
              onContextMenu={(e) => {
                if (!menuable) return;
                e.preventDefault();
                openMenu(group.key);
              }}
            >
              {renaming === group.key && group.folder ? (
                <div className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5">
                  <ChevronRight
                    className={cn("h-3 w-3 shrink-0 text-faint", open && "rotate-90")}
                  />
                  <FolderGlyph color={group.color} open={open} />
                  <input
                    autoFocus
                    defaultValue={group.folder.name}
                    aria-label="Folder name"
                    maxLength={40}
                    onFocus={(e) => e.currentTarget.select()}
                    onBlur={(e) => rename(group.folder!, e.currentTarget.value)}
                    onKeyDown={(e) => {
                      // Enter that confirms a word in a Japanese or Chinese keyboard is not the end of the name.
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        setRenaming(null);
                      }
                    }}
                    className="min-w-0 flex-1 rounded-md bg-surface px-1.5 py-0.5 text-[13px] font-semibold text-ink outline-none ring-1 ring-faint"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => toggle(group.key)}
                  aria-expanded={open}
                  className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left"
                >
                  <ChevronRight
                    className={cn(
                      "h-3 w-3 shrink-0 text-faint transition-transform duration-200",
                      open && "rotate-90",
                    )}
                  />
                  <FolderGlyph color={group.color} open={open} />
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate text-[13px]",
                      group.color ? "font-semibold text-ink" : "font-medium text-muted",
                    )}
                  >
                    {group.label}
                  </span>
                  {group.folder && (
                    <span className="flex min-w-0 max-w-[45%] shrink items-center gap-1 overflow-hidden">
                      {group.folder.tags.slice(0, 2).map((t) => (
                        <TagMini key={t.id} tag={t} />
                      ))}
                      {group.folder.tags.length > 2 && (
                        <span className="font-mono text-[9px] text-faint">
                          +{group.folder.tags.length - 2}
                        </span>
                      )}
                    </span>
                  )}
                  <span className="min-w-[14px] shrink-0 text-right font-mono text-[10.5px] font-semibold text-faint">
                    {group.notes.length}
                  </span>
                </button>
              )}
              {menuable && (
                <Popover
                  open={menu === group.key}
                  onOpenChange={(o) => openMenu(o ? group.key : null)}
                >
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      aria-label={`More for ${group.label}`}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-faint opacity-0 transition-opacity hover:text-ink focus-visible:opacity-100 group-hover/head:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    className="w-60 border border-border p-1.5"
                    onCloseAutoFocus={(e) => e.preventDefault()}
                  >
                    {menuFor(group)}
                  </PopoverContent>
                </Popover>
              )}
            </div>

            {editingTags === group.key && group.folder && (
              <div className="mb-1.5 ml-[26px] mt-1 rounded-[10px] border border-border bg-surface p-2.5">
                <FolderTagsField
                  tags={tags}
                  picked={tagDraft}
                  folderName={group.folder.name}
                  onChange={setTagDraft}
                />
                <div className="mt-2 flex justify-end gap-1.5">
                  <button
                    type="button"
                    onMouseDown={keepFocus}
                    onClick={() => setEditingTags(null)}
                    className="rounded-md px-2.5 py-1 text-[11.5px] font-semibold text-muted hover:text-ink"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onMouseDown={keepFocus}
                    onClick={() => saveTags(group.folder!, tagDraft)}
                    className="rounded-md bg-ink px-2.5 py-1 text-[11.5px] font-bold text-background"
                  >
                    Save
                  </button>
                </div>
              </div>
            )}

            {/* Rows grow from nothing as a group opens; a closed group's cards are out of reach of Tab too. */}
            <div
              className={cn(
                "grid transition-[grid-template-rows] duration-300 ease-out",
                open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
              )}
              inert={!open}
            >
              <div className="min-h-0 overflow-hidden">
                <div className="mb-1.5 ml-[14px] mt-0.5 flex flex-col gap-2 border-l-[1.5px] border-border pl-2.5">
                  {group.notes.length ? (
                    group.notes.map((n) => renderNote(n))
                  ) : (
                    <p className="m-0 py-1.5 text-[11.5px] text-faint">
                      Nothing here yet. Notes with{" "}
                      {group.folder?.tags.map((t) => `#${t.name}`).join(" or ")}{" "}
                      land here.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })}

      {mode === "folder" &&
        (creating ? (
          <div className="mt-1.5 rounded-[11px] border-[1.5px] border-ink bg-surface p-2.5 shadow-[2px_2px_0_var(--shadow)]">
            <input
              autoFocus
              value={newName}
              maxLength={40}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") create();
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setCreating(false);
                }
              }}
              placeholder="Folder name"
              aria-label="Folder name"
              className="w-full border-b border-border2 bg-transparent pb-2 text-[13px] font-semibold text-ink outline-none placeholder:text-faint2"
            />
            <div className="mt-2">
              <FolderTagsField tags={tags} picked={newTags} onChange={setNewTags} />
            </div>
            <div className="mt-2.5 flex justify-end gap-1.5">
              <button
                type="button"
                onMouseDown={keepFocus}
                onClick={() => setCreating(false)}
                className="rounded-md px-2.5 py-1 text-[11.5px] font-semibold text-muted hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                onMouseDown={keepFocus}
                onClick={create}
                disabled={pending}
                className="rounded-md bg-ink px-3 py-1 text-[11.5px] font-bold text-background disabled:opacity-50"
              >
                Create folder
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setCreating(true)}
            // The edge is inline: the theme redraws a button that names a border colour, and this one is dashed.
            className="mt-1.5 flex items-center gap-2 rounded-[10px] px-2.5 py-2 text-[12.5px] text-muted transition-colors hover:text-ink"
            style={{ border: "1.5px dashed var(--border)" }}
          >
            <Plus className="h-3.5 w-3.5" />
            New folder
          </button>
        ))}
    </div>
  );
}
