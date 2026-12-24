"use client";

import { useId, useMemo, useState, useTransition, type ReactNode } from "react";
import { X } from "@/components/icons";
import { useShellLists } from "@/components/find/QuickFind";
import { AddTagButton, useTagSearch } from "@/components/tags/TagSearchBox";
import { DialogTitle } from "@/components/ui/dialog";
import { writes } from "@/lib/daily-review/answer";
import { knownFiling } from "@/lib/daily-review/filing";
import { alsoKnow, shortDay, willDo } from "@/lib/daily-review/said";
import { likelyTasks } from "@/lib/daily-review/screen";
import type { ViewRow } from "@/lib/daily-review/view";
import { isLifeTag } from "@/lib/life-area-sync";
import { tagBg } from "@/lib/parse";
import { isViewOnly } from "@/lib/sharing/rules";
import { paint } from "@/lib/themes";
import { addDaysToIsoDate } from "@/lib/timezone";
import { cn } from "@/lib/utils";

const label = "mb-1.5 block text-[13px] font-semibold text-ink";
const field =
  "w-full rounded-lg border border-border bg-surface px-3 py-2 text-[14px] text-ink outline-none placeholder:text-faint2 focus:border-faint disabled:opacity-60";

function Head({ title, note }: { title: string; note?: ReactNode }) {
  return (
    <div className="px-5 pb-1 pt-5">
      <DialogTitle className="paper-dialog-title">{title}</DialogTitle>
      {note && <p className="m-0 mt-1.5 text-[13px] text-muted">{note}</p>}
    </div>
  );
}

function Foot({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border bg-[var(--floating)] px-5 py-3.5">
      {children}
    </div>
  );
}

export function PickDate({
  today,
  value,
  onPick,
  onClose,
}: {
  today: string;
  value: string | null;
  onPick: (date: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [date, set] = useState(value ?? addDaysToIsoDate(today, 1, "UTC"));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!date) return;
        onPick(date);
        onClose();
      }}
    >
      <Head title="Reschedule" />
      <div className="px-5 pt-3">
        <label htmlFor={id} className={label}>
          New due date
        </label>
        <input
          id={id}
          type="date"
          required
          autoFocus
          min={today}
          value={date}
          onChange={(e) => set(e.target.value)}
          className={field}
        />
      </div>
      <Foot>
        <button type="button" className="paper-choice" onClick={onClose}>
          Cancel
        </button>
        <button className="paper-go">Choose date</button>
      </Foot>
    </form>
  );
}

export type Work = {
  title: string;
  projectId: string | null;
  tagIds: string[];
};

