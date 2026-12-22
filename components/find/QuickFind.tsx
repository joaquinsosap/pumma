"use client";

import { usePresence } from "@/components/ui/use-presence";
import { useVisualViewport } from "@/lib/use-visual-viewport";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import type { Goal, Habit, ShellNote, Project, Tag, ShellTask } from "@/lib/schemas";
import {
  FIND_KINDS,
  findItemsFrom,
  quickFind,
  type FindKind,
  type Range,
} from "@/lib/quick-find";
import { entityHref } from "@/lib/entity-href";
import { hrefWithLife, type LifeView } from "@/lib/life-area";
import { openTaskHref } from "@/lib/task-links";
import { useLifeView } from "@/components/shell/LifeAreaToggle";
import { isTutorialActive } from "@/lib/tutorial-lock";
import { isLifeTag } from "@/lib/life-area-sync";
import { paint } from "@/lib/themes";
import { tagBg } from "@/lib/parse";
import { shortDate } from "@/lib/date";
import { cn } from "@/lib/utils";
import {
  GoalsTile,
  HabitsTile,
  NotesTile,
  ProjectsTile,
  Search,
  TasksTile,
} from "@/components/icons";

export type FindScope = "all" | FindKind;

const SCOPES: FindScope[] = ["all", ...FIND_KINDS];

const KIND_META: Record<
  FindKind,
  { plural: string; color: string; Icon: typeof TasksTile }
> = {
  task: { plural: "Tasks", color: "var(--tasks)", Icon: TasksTile },
  note: { plural: "Notes", color: "var(--notes)", Icon: NotesTile },
  project: { plural: "Projects", color: "var(--projects)", Icon: ProjectsTile },
  goal: { plural: "Goals", color: "var(--goals)", Icon: GoalsTile },
  habit: { plural: "Habits", color: "var(--habits)", Icon: HabitsTile },
};

/** What All shows of each kind; the chip says how many there are. */
const ALL_PER_KIND = 5;
const SCOPE_LIMIT = 30;

type Row = {
  kind: FindKind;
  id: string;
  title: string;
  titleRanges: Range[];
  snippet: { text: string; ranges: Range[] } | null;
  /** The "N more in X" line under a group in All: picking it switches to that kind. */
  more?: FindKind;
};

type Answer = { hits: Row[]; counts: Record<FindKind, number> };

type QuickFindApi = { open: (scope?: FindScope) => void };

const QuickFindContext = createContext<QuickFindApi>({ open: () => {} });

/** Opens quick find, on a kind or on whatever the page is about. */
export function useQuickFind(): QuickFindApi {
  return useContext(QuickFindContext);
}

type ShellLists = Pick<Data, "tasks" | "projects" | "tags">;
const ShellListsContext = createContext<ShellLists>({
  tasks: [],
  projects: [],
  tags: [],
});

/** The lists every page already has, on the side of life that is showing, for a dialog to pick from without asking for them again. */
export function useShellLists(): ShellLists {
  return useContext(ShellListsContext);
}

function macLike(): boolean {
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

/** "⌘F" on a Mac or an iPad, "Ctrl F" elsewhere. Null before the page is in the browser. */
export function useFindShortcut(): string | null {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => setLabel(macLike() ? "⌘F" : "Ctrl F"), []);
  return label;
}

/**
 * Where quick find opens without a keyboard. "row" is the sidebar's, "pill"
 * sits in a toolbar, "icon" is a bare magnifier whose box the caller draws.
 */
