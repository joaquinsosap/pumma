"use client";

import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { ProjectDates } from "@/components/projects/ProjectDates";
import {
  PersonRow,
  sectionHeading,
  ShareNotes,
} from "@/components/projects/ProjectPeople";
import { removalKey, useRemoval } from "@/components/shell/RemovalProvider";
import { ChoiceRow } from "@/components/ui/choice-row";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ScrollHint } from "@/components/ui/scroll-hint";
import {
  leaveProjectAction,
  setJoinedSideAction,
} from "@/lib/actions/sharing";
import { renameProjectTagAction } from "@/lib/actions/tags";
import { projectProgress } from "@/lib/metrics";
import type { Project, ProjectSharing, Tag, Task } from "@/lib/schemas";
import { paint } from "@/lib/themes";
import { trySave } from "@/lib/try-save";
import type { EntityLifeArea } from "@/lib/types";
import { useSyncedDraft } from "@/lib/use-synced-draft";

const SIDES = [
  ["personal", "Personal"],
  ["work", "Work"],
  ["both", "Both"],
] as const;

const CAN: Record<ProjectSharing["role"], string> = {
  owner: "owner",
  editor: "can edit",
  viewer: "can view",
};

/**
 * Somebody else's project, for a person who joined it. Its title, words and
 * color are the owner's, so they are read here; what can be changed is what is
 * the reader's own: their tag, the side it sits on, their notes, and leaving.
 */
export function JoinedProjectPanel({
  project,
  sharing,
  tasks,
  tags,
  noteCount,
  onLeft,
}: {
  project: Project;
  sharing: ProjectSharing;
  tasks: Task[];
  tags: Tag[];
  /** Your notes under your tag for it. */
  noteCount: number;
  onLeft?: () => void;
}) {
  const { remove } = useRemoval();
  const confirm = useConfirm();
  const bodyRef = useRef<HTMLDivElement>(null);
  const [side, setSide] = useSyncedDraft<EntityLifeArea>(
    project.lifeArea,
    project.id,
  );
  const [pending, startTransition] = useTransition();

  const prog = projectProgress(project.id, tasks);
  const openTasks = tasks.filter(
    (t) => t.projectId === project.id && t.status !== "done",
  ).length;
  const link = tags.find((t) => t.joined && t.projectId === project.id);
  const owner = sharing.owner ?? "its owner";
  const viewer = sharing.role === "viewer";

  const leave = async () => {
    const ok = await confirm({
      title: `Leave ${project.title}?`,
      description: `It goes from your PUMMA, and so does your tag${link ? ` #${link.name}` : ""}. Tasks you added stay with ${owner}. To come back you need a new link.`,
      confirmLabel: "Leave",
      destructive: true,
    });
    if (!ok) return;
    onLeft?.();
    remove(
      removalKey.project(project.id),
      () => leaveProjectAction(project.id),
      () => toast.success(`You left ${project.title}`),
    );
  };

  return (
    <aside
      className="relative flex h-full min-h-0 flex-col overflow-hidden rounded-[13px] border border-border bg-surface max-lg:shrink-0"
      style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
    >
      <header className="border-b border-border2 bg-surface2/60 px-4 py-3">
        <h3 className="m-0 break-words text-lg font-bold text-ink">
          {project.title}
        </h3>
        <div className="mt-2 flex items-center gap-3 font-mono text-[10px] text-faint">
          <span>
            <span className="font-semibold text-ink">{prog.label}</span> tasks
            done
          </span>
          <span>{openTasks} open</span>
          <span className="font-semibold text-ink">{prog.progress}%</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border2">
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${prog.progress}%`,
              background: paint(project.color),
            }}
          />
        </div>
      </header>

      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {project.description && (
          <section className="mb-5">
            <h4 className={sectionHeading}>Description</h4>
            <p className="m-0 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-ink">
              {project.description}
            </p>
          </section>
        )}

        {(project.start || project.due) && (
          <section className="mb-5">
            <h4 className={sectionHeading}>Dates</h4>
            <ProjectDates project={project} tasks={tasks} />
          </section>
        )}

        <section className="mb-5">
          <h4 className={sectionHeading}>People</h4>
          <ul className="m-0 list-none p-0">
            {sharing.people.map((p) => (
              <PersonRow
                key={p.id}
                name={p.name}
                you={p.you}
                about={CAN[p.role]}
              />
            ))}
          </ul>
        </section>

        {link && (
          <section className="mb-5">
            <h4 className={sectionHeading}>Your #</h4>
            <LinkTag tag={link} />
            <p className="m-0 mt-1.5 text-[11.5px] leading-relaxed text-faint">
              {viewer
                ? "Your own notes for this project go under it."
                : "Tag a task with it and it goes in this project."}{" "}
              Click to rename it, only you see the name.
            </p>
            <ShareNotes
              projectId={project.id}
              on={sharing.notesShared}
              tagName={link.name}
              count={noteCount}
            />
          </section>
        )}

        <section className="mb-5">
          <h4 className={sectionHeading}>Shows up in</h4>
          <ChoiceRow
            label="Shows up in"
            value={side}
            options={SIDES}
            disabled={pending}
            onChange={(next) => {
              setSide(next);
              startTransition(async () => {
                await trySave(
                  () =>
                    setJoinedSideAction({
                      projectId: project.id,
                      lifeArea: next,
                    }),
                  () => setSide(project.lifeArea),
                );
              });
            }}
          />
        </section>

        <button
          type="button"
          onClick={() => void leave()}
          className="flex w-full items-center justify-center rounded-lg border border-tasks/30 bg-tasks/[0.06] px-3 py-2 text-[13px] font-semibold text-tasks transition-colors hover:border-tasks/50 hover:bg-tasks/10"
        >
          Leave project
        </button>
      </div>
      <ScrollHint targetRef={bodyRef} direction="down" />
    </aside>
  );
}

/** The reader's own name for the project's tag, renamed in place. */
function LinkTag({ tag }: { tag: Tag }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const commit = () => {
    const next = (draft ?? "").trim().toLowerCase();
    setDraft(null);
    if (!next || next === tag.name) return;
    startTransition(async () => {
      await trySave(() => renameProjectTagAction({ id: tag.id, name: next }));
    });
  };

  if (draft !== null) {
    return (
      <input
        autoFocus
        aria-label="Name of your tag"
        value={draft}
        maxLength={40}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setDraft(null);
        }}
        className="w-[180px] rounded-lg border border-border bg-surface px-2 py-1 font-mono text-[11px] text-ink outline-none focus:border-faint"
      />
    );
  }
  return (
    <button
      type="button"
      title="Rename"
      disabled={pending}
      onClick={() => setDraft(tag.name)}
      className="max-w-full truncate rounded-lg border px-2 py-1 font-mono text-[11px] disabled:opacity-50"
      style={{
        borderColor: paint(tag.color),
        background: paint(tag.color, 0.1),
        color: paint(tag.color),
      }}
    >
      #{tag.name}
    </button>
  );
}
