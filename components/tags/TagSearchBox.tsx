"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Plus } from "@/components/icons";
import type { Project, Tag } from "@/lib/schemas";
import { addTagAction } from "@/lib/actions/settings";
import { canCreateTag, suggestTags, tagQuery } from "@/lib/tag-suggest";
import { isLifeTag } from "@/lib/life-area-sync";
import { isReservedTagName } from "@/lib/omni-reserved";
import { trySave } from "@/lib/try-save";
import { paint } from "@/lib/themes";
import { cn } from "@/lib/utils";

type Options = {
  /** Whether the box is on screen; the list scrolls into view when it opens. */
  open: boolean;
  /** Every tag the account has: a name any of them holds can't be created again. */
  tags: Tag[];
  /** What the box may offer; leave out what is already on. */
  candidates: Tag[];
  onPick: (tag: Tag) => void;
  /** Offers Create for a new name, and gets the tag once it is made. */
  onCreated?: (tag: Tag) => void;
  onClose: () => void;
  /** Why a tag of the typed name can't be offered here, shown in place of an empty list. */
  explainTaken?: (tag: Tag) => string;
  /** Ranks this project's tags first and says where other projects' tags would move it. */
  projectId?: string | null;
  projects?: Project[];
  /** Answers in `chips`, on the input's own line and in the order given, instead of in the list under it. */
  beside?: boolean;
};

/** One line of tags that runs off to the right and fades there, instead of wrapping. */
export const chipLineClass =
  "overflow-hidden pr-6 [mask-image:linear-gradient(to_right,#000_calc(100%-24px),transparent)]";

