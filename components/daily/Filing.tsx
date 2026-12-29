"use client";

import { useState } from "react";
import { X } from "@/components/icons";
import { useShellLists } from "@/components/find/QuickFind";
import { AddTagButton, useTagSearch } from "@/components/tags/TagSearchBox";
import { knownFiling } from "@/lib/daily-review/filing";
import type { ViewRow } from "@/lib/daily-review/view";
import { isLifeTag } from "@/lib/life-area-sync";
import { tagBg } from "@/lib/parse";
import { isViewOnly } from "@/lib/sharing/rules";
import { paint } from "@/lib/themes";
import { cn } from "@/lib/utils";

export type Filed = { projectId: string | null; tagIds: string[] };

type Props = {
  value: Filed;
  disabled?: boolean;
  onChange: (next: Filed) => void;
};

/** What a new project or tag makes of the two together. */
function useFile({ value, onChange }: Props) {
  const lists = useShellLists();
  const file = (next: Filed) => {
    const filed = knownFiling(next, lists);
    onChange({
      // A project on the other side of life is not in the list, and stays.
      projectId:
        next.projectId === value.projectId ? value.projectId : filed.projectId,
      tagIds: filed.tagIds,
    });
  };
  return { ...lists, file };
}

/** The project of some work. */
export function ProjectPick({
  id,
  home,
  none = "No project",
  autoFocus,
  className,
  ...props
}: Props & {
  id?: string;
  /** Its project as the row shows it, when that one is not in the list the page has. */
  home: ViewRow["project"];
  /** What having none is called. */
  none?: string;
  autoFocus?: boolean;
  className?: string;
}) {
  const { value, disabled } = props;
  const { projects, tags, file } = useFile(props);
  const known = projects.filter(
    (p) => !isViewOnly(p) || p.id === value.projectId,
  );
  const away =
    value.projectId !== null && !known.some((p) => p.id === value.projectId);
  return (
    <select
      id={id}
      aria-label={id ? undefined : "Project"}
      autoFocus={autoFocus}
      value={value.projectId ?? ""}
      disabled={disabled}
      onChange={(e) =>
        file({
          projectId: e.target.value || null,
          // The tags of the project it leaves stay behind.
          tagIds: value.tagIds.filter(
            (t) => !tags.find((tag) => tag.id === t)?.projectId,
          ),
        })
      }
      className={cn("truncate", className)}
    >
      <option value="">{none}</option>
      {away && (
        <option value={value.projectId!}>
          {home?.title ?? "A project that is gone"}
        </option>
      )}
      {known.map((p) => (
        <option key={p.id} value={p.id}>
          {p.title}
        </option>
      ))}
    </select>
  );
}

/** The tags of some work. Only tags that exist: a new one would be saved before anybody said yes. */
export function TagPick(props: Props) {
  const { value, disabled } = props;
  const { projects, tags, file } = useFile(props);
  const [adding, setAdding] = useState(false);
  const plain = tags.filter((t) => !isLifeTag(t.name) && !t.isProjectPrimary);
  const box = useTagSearch({
    open: adding,
    tags,
    candidates: plain.filter((t) => !value.tagIds.includes(t.id)),
    projectId: value.projectId,
    projects,
    onPick: (tag) =>
      file({
        // A project's tag files the work there.
        projectId: tag.projectId ?? value.projectId,
        tagIds: [...value.tagIds, tag.id],
      }),
    onClose: () => setAdding(false),
  });
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-1.5">
        {plain
          .filter((t) => value.tagIds.includes(t.id))
          .map((tag) => (
            <button
              key={tag.id}
              type="button"
              disabled={disabled}
              title={`Take ${tag.name} off`}
              onClick={() =>
                props.onChange({
                  ...value,
                  tagIds: value.tagIds.filter((t) => t !== tag.id),
                })
              }
              className="flex max-w-full items-center gap-1.5 rounded-lg px-2 py-1 font-mono text-[11px] font-bold disabled:opacity-60"
              style={{ color: paint(tag.color), background: tagBg(tag.color) }}
            >
              <span className="truncate">{tag.name}</span>
              <X className="size-2.5 shrink-0 opacity-60" />
            </button>
          ))}
        {adding ? (
          box.input
        ) : (
          <AddTagButton disabled={disabled} onClick={() => setAdding(true)} />
        )}
      </div>
      {adding && box.list}
    </div>
  );
}
