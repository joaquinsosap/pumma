"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Minus, Trash2, X } from "@/components/icons";
import type { Project, Tag, Task } from "@/lib/schemas";
import {
  bulkDeleteTasks,
  bulkUpdateTasks,
  undoDeleteTasks,
} from "@/lib/actions/tasks";
import { DateLine } from "@/components/ui/date-line";
import { formatDay } from "@/lib/date";
import { dayIn, planOf } from "@/lib/task-dates";
import { AddTagButton, useTagSearch } from "@/components/tags/TagSearchBox";
import { tagBg } from "@/lib/parse";
import { isLifeTag } from "@/lib/life-area-sync";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { trySave } from "@/lib/try-save";
import { removalKey, useRemoval } from "@/components/shell/RemovalProvider";
import { isViewOnly, taskRefusal, VIEW_ONLY } from "@/lib/sharing/rules";
import { paint } from "@/lib/themes";

const STATUS_OPTIONS = [
  ["todo", "To do"],
  ["doing", "Doing"],
  ["done", "Done"],
] as const;

// The shared tokens. Low was `var(--border)`, which is ALSO the inactive
// border and the inactive background, so a selected Low was pixel-identical
// to an unselected one and its dot was invisible against the chip. Every
// other surface gets Low's blue from --prio-low; so does this one.
const PRIORITY_OPTIONS = [
  ["low", "Low", "var(--prio-low)"],
  ["med", "Med", "var(--prio-med)"],
  ["high", "High", "var(--prio-high)"],
] as const;

/** The fields a batch can share. Mirrors bulkUpdateTasks minus the ids. */
type BulkPatch = {
  priority?: Task["priority"];
  status?: Task["status"];
  projectId?: string | null;
  due?: string | null;
  start?: string | null;
  end?: string | null;
  addTagIds?: string[];
  removeTagIds?: string[];
};

type Props = {
  tasks: Task[];
  tags: Tag[];
  projects: Project[];
  /** Called after a change lands, so the view can drop the selection. */
  onClear: () => void;
  /** Deleting takes the rows away; the selection must go with them. */
  onDeleted?: () => void;
};

/**
 * What the right pane becomes while several tasks are selected.
 *
 * Only shows what can honestly be applied to many rows at once: a title or a
 * description would have to overwrite every one of them with the same string,
 * which is never what anybody means. Everything here is a single value the
 * whole batch can share, plus tags, which merge instead of replacing.
 */