/** Names a piece of work, its project and its tags. Only tags that exist: a new one would be saved before anybody said yes. */
export function NameWork({
  title: heading,
  start,
  place = false,
  home,
  onSave,
  onClose,
}: {
  title: string;
  start: Work;
  /** Opened to pick its project, so that is where it starts. */
  place?: boolean;
  /** Its project as the row shows it, when that one is not in the list the page has. */
  home: ViewRow["project"];
  onSave: (work: Work) => Promise<boolean>;
  onClose: () => void;
}) {
  const id = useId();
  const { projects, tags } = useShellLists();
  const [saving, save] = useTransition();
  const [title, setTitle] = useState(start.title);
  const [projectId, setProject] = useState(start.projectId);
  const [tagIds, setTags] = useState(start.tagIds);
  const [adding, setAdding] = useState(false);

  const plain = tags.filter((t) => !isLifeTag(t.name) && !t.isProjectPrimary);
  const on = plain.filter((t) => tagIds.includes(t.id));
  const known = projects.filter((p) => !isViewOnly(p) || p.id === projectId);
  const away = projectId !== null && !known.some((p) => p.id === projectId);

  const file = (next: { projectId: string | null; tagIds: string[] }) => {
    const filed = knownFiling(next, { projects, tags });
    // A project on the other side of life is not in the list, and stays.
    setProject(next.projectId === projectId ? projectId : filed.projectId);
    setTags(filed.tagIds);
  };
  const box = useTagSearch({
    open: adding,
    tags,
    candidates: plain.filter((t) => !tagIds.includes(t.id)),
    projectId,
    projects,
    onPick: (tag) =>
      file({
        // A project's tag files the work there.
        projectId: tag.projectId ?? projectId,
        tagIds: [...tagIds, tag.id],
      }),
    onClose: () => setAdding(false),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const words = title.trim();
        if (!words || saving) return;
        save(async () => {
          if (await onSave({ title: words, projectId, tagIds })) onClose();
        });
      }}
    >
      <Head title={heading} />
      <div className="flex flex-col gap-3.5 px-5 pt-3">
        <div>
          <label htmlFor={`${id}-title`} className={label}>
            Task
          </label>
          <input
            id={`${id}-title`}
            autoFocus={!place}
            required
            maxLength={200}
            value={title}
            disabled={saving}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="A verb and what it was about"
            className={field}
          />
        </div>
        <div>
          <label htmlFor={`${id}-project`} className={label}>
            Project
          </label>
          <select
            id={`${id}-project`}
            autoFocus={place}
            value={projectId ?? ""}
            disabled={saving}
            onChange={(e) =>
              file({
                projectId: e.target.value || null,
                // The tags of the project it leaves stay behind.
                tagIds: tagIds.filter(
                  (t) => !tags.find((tag) => tag.id === t)?.projectId,
                ),
              })
            }
            className={cn(field, "truncate")}
          >
            <option value="">No project</option>
            {away && (
              <option value={projectId}>
                {home?.title ?? "A project that is gone"}
              </option>
            )}
            {known.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className={label}>Tags</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {on.map((tag) => (
              <button
                key={tag.id}
                type="button"
                disabled={saving}
                title={`Take ${tag.name} off`}
                onClick={() => setTags(tagIds.filter((t) => t !== tag.id))}
                className="flex max-w-full items-center gap-1.5 rounded-lg px-2 py-1 font-mono text-[11px] font-bold disabled:opacity-60"
                style={{
                  color: paint(tag.color),
                  background: tagBg(tag.color),
                }}
              >
                <span className="truncate">{tag.name}</span>
                <X className="size-2.5 shrink-0 opacity-60" />
              </button>
            ))}
            {adding ? (
              box.input
            ) : (
              <AddTagButton disabled={saving} onClick={() => setAdding(true)} />
            )}
          </div>
          {adding && box.list}
        </div>
      </div>
      <Foot>
        <button type="button" className="paper-choice" onClick={onClose}>
          Cancel
        </button>
        <button className="paper-go" disabled={saving || !title.trim()}>
          {saving ? "Saving…" : "Save draft"}
        </button>
      </Foot>
    </form>
  );
}

/** Finds the task some work belongs to, its project's tasks first. */
export function FindTask({
  row,
  onLink,
  onNew,
  onNone,
  onClose,
}: {
  row: ViewRow;
  onLink: (taskId: string) => Promise<boolean>;
  /** The work has no task yet. */
  onNew?: () => void;
  /** It belongs to none of them, and nothing is made of it. */
  onNone?: () => void;
  onClose: () => void;
}) {
  const id = useId();
  const { tasks, projects, tags } = useShellLists();
  const [saving, save] = useTransition();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const names = useMemo(
    () => ({
      tagNames: new Map(tags.map((t) => [t.id, t.name])),
      projectTitles: new Map(projects.map((p) => [p.id, p.title])),
    }),
    [tags, projects],
  );
  const found = useMemo(
    () =>
      likelyTasks(
        tasks,
        { title: row.work, projectId: row.projectId, not: row.taskId },
        query,
        names,
      ),
    [tasks, row.work, row.projectId, row.taskId, query, names],
  );
  const at = Math.min(active, found.length - 1);
  const link = (taskId: string) => {
    if (saving) return;
    save(async () => {
      if (await onLink(taskId)) onClose();
    });
  };

  return (
    <div>
      <Head
        title={row.kind === "match" ? "Which task was it?" : "Link to a task"}
        note={row.work}
      />
      <div className="px-5 pt-3">
        <input
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : -1;
              setActive(Math.max(0, Math.min(at + step, found.length - 1)));
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (found[at]) link(found[at].id);
            }
          }}
          placeholder="Search your tasks"
          aria-label="Search your tasks"
          role="combobox"
          aria-expanded={found.length > 0}
          aria-controls={id}
          aria-activedescendant={found.length ? `${id}-${at}` : undefined}
          className={field}
        />
        <div
          id={id}
          role="listbox"
          aria-label="Tasks"
          aria-busy={saving}
          className="mt-2 max-h-[min(42dvh,340px)] overflow-y-auto overscroll-contain"
        >
          {found.map((t, i) => (
            <div
              key={t.id}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === at}
              // Not on enter: the list can open under a mouse that rests there.
              onMouseMove={() => setActive(i)}
              onClick={() => link(t.id)}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5",
                i === at && "bg-hover",
                saving && "opacity-60",
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium leading-snug text-ink">
                  {t.title}
                </span>
                <span className="block text-[12px] text-muted">
                  {(t.projectId && names.projectTitles.get(t.projectId)) ||
                    "No project"}
                </span>
              </span>
              <span className="shrink-0 text-[12px] text-muted">
                {t.status === "done"
                  ? "Done"
                  : t.due
                    ? `Due ${shortDay(t.due)}`
                    : "Open"}
              </span>
            </div>
          ))}
        </div>
        {!found.length && (
          <p className="m-0 py-3 text-[13px] text-muted">
            {query.trim()
              ? "No task by that name."
              : "Nothing close to it. Type part of the task’s name."}
          </p>
        )}
      </div>
      <Foot>
        {onNone ? (
          <button
            type="button"
            className="paper-choice"
            onClick={() => {
              onNone();
              onClose();
            }}
          >
            None of these
          </button>
        ) : (
          <button type="button" className="paper-choice" onClick={onClose}>
            Cancel
          </button>
        )}
        {onNew && (
          <button type="button" className="paper-choice" onClick={onNew}>
            It’s a new task
          </button>
        )}
      </Foot>
    </div>
  );
}