export function FindButton({
  variant,
  scope,
  className,
  iconClassName,
}: {
  variant: "row" | "pill" | "icon";
  scope?: FindScope;
  className?: string;
  /** The magnifier's colour, for a box the theme draws (it paints the button's own text in ink). */
  iconClassName?: string;
}) {
  const { open } = useQuickFind();
  const shortcut = useFindShortcut();
  const title = shortcut ? `Find (${shortcut})` : "Find";
  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={() => open(scope)}
        title={title}
        aria-label="Find"
        className={cn("flex shrink-0 cursor-pointer items-center justify-center", className)}
      >
        <Search className={cn("h-4 w-4", iconClassName)} strokeWidth={2.3} />
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => open(scope)}
      title={title}
      className={cn(
        "group flex shrink-0 cursor-pointer items-center gap-2 border border-border bg-surface",
        variant === "row"
          ? "w-full rounded-lg px-2.5 py-1.5 text-[13px]"
          : "rounded-lg px-2.5 py-1 text-[12px]",
        className,
      )}
    >
      {/* The theme paints this button's own text in ink, so the muted colour sits on what is inside. */}
      <Search
        className="h-3.5 w-3.5 shrink-0 text-muted transition-colors group-hover:text-ink"
        strokeWidth={2.3}
      />
      <span className="text-muted transition-colors group-hover:text-ink">Search</span>
      {shortcut && (
        <kbd
          className={cn(
            "rounded px-1 font-mono text-[10px] text-faint ring-1 ring-border max-lg:hidden",
            variant === "row" && "ml-auto",
          )}
        >
          {shortcut}
        </kbd>
      )}
    </button>
  );
}

function scopeForPath(pathname: string): FindScope {
  if (pathname.startsWith("/tasks")) return "task";
  if (pathname.startsWith("/notes")) return "note";
  if (pathname.startsWith("/projects")) return "project";
  if (pathname.startsWith("/goals")) return "goal";
  if (pathname.startsWith("/habits")) return "habit";
  return "all";
}

type Data = {
  tags: Tag[];
  tasks: ShellTask[];
  notes: ShellNote[];
  projects: Project[];
  goals: Goal[];
  habits: Habit[];
  /** The side of life the lists above were read for; the server pass asks for the same, so both passes agree. */
  lifeView: LifeView;
};

/**
 * Quick find: ⌘F (Ctrl+F off a Mac) or ⌘K over any page. A second ⌘F closes
 * it and lets the browser's own find open, so nothing the browser does is lost.
 *
 * Listens in the capture phase so it runs before anything else on the page;
 * the capture bar and the number keys already stand down for modified keys.
 */
