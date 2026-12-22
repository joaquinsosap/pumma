"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { X, Star } from "@/components/icons";
import { AddTagButton, useTagSearch } from "@/components/tags/TagSearchBox";
import { toast } from "sonner";
import type { Project, Tag } from "@/lib/schemas";
import {
  attachTagToProjectAction,
  detachTagFromProjectAction,
} from "@/lib/actions/projects";
import { renameProjectTagAction } from "@/lib/actions/tags";
import { tagsForProject } from "@/lib/project-tags";
import { isLifeTag } from "@/lib/life-area-sync";
import { trySave } from "@/lib/try-save";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { paint } from "@/lib/themes";

/** What a tag brings along, and who sees it from then on. */
function movesIn(
  count: number,
  tagName: string,
  title: string,
  seenBy: string | null,
): string {
  const what = `${count} unfiled task${count === 1 ? "" : "s"} tagged #${tagName}`;
  const who = seenBy
    ? `, where ${seenBy} will see ${count === 1 ? "it" : "them"}`
    : "";
  return `${what} will move into ${title}${who}.`;
}

/**
 * The tags that file things into this project.
 *
 * The flagship is starred and can't be removed (a project always keeps one),
 * but it can be renamed, which is the whole point of a tag you'll be typing
 * for the rest of the project's life.
 */
export function ProjectTagsField({
  project,
  tags,
}: {
  project: Project;
  tags: Tag[];
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [pending, startTransition] = useTransition();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);

  const mine = tagsForProject(tags, project.id);
  // Only unclaimed, non-life tags can join: a tag files into one project.
  const available = tags.filter((t) => !t.projectId && !isLifeTag(t.name));

  const attach = (tagId: string) =>
    startTransition(async () => {
      const save = (confirmShare?: boolean) =>
        trySave(() =>
          attachTagToProjectAction({
            projectId: project.id,
            tagId,
            confirmShare,
          }),
        );
      let res = await save();
      // The tag brings tasks nobody else could see until now, so that is asked first.
      if (res?.ok && res.data?.status === "needs-confirm") {
        const { tagName, filed, seenBy } = res.data;
        const ok = await confirm({
          title: `Add #${tagName} to ${project.title}?`,
          description: movesIn(filed, tagName, project.title, seenBy),
          confirmLabel: "Add and move",
        });
        if (!ok) return;
        res = await save(true);
      }
      if (!res?.ok) return;
      const filed = res.data?.status === "attached" ? res.data.filed : 0;
      if (filed) {
        toast.success(
          `${filed} unfiled task${filed === 1 ? "" : "s"} moved into ${project.title}`,
        );
      }
      router.refresh();
    });

  const box = useTagSearch({
    open: adding,
    tags,
    candidates: available,
    onPick: (tag) => attach(tag.id),
    onCreated: (tag) => attach(tag.id),
    onClose: () => setAdding(false),
    explainTaken: (tag) =>
      tag.projectId === project.id
        ? `#${tag.name} is already here`
        : tag.projectId
          ? `#${tag.name} files into another project`
          : `#${tag.name} is a life tag`,
  });

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    startTransition(async () => {
      const res = await trySave(fn);
      if (res) router.refresh();
    });

  const commitRename = (tag: Tag) => {
    const next = draft.trim().toLowerCase();
    setRenaming(null);
    if (!next || next === tag.name) return;

    startTransition(async () => {
      const res = await trySave(() =>
        renameProjectTagAction({ id: tag.id, name: next }),
      );
      if (!res?.ok || !res.data) return;
      if (res.data.status === "renamed") {
        router.refresh();
        return;
      }

      // The name is taken by an ordinary tag, so this rename absorbs it and
      // moves work around. Say exactly how much before doing it.
      const { tagName, willFile, willUnlabel, willShow, seenBy } = res.data;
      const parts = [
        willFile
          ? movesIn(willFile, tagName, project.title, seenBy)
          : `Nothing is unfiled under #${tagName}, so no task moves.`,
      ];
      if (willShow) {
        parts.push(
          `${seenBy} will also be able to read ${willShow} note${willShow === 1 ? "" : "s"} tagged #${tagName}.`,
        );
      }
      if (willUnlabel) {
        parts.push(
          `${willUnlabel} task${willUnlabel === 1 ? "" : "s"} already in other projects will stay put and lose the #${tagName} label.`,
        );
      }

      const ok = await confirm({
        title: `Rename to #${tagName}?`,
        description: parts.join(" "),
        confirmLabel: "Rename and merge",
      });
      if (!ok) return;

      const merged = await trySave(() =>
        renameProjectTagAction({
          id: tag.id,
          name: next,
          confirmMerge: true,
        }),
      );
      if (!merged?.ok) return;
      if (merged.data?.status === "renamed" && merged.data.filed) {
        toast.success(
          `#${next} files here now, ${merged.data.filed} task${merged.data.filed === 1 ? "" : "s"} moved in`,
        );
      }
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {mine.map((tag) =>
          renaming === tag.id ? (
            <input
              key={tag.id}
              autoFocus
              value={draft}
              disabled={pending}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => commitRename(tag)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") setRenaming(null);
              }}
              className="w-[140px] rounded-lg border border-border bg-surface px-2 py-1 font-mono text-[11px] text-ink outline-none focus:border-faint"
            />
          ) : (
            <span
              key={tag.id}
              className="group flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[11px]"
              style={{
                borderColor: paint(tag.color),
                background: paint(tag.color, 0.10),
                color: paint(tag.color),
              }}
            >
              {tag.isProjectPrimary && (
                <Star className="h-2.5 w-2.5 shrink-0 fill-current" />
              )}
              <button
                type="button"
                disabled={pending}
                title="Rename"
                onClick={() => {
                  setRenaming(tag.id);
                  setDraft(tag.name);
                }}
                className="truncate disabled:opacity-50"
              >
                {tag.name}
              </button>
              {!tag.isProjectPrimary && (
                <button
                  type="button"
                  disabled={pending}
                  title="Release this tag, so it stops filing into this project"
                  aria-label={`Remove ${tag.name} from project`}
                  onClick={() => run(() => detachTagFromProjectAction(tag.id))}
                  className="opacity-60 transition-opacity hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          ),
        )}

        {adding ? (
          box.input
        ) : (
          <AddTagButton
            disabled={pending}
            onClick={() => setAdding(true)}
            title="Add a tag to this project, or type a new one"
          />
        )}
      </div>
      {adding && box.list}
      <p className="m-0 text-[11px] leading-relaxed text-faint">
        Tagging a task with one of these files it here. Click a tag to rename
        it; the starred one is the project&apos;s own and stays.
      </p>
    </div>
  );
}
