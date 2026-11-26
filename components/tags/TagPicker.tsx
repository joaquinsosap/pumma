"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Plus, X } from "@/components/icons";
import type { Project, Tag } from "@/lib/schemas";
import { addTagAction } from "@/lib/actions/settings";
import { tagBg } from "@/lib/parse";
import { isLifeTag, SPECIAL_LIFE_TAGS } from "@/lib/life-area-sync";
import { canCreateTag, suggestTags, tagQuery } from "@/lib/tag-suggest";
import { trySave } from "@/lib/try-save";
import { paint } from "@/lib/themes";
import { cn } from "@/lib/utils";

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
}: Props) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState(false);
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
  const options = suggestTags(pool, selectedTagIds, query, projectId);
  const offerCreate = canCreateTag(all, query);
  const count = options.length + (offerCreate ? 1 : 0);
  const highlighted = Math.min(active, Math.max(count - 1, 0));

  // The panel scrolls, and the box sits at its foot: bring the list into view.
  const listRef = useRef<HTMLDivElement>(null);
  const showing = open && count > 0;
  useEffect(() => {
    if (showing) listRef.current?.scrollIntoView({ block: "nearest" });
  }, [showing]);

  const close = () => {
    setOpen(false);
    setQuery("");
    setActive(0);
  };

  const pick = (tag: Tag) => {
    onToggle(tag.id);
    setQuery("");
    setActive(0);
    inputRef.current?.focus();
  };

  const create = async () => {
    const name = tagQuery(query);
    if (!name || creating) return;
    setCreating(true);
    const res = await trySave(() => addTagAction(name));
    setCreating(false);
    if (!res?.ok || !res.data) return;
    const tag = res.data;
    setMade((prev) => [...prev, tag]);
    onToggle(tag.id);
    setQuery("");
    setActive(0);
    inputRef.current?.focus();
  };

  const whereItGoes = (tag: Tag) => {
    if (!tag.projectId || tag.projectId === projectId || !projects) return null;
    const title = projects.find((p) => p.id === tag.projectId)?.title;
    if (!title) return null;
    return projectId ? `moves to ${title}` : `files into ${title}`;
  };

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

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center gap-1.5">
        {lifeTags.map((tag) => chip(tag, on.has(tag.id)))}
        {chosen.map((tag) => chip(tag, true))}
        {open ? (
          <input
            ref={inputRef}
            autoFocus
            value={query}
            readOnly={creating}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onBlur={close}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive(Math.min(highlighted + 1, count - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive(Math.max(highlighted - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (highlighted < options.length) pick(options[highlighted]);
                else if (offerCreate) void create();
              } else if (e.key === "Escape") {
                // Closes the box, not the panel around it.
                e.preventDefault();
                e.stopPropagation();
                close();
              }
            }}
            placeholder="type a tag"
            aria-label="Add a tag"
            role="combobox"
            aria-expanded={count > 0}
            aria-controls={listId}
            aria-activedescendant={
              count > 0 ? `${listId}-${highlighted}` : undefined
            }
            className="w-36 rounded-lg border border-faint bg-transparent px-2 py-1 font-mono text-[11px] text-ink outline-none placeholder:text-faint2"
          />
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex items-center gap-1 rounded-lg border border-dashed border-border px-2 py-1 font-mono text-[11px] text-muted transition-colors hover:border-faint hover:text-ink"
          >
            <Plus className="h-3 w-3" />
            Tag
          </button>
        )}
      </div>

      {showing && (
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          className="mt-1.5 max-h-[200px] overflow-y-auto overscroll-contain rounded-lg border border-border p-1"
        >
          {options.map((tag, i) => {
            const where = whereItGoes(tag);
            return (
              <div
                key={tag.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === highlighted}
                // Keeps the box focused, so the click lands before the blur closes it.
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(tag)}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-[12px] text-ink",
                  i === highlighted && "bg-hover",
                )}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ background: paint(tag.color) }}
                />
                <span className="min-w-0 flex-1 truncate">{tag.name}</span>
                {where && (
                  <span className="shrink-0 truncate font-mono text-[9px] text-faint2">
                    {where}
                  </span>
                )}
              </div>
            );
          })}
          {offerCreate && (
            <div
              id={`${listId}-${options.length}`}
              role="option"
              aria-selected={highlighted === options.length}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(options.length)}
              onClick={() => void create()}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-[12px] text-muted",
                highlighted === options.length && "bg-hover",
              )}
            >
              <Plus className="h-3 w-3 shrink-0" />
              <span className="min-w-0 truncate">
                Create &ldquo;{tagQuery(query)}&rdquo;
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