export function QuickFindProvider({
  children,
  ...data
}: Data & { children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const showPanel = usePresence(open);
  const [scope, setScope] = useState<FindScope>("all");
  const [query, setQuery] = useState("");
  const openRef = useRef(false);
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const openFind = useCallback(
    (next?: FindScope) => {
      setScope(next ?? scopeForPath(pathname));
      setOpen(true);
    },
    [pathname],
  );

  useEffect(() => {
    const mac = macLike();
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTutorialActive() || e.isComposing) return;
      // On a Mac, Ctrl+F is a text field's "forward one letter" and ⌘Ctrl+F is full screen: only ⌘ alone counts there.
      const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (!mod || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key !== "f" && key !== "k") return;
      if (e.repeat) {
        // A held key neither closes the box nor hands over to the browser's find.
        e.preventDefault();
        return;
      }
      if (key === "f") {
        if (openRef.current) {
          // Not prevented: the browser's find opens as this closes.
          setOpen(false);
          return;
        }
        e.preventDefault();
        openFind();
      } else if (key === "k") {
        e.preventDefault();
        if (openRef.current) setOpen(false);
        else openFind();
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [openFind]);

  const api = useMemo(() => ({ open: openFind }), [openFind]);
  const { tasks, projects, tags } = data;
  const lists = useMemo(
    () => ({ tasks, projects, tags }),
    [tasks, projects, tags],
  );

  return (
    <QuickFindContext.Provider value={api}>
      <ShellListsContext.Provider value={lists}>
        {children}
      </ShellListsContext.Provider>
      <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
        {showPanel && (
          <QuickFindPanel
            data={data}
            scope={scope}
            onScope={setScope}
            query={query}
            onQuery={setQuery}
            onClose={() => setOpen(false)}
          />
        )}
      </DialogPrimitive.Root>
    </QuickFindContext.Provider>
  );
}

function Marked({ text, ranges }: { text: string; ranges: Range[] }) {
  if (!ranges.length) return <>{text}</>;
  const parts: ReactNode[] = [];
  let at = 0;
  ranges.forEach(([from, to], i) => {
    if (from > at) parts.push(text.slice(at, from));
    parts.push(
      <mark key={i} className="find-mark">
        {text.slice(from, to)}
      </mark>,
    );
    at = to;
  });
  if (at < text.length) parts.push(text.slice(at));
  return <>{parts}</>;
}

function QuickFindPanel({
  data,
  scope,
  onScope,
  query,
  onQuery,
  onClose,
}: {
  data: Data;
  scope: FindScope;
  onScope: (scope: FindScope) => void;
  query: string;
  onQuery: (query: string) => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [life] = useLifeView();
  const shortcut = useFindShortcut();
  const viewport = useVisualViewport();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());
  const [includeDone, setIncludeDone] = useState(false);
  const [active, setActive] = useState(0);

  const items = useMemo(
    () =>
      findItemsFrom({
        tasks: data.tasks,
        notes: data.notes,
        projects: data.projects,
        goals: data.goals,
        habits: data.habits,
      }),
    [data.tasks, data.notes, data.projects, data.goals, data.habits],
  );
  const ctx = useMemo(
    () => ({
      tagNames: new Map(data.tags.map((t) => [t.id, t.name])),
      projectTitles: new Map(data.projects.map((p) => [p.id, p.title])),
    }),
    [data.tags, data.projects],
  );
  const tagById = useMemo(
    () => new Map(data.tags.map((t) => [t.id, t])),
    [data.tags],
  );
  const taskById = useMemo(
    () => new Map(data.tasks.map((t) => [t.id, t])),
    [data.tasks],
  );
  const noteById = useMemo(
    () => new Map(data.notes.map((n) => [n.id, n])),
    [data.notes],
  );
  const goalById = useMemo(
    () => new Map(data.goals.map((g) => [g.id, g])),
    [data.goals],
  );

  const trimmed = query.trim();

  // First pass: titles, tags and projects, from what the page already holds.
  const instant = useMemo(
    () => (trimmed ? quickFind(items, trimmed, ctx, { includeDone }) : []),
    [items, trimmed, ctx, includeDone],
  );

  // Second pass: the server reads the text no page carries. Answers are kept
  // while the box is open, so deleting back to an earlier query is instant.
  const answers = useRef(new Map<string, Answer>());
  // Asked and not answered (no connection, signed out): said so instead of looking forever. Asked again when the query comes back.
  const failed = useRef(new Set<string>());
  const [, setAnswered] = useState(0);
  const lifeView = data.lifeView;
  const key = `${trimmed}|${lifeView}|${includeDone ? 1 : 0}`;
  const [asking, setAsking] = useState<string | null>(null);
  useEffect(() => {
    if (!trimmed || answers.current.has(key)) return;
    const stop = new AbortController();
    const timer = window.setTimeout(async () => {
      failed.current.delete(key);
      setAsking(key);
      try {
        const params = new URLSearchParams({
          q: trimmed,
          life: lifeView,
          done: includeDone ? "1" : "0",
        });
        const res = await fetch(`/api/search?${params}`, { signal: stop.signal });
        if (!res.ok) throw new Error(`search answered ${res.status}`);
        answers.current.set(key, (await res.json()) as Answer);
      } catch {
        // The next keystroke aborting this is no failure; anything else is.
        if (stop.signal.aborted) return;
        failed.current.add(key);
      } finally {
        setAnswered((n) => n + 1);
        setAsking((k) => (k === key ? null : k));
      }
    }, 120);
    return () => {
      window.clearTimeout(timer);
      stop.abort();
    };
  }, [key, trimmed, lifeView, includeDone]);
  const answer = trimmed ? answers.current.get(key) : undefined;
  const unanswered = Boolean(trimmed) && !answer && failed.current.has(key);
  const scanning = Boolean(trimmed) && !answer && !unanswered && asking !== null;

  // An empty box shows what was touched last.
  const recent = useMemo<Row[]>(
    () =>
      items
        .filter((i) => !i.done && i.updatedAt)
        .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))
        .slice(0, 40)
        .map((i) => ({
          kind: i.kind,
          id: i.id,
          title: i.title,
          titleRanges: [],
          snippet: null,
        })),
    [items],
  );

  const rows = useMemo<Row[]>(
    () =>
      !trimmed
        ? []
        : answer
          ? answer.hits
          : instant.map((h) => ({
              kind: h.item.kind,
              id: h.item.id,
              title: h.item.title,
              titleRanges: h.titleRanges,
              snippet: h.snippet,
            })),
    [trimmed, answer, instant],
  );
  const counts = useMemo<Record<FindKind, number>>(
    () =>
      answer
        ? answer.counts
        : (Object.fromEntries(
            FIND_KINDS.map((k) => [k, rows.filter((r) => r.kind === k).length]),
          ) as Record<FindKind, number>),
    [answer, rows],
  );
  const total = FIND_KINDS.reduce((n, k) => n + counts[k], 0);

  type Group = {
    key: string;
    label: string | null;
    kind: FindKind | null;
    rows: Row[];
  };
  const groups = useMemo<Group[]>(() => {
    if (!trimmed) {
      const list = (
        scope === "all" ? recent : recent.filter((r) => r.kind === scope)
      ).slice(0, 8);
      return list.length
        ? [{ key: "recent", label: "Recent", kind: null, rows: list }]
        : [];
    }
    if (scope !== "all") {
      return [
        {
          key: scope,
          label: null,
          kind: scope,
          rows: rows.filter((r) => r.kind === scope).slice(0, SCOPE_LIMIT),
        },
      ];
    }
    return FIND_KINDS.map((kind) => {
      const shown = rows.filter((r) => r.kind === kind).slice(0, ALL_PER_KIND);
      const rest = counts[kind] - shown.length;
      return {
        key: kind,
        label: KIND_META[kind].plural,
        kind,
        rows:
          shown.length && rest > 0
            ? [
                ...shown,
                {
                  kind,
                  id: "more",
                  title: `${rest} more in ${KIND_META[kind].plural}`,
                  titleRanges: [],
                  snippet: null,
                  more: kind,
                },
              ]
            : shown,
      };
    }).filter((g) => g.rows.length);
  }, [trimmed, scope, recent, rows, counts]);
  const flat = groups.flatMap((g) => g.rows);
  const selected = flat[Math.min(active, flat.length - 1)];
  const selectedKey = selected ? `${selected.kind}:${selected.id}` : null;

  useEffect(() => setActive(0), [trimmed, scope, includeDone]);

  // The highlight glides to the row under it rather than jumping.
  const [glide, setGlide] = useState<{ top: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const el = selectedKey ? rowRefs.current.get(selectedKey) : null;
    if (!el) {
      setGlide(null);
      return;
    }
    const top = el.offsetTop;
    const height = el.offsetHeight;
    setGlide((g) => (g && g.top === top && g.height === height ? g : { top, height }));
    el.scrollIntoView({ block: "nearest" });
  }, [selectedKey, groups]);

  const accent = scope === "all" ? "var(--primary)" : KIND_META[scope].color;

  const go = (row: Row) => {
    if (row.more) {
      onScope(row.more);
      inputRef.current?.focus();
      return;
    }
    onClose();
    const task = row.kind === "task" ? taskById.get(row.id) : undefined;
    const href = task ? openTaskHref(task) : entityHref(row.kind, row.id);
    router.push(hrefWithLife(href, life));
  };

  // On Tasks, the list itself can be narrowed to what was typed, as the old field did.
  const onTasks = pathname.startsWith("/tasks");
  const showInList = () => {
    if (!trimmed) return;
    const params = new URLSearchParams(window.location.search);
    params.set("q", trimmed);
    params.delete("task");
    onClose();
    router.replace(`/tasks?${params}`);
  };

  const cycle = (step: 1 | -1) => {
    const at = SCOPES.indexOf(scope);
    onScope(SCOPES[(at + step + SCOPES.length) % SCOPES.length]);
  };

  const doneShown = scope === "all" || scope === "task";
  const mac = Boolean(shortcut?.startsWith("⌘"));

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Enter that confirms a word in a Japanese or Chinese keyboard belongs to the keyboard.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.altKey && e.code === "KeyD" && doneShown) {
      e.preventDefault();
      setIncludeDone((v) => !v);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (flat.length) setActive((a) => (a + 1) % flat.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (flat.length) setActive((a) => (a - 1 + flat.length) % flat.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if ((e.metaKey || e.ctrlKey) && onTasks) showInList();
      else if (selected) go(selected);
    } else if (e.key === "Tab") {
      // Stopped here too: the dialog's focus trap would otherwise send Shift+Tab from the first field to the last.
      e.preventDefault();
      e.stopPropagation();
      cycle(e.shiftKey ? -1 : 1);
    }
  };

  const meta = (row: Row): ReactNode => {
    const ownTag = (ids: string[]) => {
      const tag = ids.map((id) => tagById.get(id)).find((t) => t && !isLifeTag(t.name));
      return tag ? (
        <span
          className="max-w-[110px] truncate rounded px-1.5 py-px font-mono text-[9.5px]"
          style={{ color: paint(tag.color), background: tagBg(tag.color) }}
        >
          {tag.name}
        </span>
      ) : null;
    };
    if (row.kind === "task") {
      const task = taskById.get(row.id);
      if (!task) return null;
      return (
        <>
          {ownTag(task.tagIds)}
          <span>
            {task.status === "done"
              ? "done"
              : task.status === "doing"
                ? "doing"
                : task.due
                  ? shortDate(task.due).replace(/ \d{4}$/, "")
                  : ""}
          </span>
        </>
      );
    }
    if (row.kind === "note") {
      const note = noteById.get(row.id);
      if (!note) return null;
      return (
        <>
          {ownTag(note.tagIds)}
          <span>{shortDate(note.updatedAt).replace(/ \d{4}$/, "")}</span>
        </>
      );
    }
    if (row.kind === "goal") {
      const goal = goalById.get(row.id);
      return goal ? <span>{Math.round(goal.progress)}%</span> : null;
    }
    return null;
  };

  let index = -1;

  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="animate-find-veil fixed inset-0 z-[90] bg-black/30 backdrop-blur-[3px]" />
      <DialogPrimitive.Content
        aria-describedby={undefined}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          inputRef.current?.focus();
          inputRef.current?.select();
        }}
        className="animate-find-drop fixed inset-x-0 top-[calc(env(safe-area-inset-top)+8px)] z-[91] mx-auto flex max-h-[calc(100dvh-16px)] w-[calc(100%-16px)] max-w-[640px] flex-col overflow-hidden rounded-2xl border outline-none sm:top-[11vh] sm:max-h-[74vh]"
        style={
          {
            "--find-accent": accent,
            ...(viewport?.keyboardOpen && {
              top: viewport.top + 8,
              maxHeight: viewport.height - 16,
            }),
            // The floating ground every look gives its menus: some looks make --surface see-through.
            background: "var(--floating)",
            borderColor: "var(--rim)",
            boxShadow: `0 0 0 4px color-mix(in oklch, ${accent} 16%, transparent), 0 24px 70px rgba(0, 0, 0, 0.28)`,
            transition: "box-shadow 0.25s ease",
          } as CSSProperties
        }
      >
        <DialogPrimitive.Title className="sr-only">Quick find</DialogPrimitive.Title>
        <div className="flex items-center gap-3 px-4 pb-2.5 pt-3.5 sm:px-[18px] sm:pt-4">
          <Search
            key={scope}
            className="find-glass h-5 w-5 shrink-0"
            style={{ color: accent }}
            strokeWidth={2.4}
          />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={
              scope === "all"
                ? "Find tasks, notes, projects…"
                : `Find ${KIND_META[scope].plural.toLowerCase()}…`
            }
            aria-label="Find"
            role="combobox"
            aria-expanded
            aria-controls="quick-find-results"
            aria-activedescendant={
              selected ? `find-${selected.kind}-${selected.id}` : undefined
            }
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            className="min-w-0 flex-1 bg-transparent text-[18px] font-medium text-ink outline-none placeholder:text-faint2 sm:text-[19px]"
          />
          {query && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onQuery("");
                inputRef.current?.focus();
              }}
              className="shrink-0 font-mono text-[10px] text-faint hover:text-ink"
            >
              clear
            </button>
          )}
          <DialogPrimitive.Close className="shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] text-faint ring-1 ring-border hover:text-ink max-sm:text-[12px] max-sm:ring-0">
            <span className="max-sm:hidden">esc</span>
            <span className="sm:hidden">Cancel</span>
          </DialogPrimitive.Close>
        </div>
        <div className="mx-4 h-[2px] overflow-hidden rounded sm:mx-[18px]">
          {scanning && <div className="find-scan h-full w-full" />}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-border2 px-4 pb-3 pt-2 [scrollbar-width:none] sm:px-[18px]">
          {SCOPES.map((s) => {
            const on = s === scope;
            const color = s === "all" ? "var(--primary)" : KIND_META[s].color;
            const count = s === "all" ? total : counts[s];
            return (
              <button
                key={s}
                type="button"
                onClick={() => {
                  onScope(s);
                  inputRef.current?.focus();
                }}
                onMouseDown={(e) => e.preventDefault()}
                aria-pressed={on}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] transition-colors",
                  on ? "find-chip-on font-semibold text-white" : "text-muted hover:text-ink",
                )}
                style={
                  on
                    ? { background: color }
                    : { boxShadow: "inset 0 0 0 1px var(--border)" }
                }
              >
                {s !== "all" && !on && (
                  <span
                    aria-hidden
                    className="h-[7px] w-[7px] rounded-[2px]"
                    style={{ background: color }}
                  />
                )}
                {s === "all" ? "All" : KIND_META[s].plural}
                {trimmed && (
                  <span
                    className={cn(
                      "font-mono text-[10px]",
                      on ? "text-white/80" : "text-faint",
                    )}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
          {doneShown && (
            <>
              <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />
              <button
                type="button"
                aria-pressed={includeDone}
                aria-keyshortcuts="Alt+D"
                title={mac ? "Done too (⌥D)" : "Done too (Alt D)"}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setIncludeDone((v) => !v);
                  inputRef.current?.focus();
                }}
                className="flex shrink-0 items-center gap-1.5 text-[12px] text-muted hover:text-ink"
              >
                <span
                  aria-hidden
                  className="relative h-[15px] w-[26px] rounded-full transition-colors"
                  style={{
                    background: includeDone ? accent : "var(--chip)",
                    boxShadow: "inset 0 0 0 1px var(--border)",
                  }}
                >
                  <span
                    className="absolute top-[2px] h-[11px] w-[11px] rounded-full bg-white shadow-sm transition-[left] duration-200"
                    style={{ left: includeDone ? 13 : 2 }}
                  />
                </span>
                Done too
              </button>
            </>
          )}
        </div>

        <div
          ref={listRef}
          id="quick-find-results"
          role="listbox"
          aria-label="Results"
          className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2 pt-1"
        >
          {glide && (
            <div
              aria-hidden
              className="find-glide pointer-events-none absolute left-2 right-2 rounded-[10px]"
              style={{
                transform: `translateY(${glide.top}px)`,
                height: glide.height,
                top: 0,
                background: `color-mix(in oklch, ${accent} 10%, transparent)`,
                boxShadow: `inset 3px 0 0 ${accent}`,
              }}
            />
          )}
          {groups.map((group) => (
            <div key={group.key} role="group" aria-label={group.label ?? undefined}>
              {group.label && (
                <p className="m-0 flex gap-1.5 px-2.5 pb-1 pt-2.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-faint2">
                  {group.label}
                  {group.kind && trimmed && (
                    <span className="text-faint">{counts[group.kind]}</span>
                  )}
                </p>
              )}
              {group.rows.map((row) => {
                index += 1;
                const i = index;
                const isActive = selected?.kind === row.kind && selected.id === row.id;
                if (row.more) {
                  return (
                    <div
                      key={`${row.kind}:more`}
                      id={`find-${row.kind}-more`}
                      ref={(el) => {
                        const k = `${row.kind}:more`;
                        if (el) rowRefs.current.set(k, el);
                        else rowRefs.current.delete(k);
                      }}
                      role="option"
                      aria-selected={isActive}
                      onMouseMove={() => {
                        if (active !== i) setActive(i);
                      }}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => go(row)}
                      className="find-row relative cursor-pointer rounded-[10px] py-1 pl-[52px] pr-2.5 font-mono text-[10px] text-faint hover:text-ink"
                      style={{ "--i": Math.min(i, 12) } as CSSProperties}
                    >
                      {row.title}
                    </div>
                  );
                }
                const { Icon, color } = KIND_META[row.kind];
                const done = row.kind === "task" && taskById.get(row.id)?.status === "done";
                return (
                  <div
                    key={`${row.kind}:${row.id}`}
                    id={`find-${row.kind}-${row.id}`}
                    ref={(el) => {
                      const k = `${row.kind}:${row.id}`;
                      if (el) rowRefs.current.set(k, el);
                      else rowRefs.current.delete(k);
                    }}
                    role="option"
                    aria-selected={isActive}
                    onMouseMove={() => {
                      if (active !== i) setActive(i);
                    }}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => go(row)}
                    className="find-row relative flex cursor-pointer items-center gap-3 rounded-[10px] px-2.5 py-2"
                    style={{ "--i": Math.min(i, 12) } as CSSProperties}
                  >
                    <span
                      aria-hidden
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px]"
                      style={{
                        color,
                        background: `color-mix(in oklch, ${color} 14%, transparent)`,
                      }}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "block truncate text-[13.5px] font-semibold text-ink",
                          done && "text-faint line-through",
                        )}
                      >
                        <Marked text={row.title} ranges={row.titleRanges} />
                      </span>
                      {row.snippet && (
                        <span className="mt-0.5 block truncate text-[11.5px] text-muted">
                          <Marked text={row.snippet.text} ranges={row.snippet.ranges} />
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-faint">
                      {meta(row)}
                    </span>
                    <span
                      aria-hidden
                      className={cn(
                        "w-3 shrink-0 font-mono text-[11px] font-bold transition-opacity max-sm:hidden",
                        isActive ? "opacity-100" : "opacity-0",
                      )}
                      style={{ color: accent }}
                    >
                      ↵
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
          {flat.length === 0 && (
            <p className="m-0 px-3 py-8 text-center text-[13px] leading-relaxed text-faint">
              {!trimmed
                ? "Type to find tasks, notes, projects, goals and habits."
                : unanswered
                  ? `No title has “${trimmed}”, and the text inside notes can't be searched right now.`
                  : !answer
                    ? "Looking inside notes and descriptions…"
                    : `Nothing has “${trimmed}”. Fewer words, or #tag to match tags only.`}
            </p>
          )}
        </div>

        <div className="flex items-center gap-3.5 border-t border-border2 bg-surface2 px-[18px] py-2 font-mono text-[10px] text-faint max-sm:hidden">
          <span>
            <b className="font-semibold text-muted">↑↓</b> move
          </span>
          <span>
            <b className="font-semibold text-muted">↵</b> open
          </span>
          <span>
            <b className="font-semibold text-muted">tab</b> kind
          </span>
          {doneShown && (
            <span>
              <b className="font-semibold text-muted">{mac ? "⌥D" : "Alt D"}</b> done too
            </span>
          )}
          {onTasks && trimmed && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={showInList}
              className="hover:text-ink"
            >
              <b className="font-semibold text-muted">{mac ? "⌘↵" : "Ctrl ↵"}</b>{" "}
              show in list
            </button>
          )}
          {shortcut && (
            <span className="ml-auto">
              <b className="font-semibold text-muted">{shortcut}</b> again: browser find
            </span>
          )}
        </div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