export function BulkEditPanel({
  tasks,
  tags,
  projects,
  onClear,
  onDeleted,
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { remove } = useRemoval();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [adding, setAdding] = useState(false);
  const ids = tasks.map((t) => t.id);
  // In somebody else's projects: what this person can't do is left out, and said.
  const viewOnly =
    tasks.length > 0 && tasks.every((t) => taskRefusal(t, "edit") !== null);
  const theirs = tasks.length > 0 && tasks.every((t) => t.shared?.owner);
  const deletable = tasks.filter((t) => taskRefusal(t, "remove") === null);
  const kept = tasks.find((t) => taskRefusal(t, "remove") !== null);

  /** A field's value when every selected task agrees, else null. */
  const shared = <K extends keyof Task>(key: K): Task[K] | null => {
    if (!tasks.length) return null;
    const first = tasks[0][key];
    return tasks.every((t) => t[key] === first) ? first : null;
  };

  const sharedStatus = shared("status");
  const sharedPriority = shared("priority");
  const sharedProject = shared("projectId");
  // The placeholder needs a value of its own: "" already means "No project",
  // and two options sharing a value means picking the real one fires no
  // change event at all.
  const MIXED = "__mixed__";
  const mixedProject = sharedProject === null && tasks.length > 1;

  // Tags are three-state across a selection: on all, on some, on none. The
  // middle case is the whole reason this isn't a plain checkbox list — a
  // half-tick has to mean "leave the ones that have it alone".
  const tagState = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tasks) {
      for (const id of t.tagIds) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return (tagId: string): "all" | "some" | "none" => {
      const n = counts.get(tagId) ?? 0;
      if (!n) return "none";
      return n === tasks.length ? "all" : "some";
    };
  }, [tasks]);

  const listedTags = useMemo(
    () => tags.filter((t) => !t.projectId && !isLifeTag(t.name)),
    [tags],
  );
  const lifeTags = useMemo(() => tags.filter((t) => isLifeTag(t.name)), [tags]);

  const apply = (patch: BulkPatch, describe: string) => {
    startTransition(async () => {
      const res = await trySave(() => bulkUpdateTasks({ ids, ...patch }));
      if (!res?.ok) return;
      const n = res.data?.updated ?? ids.length;
      const left = res.data?.leftToJira ?? 0;
      const refused = res.data?.refused ?? 0;
      if (n === 0 && !left && !refused) toast.info("Nothing to change");
      else if (n > 0) {
        toast.success(`${n} ${n === 1 ? "task" : "tasks"} ${describe}`, {
          description: res.data?.said,
        });
      }
      if (refused && res.data?.why) {
        toast.warning(
          `${refused} ${refused === 1 ? "task" : "tasks"} left as ${refused === 1 ? "it was" : "they were"}: ${res.data.why}`,
        );
      }
      if (left > 0) {
        toast(
          `${left} ${left === 1 ? "task keeps its" : "tasks keep their"} status: ${left === 1 ? "its ticket is" : "their tickets are"} not assigned to you in Jira.`,
        );
      }
      router.refresh();
    });
  };

  // Tags on any of them show as chips; the rest are typed into the box.
  const shownTags = listedTags.filter((t) => tagState(t.id) !== "none");
  const box = useTagSearch({
    open: adding,
    tags,
    candidates: listedTags.filter((t) => tagState(t.id) !== "all"),
    onPick: (tag) => apply({ addTagIds: [tag.id] }, `tagged ${tag.name}`),
    onCreated: (tag) => apply({ addTagIds: [tag.id] }, `tagged ${tag.name}`),
    onClose: () => setAdding(false),
    explainTaken: (tag) =>
      isLifeTag(tag.name)
        ? `#${tag.name} is set under Life area`
        : tag.projectId
          ? `#${tag.name} files into a project: use Project above`
          : `All of them have #${tag.name}`,
  });

  const toggleTag = (tag: Tag) => {
    const state = tagState(tag.id);
    // Partly-applied goes to fully-applied first: the useful move on a mixed
    // selection is almost always "give them all this tag".
    if (state === "all") {
      apply({ removeTagIds: [tag.id] }, `untagged ${tag.name}`);
    } else {
      apply({ addTagIds: [tag.id] }, `tagged ${tag.name}`);
    }
  };

  // The tasks leave their lists and the selection clears at once; the toast,
  // with UNDO, follows the server's yes, and a no brings the tasks back.
  const handleDelete = () => {
    const picked = deletable.map((t) => t.id);
    (onDeleted ?? onClear)();
    remove(
      picked.map((id) => removalKey.task(id)),
      () => bulkDeleteTasks({ ids: picked }),
      (res) => {
        const n = res.data?.deleted ?? picked.length;
        const snapshot = res.undo ? JSON.stringify(res.undo.snapshot) : null;
        toast.success(`${n} ${n === 1 ? "task" : "tasks"} deleted`, {
          description: res.data?.why ?? undefined,
          action: snapshot
            ? {
                label: "UNDO",
                onClick: async () => {
                  const undone = await trySave(() => undoDeleteTasks(snapshot));
                  if (undone) router.refresh();
                },
              }
            : undefined,
        });
      },
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="shrink-0 border-b border-border2 px-4 py-3.5">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <span className="text-lg font-bold leading-none text-ink">
                {tasks.length}
              </span>
              <span className="text-[13px] font-semibold text-ink">
                {tasks.length === 1 ? "task selected" : "tasks selected"}
              </span>
            </div>
            <p className="m-0 mt-1.5 font-mono text-[10px] leading-relaxed text-faint">
              ⌘/ctrl-click to add · shift-click for a range
            </p>
          </div>
          <button
            type="button"
            onClick={onClear}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border text-faint transition-colors hover:bg-hover hover:text-ink"
            aria-label="Clear selection"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {viewOnly ? (
        <p className="m-0 px-4 py-4 text-[12.5px] text-faint">{VIEW_ONLY}</p>
      ) : (
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <Section label="Status">
          <div className="flex flex-wrap gap-1.5">
            {STATUS_OPTIONS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                disabled={pending}
                onClick={() => apply({ status: value }, `moved to ${label}`)}
                className={cn(
                  "rounded-md border px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wide transition-colors disabled:opacity-50",
                  sharedStatus === value
                    ? "border-ink bg-ink text-background"
                    : "border-border bg-surface2 text-faint hover:border-faint hover:text-ink",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </Section>

        <Section label="Priority">
          <div className="flex gap-1.5">
            {PRIORITY_OPTIONS.map(([value, label, color]) => {
              const active = sharedPriority === value;
              return (
                <button
                  key={value}
                  type="button"
                  disabled={pending}
                  onClick={() => apply({ priority: value }, `set to ${label}`)}
                  className={cn(
                    // Same non-flicker recipe as the detail panel: constant
                    // 1px border, the second pixel painted inside as a
                    // shadow, and a transition that names its properties.
                    "flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wide transition-[color,background-color,border-color,box-shadow] duration-150 disabled:opacity-50",
                    active
                      ? "animate-chip-pick text-ink"
                      : "border-border bg-surface2 text-faint hover:border-faint",
                  )}
                  style={
                    active
                      ? {
                          borderColor: color,
                          // color-mix, not tagBg: that expects a literal
                          // colour and cannot see through a var().
                          background: `color-mix(in oklab, ${color} 14%, transparent)`,
                          boxShadow: `inset 0 0 0 1px ${color}, 1px 1px 0 var(--shadow)`,
                        }
                      : undefined
                  }
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: color }}
                  />
                  {label}
                </button>
              );
            })}
          </div>
        </Section>

        <Section label="Dates">
          {/* One day for the whole batch. Each task keeps the hour it has. */}
          <div className="flex flex-col gap-1.5">
            {(
              [
                ["start", "Start", "starting"],
                ["end", "End", "ending"],
                ["due", "Due date", "due"],
              ] as const
            ).map(([which, name, said]) => {
              const all = tasks.map((t) =>
                dayIn(which === "due" ? t.due : planOf(t)[which]),
              );
              const mixed = all.some((d) => d !== all[0]);
              return (
                <DateLine
                  key={which}
                  label={name}
                  value={mixed ? null : all[0]}
                  mixed={mixed}
                  onChange={(next) =>
                    apply(
                      { [which]: next },
                      next
                        ? `${said} ${formatDay(next)}`
                        : `with no ${name.toLowerCase()}`,
                    )
                  }
                />
              );
            })}
          </div>
        </Section>

        <Section label="Project">
          <select
            value={mixedProject ? MIXED : (sharedProject ?? "")}
            disabled={pending}
            onChange={(e) => {
              if (e.target.value === MIXED) return;
              const next = e.target.value || null;
              const title = next
                ? (projects.find((p) => p.id === next)?.title ?? "project")
                : "no project";
              apply({ projectId: next }, `moved to ${title}`);
            }}
            className="w-full truncate rounded-lg border border-border bg-surface px-2.5 py-2 text-[12.5px] text-ink outline-none focus:border-faint disabled:opacity-50"
            aria-label="Move selected tasks to a project"
          >
            {mixedProject && <option value={MIXED}>(mixed)</option>}
            <option value="">No project</option>
            {projects
              .filter((p) => !isViewOnly(p) || p.id === sharedProject)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
          </select>
        </Section>

        {lifeTags.length > 0 && !theirs && (
          <Section label="Life area">
            <div className="flex flex-wrap gap-1.5">
              {lifeTags.map((tag) => (
                <TagToggle
                  key={tag.id}
                  tag={tag}
                  state={tagState(tag.id)}
                  disabled={pending}
                  onClick={() => toggleTag(tag)}
                />
              ))}
            </div>
          </Section>
        )}

        {!theirs && (
        <Section label="Tags">
          <div className="flex flex-wrap items-center gap-1.5">
            {shownTags.map((tag) => (
              <TagToggle
                key={tag.id}
                tag={tag}
                state={tagState(tag.id)}
                disabled={pending}
                onClick={() => toggleTag(tag)}
              />
            ))}
            {adding ? (
              box.input
            ) : (
              <AddTagButton
                disabled={pending}
                onClick={() => setAdding(true)}
                title="Give all of them a tag, or type a new one"
              />
            )}
          </div>
          {adding && box.list}
          <p className="m-0 mt-2 font-mono text-[10px] leading-relaxed text-faint2">
            A half-filled tag is on some of them. Clicking gives it to all;
            clicking a full one takes it off all.
          </p>
        </Section>
        )}

        <div className="mt-5 border-t border-border2 pt-4">
          {kept && (
            <p className="m-0 mb-2 text-[11.5px] leading-relaxed text-faint">
              {deletable.length > 0 &&
                `${tasks.length - deletable.length} of them ${tasks.length - deletable.length === 1 ? "stays" : "stay"}. `}
              {taskRefusal(kept, "remove")}
            </p>
          )}
          {!deletable.length ? null : confirmDelete ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={handleDelete}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-tasks px-3 py-2 text-[12.5px] font-bold text-white transition-opacity disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete {deletable.length}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-lg border border-border px-3 py-2 text-[12.5px] text-muted hover:border-faint hover:text-ink"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={pending}
              onClick={() => setConfirmDelete(true)}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-tasks/40 px-3 py-2 text-[12.5px] font-semibold text-tasks transition-colors hover:bg-tasks/10 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete {deletable.length}{" "}
              {deletable.length === 1 ? "task" : "tasks"}
            </button>
          )}
        </div>
      </div>
      )}
    </div>
  );
}

function Section({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-4">
      <h4 className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2">
        {label}
      </h4>
      {children}
    </section>
  );
}

function TagToggle({
  tag,
  state,
  disabled,
  onClick,
}: {
  tag: Tag;
  state: "all" | "some" | "none";
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={state === "all"}
      className={cn(
        "flex items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-[11px] transition-all disabled:opacity-50",
        state === "none"
          ? "border-border bg-surface text-muted hover:border-faint2"
          : "border-2 font-semibold",
      )}
      style={
        state === "none"
          ? undefined
          : {
              borderColor: paint(tag.color),
              background: tagBg(tag.color),
              color: paint(tag.color),
            }
      }
    >
      <span
        className="flex h-3 w-3 shrink-0 items-center justify-center rounded-[3px] border"
        style={{
          borderColor: paint(tag.color),
          background: state === "all" ? paint(tag.color) : "transparent",
        }}
      >
        {state === "all" && (
          <Check className="h-2 w-2 text-white" strokeWidth={4} />
        )}
        {state === "some" && (
          <Minus
            className="h-2 w-2"
            strokeWidth={4}
            style={{ color: paint(tag.color) }}
          />
        )}
      </span>
      {tag.name}
    </button>
  );
}
