"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { EnterKey } from "@/components/icons";
import { likelyProjects, matchingProjects } from "@/lib/project-guess";
import { needsProject, takingTasks } from "@/lib/project-needed";
import type { Project, ShellTask, Tag } from "@/lib/schemas";
import { paint } from "@/lib/themes";
import { cn } from "@/lib/utils";

const OFFERED = 5;

/**
 * The question both captures ask when every task needs a project and this one names none.
 * `ask` opens it and says so; a line that names a project by now closes it.
 */
export function useWhichProject({
  isOn,
  isLoose,
  text,
  tasks,
  projects,
  tags,
}: {
  isOn: boolean;
  /** A task is being written and nothing in it names a project. */
  isLoose: boolean;
  text: string;
  tasks: ShellTask[];
  projects: Project[];
  tags: Tag[];
}) {
  const [asked, setAsked] = useState(false);
  const [query, setQuery] = useState("");
  const [lit, setLit] = useState(0);
  const asking = asked && isLoose;
  // Left open under a line that has its project, it would come back with the next line.
  useEffect(() => {
    if (!isLoose) setAsked(false);
  }, [isLoose]);
  const likely = useMemo(
    () =>
      asking ? likelyProjects(text, tasks, takingTasks(projects), tags) : [],
    [asking, text, tasks, projects, tags],
  );
  const shown = matchingProjects(likely, query).slice(0, OFFERED);
  return {
    asking,
    shown,
    /** The lit one: what Enter and the Create button take. */
    answer: shown[lit]?.id,
    lit,
    light: setLit,
    query,
    find: (words: string) => {
      setQuery(words);
      setLit(0);
    },
    /** True when the save has to wait for an answer. */
    ask: () => {
      if (!isLoose || !needsProject(isOn, projects)) return false;
      setAsked(true);
      setQuery("");
      setLit(0);
      return true;
    },
    leave: () => setAsked(false),
  };
}

function ProjectChip({
  project,
  lit,
  big,
  ...rest
}: {
  project: Project;
  lit: boolean;
  big?: boolean;
} & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      // A press here would take focus from the field, and the keyboard with it.
      onMouseDown={(e) => e.preventDefault()}
      className={cn(
        "flex min-w-0 max-w-[240px] shrink-0 items-center gap-1.5 border text-ink",
        big ? "rounded-xl px-3.5 py-2.5 text-[14px]" : "rounded-lg px-2.5 py-1 text-[12.5px]",
        lit ? "font-bold" : "border-border bg-surface font-medium",
      )}
      style={
        lit
          ? {
              borderColor: paint(project.color),
              background: paint(project.color, 0.2),
              boxShadow: `inset 0 0 0 1px ${paint(project.color)}, 2px 2px 0 ${paint(project.color, 0.35)}`,
            }
          : undefined
      }
      {...rest}
    >
      <span
        aria-hidden
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ background: paint(project.color) }}
      />
      <span className="truncate">{project.title}</span>
      {lit && <EnterKey className="h-3 w-3 shrink-0" />}
    </button>
  );
}

/** In the bar: the likeliest first, Enter takes the lit one, and any other is found by typing its name. */
export function WhichProject({
  which,
  onPick,
  onLeave,
  onBack,
  className,
}: {
  which: ReturnType<typeof useWhichProject>;
  onPick: (id: string) => void;
  /** Somewhere else was clicked: the question goes, the line stays. */
  onLeave: () => void;
  /** Escape: back to the line, to write on. */
  onBack: () => void;
  className?: string;
}) {
  const id = useId();
  const { shown, lit, light, query, find } = which;
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);

  return (
    <div className={cn(className, "min-w-0 flex-wrap items-center")}>
      <span id={`${id}-ask`} className="shrink-0 text-[13px] font-bold text-ink">
        Which project?
      </span>
      <input
        ref={field}
        role="combobox"
        aria-labelledby={`${id}-ask`}
        aria-expanded
        aria-controls={`${id}-list`}
        aria-activedescendant={shown[lit] ? `${id}-${shown[lit].id}` : undefined}
        value={query}
        onChange={(e) => find(e.target.value)}
        onBlur={onLeave}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          const step =
            e.key === "ArrowRight" || (e.key === "Tab" && !e.shiftKey)
              ? 1
              : e.key === "ArrowLeft" || e.key === "Tab"
                ? -1
                : 0;
          if (e.key === "Enter") {
            e.preventDefault();
            if (shown[lit]) onPick(shown[lit].id);
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onBack();
          } else if (step && shown.length) {
            e.preventDefault();
            e.stopPropagation();
            light((lit + step + shown.length) % shown.length);
          }
        }}
        placeholder="Enter takes the first, or type another one's name"
        className="order-3 h-7 min-w-[120px] flex-1 border-none bg-transparent text-[13px] text-ink outline-none placeholder:text-faint @max-[1180px]/omni:order-2"
      />
      <div
        id={`${id}-list`}
        role="listbox"
        aria-labelledby={`${id}-ask`}
        className="order-2 flex min-w-0 items-center gap-1.5 overflow-hidden p-0.5 @max-[1180px]/omni:order-3 @max-[1180px]/omni:basis-full"
      >
        {shown.map((p, at) => (
          <ProjectChip
            key={p.id}
            id={`${id}-${p.id}`}
            role="option"
            aria-selected={at === lit}
            tabIndex={-1}
            project={p}
            lit={at === lit}
            onClick={() => onPick(p.id)}
          />
        ))}
        {!shown.length && (
          <span className="text-[12.5px] text-muted">
            No project with that name.
          </span>
        )}
      </div>
    </div>
  );
}

/** On the phone: under the line being written, which keeps the keyboard. Its Enter takes the first, and a # finds any other. */
export function WhichProjectRow({
  projects,
  onPick,
}: {
  projects: Project[];
  onPick: (id: string) => void;
}) {
  return (
    <div role="group" aria-label="Which project?" className="mt-3">
      <p className="m-0 mb-2 text-[14px] font-bold text-ink">Which project?</p>
      <div className="flex flex-wrap gap-2">
        {projects.map((p, at) => (
          <ProjectChip
            key={p.id}
            project={p}
            lit={at === 0}
            big
            onClick={() => onPick(p.id)}
          />
        ))}
      </div>
      <p className="m-0 mt-2 text-[12px] text-faint">
        Another one: type # and its name.
      </p>
    </div>
  );
}
