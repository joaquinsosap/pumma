"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Tag } from "@/lib/schemas";
import { toggleEntityTag, type TaggableEntity } from "@/lib/actions/tags";
import { TagPicker, type GroupPin } from "@/components/tags/TagPicker";
import { trySave } from "@/lib/try-save";
import { useSyncedDraft } from "@/lib/use-synced-draft";

type Props = {
  entity: TaggableEntity;
  entityId: string;
  tags: Tag[];
  selectedTagIds: string[];
  /** Tags offered one tap away. */
  quick?: Tag[];
  /** Notes wear project tags too; habits, goals and projects take plain labels only. */
  allTags?: boolean;
  /** Notes only: the tag that decides the group, see TagPicker. */
  groupPin?: GroupPin;
  /** A note can stay open after its tags take it out of the current view. */
  onTagsSaved?: (tagIds: string[]) => void;
};

/**
 * Tags for the things that aren't tasks: habits, goals, projects, notes.
 *
 * The life tags come first and are always shown, selected or not: they're what
 * the personal/work split reads, so which one is on has to be visible without
 * opening anything. Ordinary labels are typed into "+ Tag".
 */
export function EntityTagRow({
  entity,
  entityId,
  tags,
  selectedTagIds,
  quick,
  allTags = false,
  groupPin,
  onTagsSaved,
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useSyncedDraft(selectedTagIds, entityId);

  const toggle = (tagId: string) => {
    const apply = !selected.includes(tagId);
    startTransition(async () => {
      const res = await trySave(() =>
        toggleEntityTag(entity, entityId, tagId, apply),
      );
      if (!res) return;
      const changed = (prev: string[]) => {
        const rest = prev.filter((id) => id !== tagId);
        return apply ? [...rest, tagId] : rest;
      };
      setSelected(changed);
      onTagsSaved?.(changed(selected));
      // A life tag can move a goal to the other column and drag a project's
      // tasks with it, so the server's version is the one to believe.
      router.refresh();
    });
  };

  return (
    <TagPicker
      tags={tags}
      selectedTagIds={selected}
      onToggle={toggle}
      labelsOnly={!allTags}
      quick={quick}
      disabled={pending}
      groupPin={groupPin}
    />
  );
}
