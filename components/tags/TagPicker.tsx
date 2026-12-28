"use client";

import { useState } from "react";
import { Pin, X } from "@/components/icons";
import type { Project, Tag } from "@/lib/schemas";
import { tagBg } from "@/lib/parse";
import { isLifeTag, SPECIAL_LIFE_TAGS } from "@/lib/life-area-sync";
import { noteGroupTag } from "@/lib/note-folders";
import { paint } from "@/lib/themes";
import { cn } from "@/lib/utils";
import { AddTagButton, chipLineClass, useTagSearch } from "@/components/tags/TagSearchBox";

/** Only notes let you choose which tag groups them. */
export type GroupPin = {
  tagId: string | null;
  onPin: (tagId: string) => void;
};

type Props = {
  tags: Tag[];
  selectedTagIds: string[];
  onToggle: (tagId: string) => void;
  /** Names the project a project tag files into, in the list. */
  projects?: Project[];
  /** The project the thing sits in: its tags come first in the list. */
  projectId?: string | null;
  /** Habits, goals and projects take plain labels only: a project tag files nothing there. */
  labelsOnly?: boolean;
  /** While a save is out: the chips wait, the box stays typeable. */
  disabled?: boolean;
  /** Only the tags given, each a click on or off: nothing to search, nothing new. */
  fixed?: boolean;
  /** Tags one tap away, after "+ Tag", and what the box offers first. What it already wears is left out. */
  quick?: Tag[];
  /** A pin on each tag it wears but Personal and Work. Suggestions still just add the tag. */
  groupPin?: GroupPin;
};