function Change({
  row,
  date,
  today,
}: {
  row: ViewRow;
  date: string;
  today: string;
}) {
  return (
    <div className="paper-ask-row">
      <div className="paper-ask-what">
        <b>{row.title}</b>
        {row.kind === "new" && writes(row) && row.said && (
          <p className="text-[13px]">{row.said}</p>
        )}
        <Where row={row} />
        {alsoKnow(row).map((line) => (
          <p key={line} className="text-[13px] text-muted">
            {line}
          </p>
        ))}
      </div>
      <span
        className={cn(
          "max-w-full text-[13px] font-semibold sm:max-w-[48%] sm:text-right",
          writes(row) ? "text-primary" : "text-muted",
        )}
      >
        {willDo(row, date, today)}
      </span>
    </div>
  );
}

/** The project and tags of a row, in the paper's small print. */
export function Where({
  row,
  under,
  onPlace,
  children,
}: {
  row: ViewRow;
  /** Its project is the heading above, so it is not named again. */
  under?: boolean;
  /** Asks for the project instead of saying it has none. */
  onPlace?: () => void;
  children?: ReactNode;
}) {
  const named = [
    ...row.tags.map((t) => (
      <span key={t.id} className="text-[var(--project-ink)]">
        #{t.name}
      </span>
    )),
    ...(row.ticket ? [<span key="ticket">{row.ticket}</span>] : []),
  ];
  const project = onPlace ? (
    <button
      key="project"
      type="button"
      className="paper-link"
      onClick={onPlace}
    >
      Which project?
    </button>
  ) : under ? null : (
    <span key="project">{row.project?.title ?? "No project"}</span>
  );
  const parts = project ? [project, ...named] : named;
  return (
    <div className="paper-where">
      {parts.length > 0 && (
        <span>
          {parts.map((part, i) => (
            <span key={part.key}>
              {i > 0 && " · "}
              {part}
            </span>
          ))}
        </span>
      )}
      {children}
    </div>
  );
}

/** Every change before it is made. What is listed here is what is sent. */
export function Preview({
  rows,
  date,
  today,
  onApply,
  onClose,
}: {
  rows: ViewRow[];
  date: string;
  today: string;
  onApply: (rows: ViewRow[]) => Promise<boolean>;
  onClose: () => void;
}) {
  const [saving, save] = useTransition();
  // Kept as sent: the rows leave the review while this closes.
  const [sent, setSent] = useState<ViewRow[] | null>(null);
  const list = sent ?? rows;
  const change = list.filter(writes);
  const rest = list.filter((r) => !writes(r));
  return (
    <div>
      <Head
        title="Review changes"
        note={
          change.length
            ? "Nothing is changed until you apply."
            : "None of these change a task. They leave the review."
        }
      />
      <div className="px-5 pt-2">
        {change.map((r) => (
          <Change key={r.id} row={r} date={date} today={today} />
        ))}
        {rest.length > 0 && (
          <>
            {change.length > 0 && (
              <h3 className="mb-1 mt-4 text-[14px] font-semibold text-ink">
                No change
              </h3>
            )}
            {rest.map((r) => (
              <Change key={r.id} row={r} date={date} today={today} />
            ))}
          </>
        )}
      </div>
      <Foot>
        <button
          type="button"
          className="paper-choice"
          disabled={saving}
          onClick={onClose}
        >
          Back
        </button>
        <button
          type="button"
          className="paper-go"
          disabled={saving || !list.length}
          onClick={() => {
            setSent(rows);
            save(async () => {
              if (await onApply(rows)) onClose();
              else setSent(null);
            });
          }}
        >
          {saving ? "Applying…" : "Apply"}
        </button>
      </Foot>
    </div>
  );
}