/** The type-in tag box, as an input and the list under it, for callers to place in their own layout. */
export function useTagSearch({
  open,
  tags,
  candidates,
  onPick,
  onCreated,
  onClose,
  explainTaken,
  projectId = null,
  projects,
  beside = false,
}: Options) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState(false);

  const options =
    beside && !tagQuery(query)
      ? candidates.filter((t) => !isLifeTag(t.name))
      : suggestTags(candidates, [], query, projectId);
  const offerCreate = Boolean(onCreated) && canCreateTag(tags, query);
  const count = options.length + (offerCreate ? 1 : 0);
  const highlighted = Math.max(0, Math.min(active, count - 1));
  const showing = open && count > 0;
  // Nothing to offer for what was typed: say why rather than show nothing.
  const typed = tagQuery(query);
  const taken = typed ? tags.find((t) => t.name.toLowerCase() === typed) : undefined;
  const hint =
    open && typed && count === 0
      ? taken
        ? (explainTaken?.(taken) ?? `#${taken.name} is already on`)
        : isReservedTagName(typed)
          ? "That word is kept for dates and priorities"
          : null
      : null;

  // Panels scroll and the box often sits at their foot: bring the list into view.
  useEffect(() => {
    if (showing) listRef.current?.scrollIntoView({ block: "nearest" });
  }, [showing]);

  // The chips run past the edge of their line: bring the one Enter takes back into it.
  const litId = `${listId}-${highlighted}`;
  useEffect(() => {
    if (!showing || !beside) return;
    const lit = document.getElementById(litId);
    if (highlighted === 0) lit?.parentElement?.scrollTo({ left: 0 });
    else lit?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [showing, beside, litId, highlighted, query]);

  const close = () => {
    setQuery("");
    setActive(0);
    onClose();
  };

  const pick = (tag: Tag) => {
    onPick(tag);
    setQuery("");
    setActive(0);
    inputRef.current?.focus();
  };

  const create = async () => {
    const name = tagQuery(query);
    if (!name || creating || !onCreated) return;
    setCreating(true);
    const res = await trySave(() => addTagAction(name));
    setCreating(false);
    if (!res?.ok || !res.data) return;
    onCreated(res.data);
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

  const input = (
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
        // Chips lie sideways: right goes on once the caret is at the end of the word, left comes back.
        const atEnd = e.currentTarget.selectionStart === query.length;
        const right = beside && e.key === "ArrowRight" && atEnd;
        const left = beside && e.key === "ArrowLeft" && atEnd && highlighted > 0;
        if (e.key === "ArrowDown" || right) {
          e.preventDefault();
          if (count > 0) setActive(Math.min(highlighted + 1, count - 1));
        } else if (e.key === "ArrowUp" || left) {
          e.preventDefault();
          setActive(Math.max(highlighted - 1, 0));
        } else if (e.key === "Enter") {
          e.preventDefault();
          if (options[highlighted]) pick(options[highlighted]);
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
      aria-expanded={showing}
      aria-controls={listId}
      aria-activedescendant={showing ? `${listId}-${highlighted}` : undefined}
      className="w-36 rounded-lg border border-faint bg-transparent px-2 py-1 font-mono text-[11px] text-ink outline-none placeholder:text-faint2"
    />
  );

  const row = (
    key: string,
    i: number,
    onClick: () => void,
    children: React.ReactNode,
    muted = false,
  ) => (
    <div
      key={key}
      id={`${listId}-${i}`}
      role="option"
      aria-selected={i === highlighted}
      // Keeps the box focused, so the click lands before the blur closes it.
      onMouseDown={(e) => e.preventDefault()}
      onMouseEnter={() => setActive(i)}
      onClick={onClick}
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-[12px]",
        muted ? "text-muted" : "text-ink",
        i === highlighted && "bg-hover",
      )}
    >
      {children}
    </div>
  );

  const list = showing ? (
    <div
      ref={listRef}
      id={listId}
      role="listbox"
      className="mt-1.5 max-h-[200px] overflow-y-auto overscroll-contain rounded-lg border border-border p-1"
    >
      {options.map((tag, i) => {
        const where = whereItGoes(tag);
        return row(tag.id, i, () => pick(tag), (
          <>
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
          </>
        ));
      })}
      {offerCreate &&
        row(
          "create",
          options.length,
          () => void create(),
          <>
            <Plus className="h-3 w-3 shrink-0" />
            <span className="min-w-0 truncate">
              Create &ldquo;{tagQuery(query)}&rdquo;
            </span>
          </>,
          true,
        )}
    </div>
  ) : null;

  const chip = (i: number, onClick: () => void, children: React.ReactNode, fresh = false) => (
    <div
      key={fresh ? "create" : options[i].id}
      id={`${listId}-${i}`}
      role="option"
      aria-selected={i === highlighted}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        "flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-[11px] font-medium",
        fresh && "border-dashed",
        i === highlighted
          ? "border-faint bg-hover text-ink"
          : cn("text-muted hover:border-faint", fresh ? "border-faint2" : "border-border bg-surface"),
      )}
    >
      {children}
    </div>
  );

  const chips = showing ? (
    <div id={listId} role="listbox" className="flex min-w-[200px] flex-1 items-center gap-1.5">
      {options.length > 0 && (
        <div className={cn("flex min-w-0 items-center gap-1.5 scroll-pr-6", chipLineClass)}>
          {options.map((tag, i) =>
            chip(i, () => pick(tag), (
              <>
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ background: paint(tag.color) }}
                />
                {tag.name}
                {typed && i === highlighted && <span className="text-faint2">↵</span>}
              </>
            )),
          )}
        </div>
      )}
      {offerCreate &&
        chip(
          options.length,
          () => void create(),
          <>
            <Plus className="h-3 w-3 shrink-0" />
            Create &ldquo;{typed}&rdquo;
          </>,
          true,
        )}
    </div>
  ) : hint ? (
    <p className="m-0 min-w-[200px] flex-1 font-mono text-[10px] leading-[1.25] text-faint2">{hint}</p>
  ) : null;

  return {
    input,
    chips,
    list:
      list ??
      (hint ? (
        <p className="m-0 mt-1.5 font-mono text-[10px] text-faint2">{hint}</p>
      ) : null),
  };
}

/** The dashed "+ Tag" button that opens the box. */
export function AddTagButton({
  onClick,
  disabled,
  title,
}: {
  onClick: () => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={title}
      className="flex items-center gap-1 rounded-lg border border-dashed border-faint2 px-2 py-1 font-mono text-[11px] text-muted transition-colors hover:border-faint hover:text-ink disabled:opacity-40"
    >
      <Plus className="h-3 w-3" />
      Tag
    </button>
  );
}