/** Compact chips (life tags, then what it wears) and "+ Tag", a box that suggests as you type and creates a name nobody has. */
export function TagPicker({
  tags,
  selectedTagIds,
  onToggle,
  projects,
  projectId = null,
  labelsOnly = false,
  disabled = false,
  fixed = false,
  quick,
  groupPin,
}: Props) {
  const [open, setOpen] = useState(false);
  // With tags one tap away the box answers in their place, to its right. A phone has no room there.
  const [beside, setBeside] = useState(false);
  // A tag made here shows before the page's own list catches up.
  const [made, setMade] = useState<Tag[]>([]);

  const all = [...tags, ...made.filter((m) => !tags.some((t) => t.id === m.id))];
  const byId = new Map(all.map((t) => [t.id, t]));
  const on = new Set(selectedTagIds);
  const lifeTags = SPECIAL_LIFE_TAGS.map((name) =>
    all.find((t) => t.name.toLowerCase() === name),
  ).filter((t): t is Tag => Boolean(t));
  const chosen = selectedTagIds
    .map((id) => byId.get(id))
    .filter((t): t is Tag => Boolean(t) && !isLifeTag(t!.name));
  const pool = labelsOnly ? all.filter((t) => !t.projectId) : all;

  const near = (quick ?? []).filter((t) => !on.has(t.id));
  const nearIds = new Set(near.map((t) => t.id));

  const box = useTagSearch({
    open,
    beside,
    tags: all,
    // In the order the line shows them, so opening the box moves nothing.
    candidates: [...near, ...pool.filter((t) => !on.has(t.id) && !nearIds.has(t.id))],
    projectId,
    projects,
    onPick: (tag) => onToggle(tag.id),
    onCreated: (tag) => {
      setMade((prev) => [...prev, tag]);
      onToggle(tag.id);
    },
    onClose: () => setOpen(false),
    explainTaken: (tag) =>
      on.has(tag.id)
        ? `#${tag.name} is already on`
        : isLifeTag(tag.name)
          ? `#${tag.name} is the chip above`
          : `#${tag.name} files into a project, so it can't go here`,
  });

  const chip = (tag: Tag, isOn: boolean) => (
    <button
      key={tag.id}
      type="button"
      disabled={disabled}
      onClick={() => onToggle(tag.id)}
      title={isOn ? `Take ${tag.name} off` : `Add ${tag.name}`}
      className={cn(
        "flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-[11px] transition-all disabled:opacity-60",
        isOn
          ? "border-2 font-bold shadow-[1px_1px_0_var(--shadow)]"
          : "border-border bg-surface2/60 font-medium text-muted hover:border-faint hover:bg-surface2",
      )}
      style={
        isOn
          ? {
              color: paint(tag.color),
              background: tagBg(tag.color),
              borderColor: paint(tag.color),
            }
          : undefined
      }
    >
      <span
        className="h-2 w-2 shrink-0 rounded-full ring-1 ring-black/5"
        style={{ background: paint(tag.color) }}
      />
      <span className="truncate">{tag.name}</span>
      {isOn && <X className="h-2.5 w-2.5 shrink-0 opacity-60" />}
    </button>
  );

  const groupedUnder =
    groupPin &&
    noteGroupTag({ tagIds: selectedTagIds, groupTagId: groupPin.tagId }, byId);

  // Separate buttons so pressing the pin can never take the tag off.
  const selectedChip = (tag: Tag) => {
    if (!groupPin) return chip(tag, true);
    const current = tag.id === groupedUnder?.id;
    const label = `Group this note under ${tag.name}`;
    return (
      <span
        key={tag.id}
        // Closing search on press would move the button before the tap lands.
        onMouseDown={open ? (e) => e.preventDefault() : undefined}
        className="flex max-w-full items-stretch rounded-lg border-2 font-mono text-[11px] font-bold shadow-[1px_1px_0_var(--shadow)]"
        style={{
          color: paint(tag.color),
          background: tagBg(tag.color),
          borderColor: paint(tag.color),
        }}
      >
        <button
          type="button"
          disabled={disabled}
          aria-pressed={current}
          aria-label={label}
          title={current ? `Grouped under ${tag.name}` : label}
          onClick={(e) => {
            if (open) e.currentTarget.focus({ preventScroll: true });
            if (groupPin.tagId !== tag.id) groupPin.onPin(tag.id);
          }}
          className="flex min-h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-current/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink disabled:opacity-60 pointer-coarse:min-h-9 pointer-coarse:w-9"
        >
          <Pin
            aria-hidden
            className="size-3.5 pointer-coarse:size-4"
            fill={current ? "currentColor" : "none"}
          />
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={(e) => {
            if (open) e.currentTarget.focus({ preventScroll: true });
            onToggle(tag.id);
          }}
          aria-label={`Take ${tag.name} off`}
          title={`Take ${tag.name} off`}
          className="flex min-w-0 items-center gap-1.5 rounded-md py-1 pl-1 pr-2 hover:bg-current/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink disabled:opacity-60"
        >
          <span className="truncate">{tag.name}</span>
          <X className="h-2.5 w-2.5 shrink-0 opacity-60" />
        </button>
      </span>
    );
  };

  return (
    <div className="flex flex-col">
      <div
        className={cn(
          "flex flex-wrap items-center gap-1.5",
          // A pin is made for a finger there, and its line grows with it.
          groupPin && "pointer-coarse:items-stretch",
        )}
      >
        {/* Personal and Work never make a group, so they get no pin. */}
        {lifeTags.map((tag) => chip(tag, on.has(tag.id)))}
        {fixed ? (
          tags.map((tag) => chip(tag, on.has(tag.id)))
        ) : (
          <>
            {chosen.map(selectedChip)}
            {open ? (
              box.input
            ) : (
              <AddTagButton
                onClick={() => {
                  setBeside(
                    Boolean(quick) && window.matchMedia("(min-width: 768px)").matches,
                  );
                  setOpen(true);
                }}
              />
            )}
            {/* A phone has no room to spare for tags it does not wear: there, "+ Tag" is the way. */}
            {!open && near.length > 0 && (
              <div
                className={cn(
                  "flex min-w-[200px] flex-1 items-center gap-1.5 max-md:hidden [&>button]:shrink-0",
                  chipLineClass,
                )}
              >
                {near.map((tag) => chip(tag, false))}
              </div>
            )}
            {open && beside && box.chips}
          </>
        )}
      </div>
      {open && !beside && box.list}
    </div>
  );
}
