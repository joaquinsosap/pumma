"use client";

import { usePresence } from "@/components/ui/use-presence";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { CloseButton } from "@/components/ui/close-button";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  CalendarDays,
  Pencil,
  Sparkles,
  X,
} from "@/components/icons";
import { toast } from "sonner";
import type { EntityLifeArea, OmniType } from "@/lib/types";
import type { Project, ShellTask, Tag } from "@/lib/schemas";
import { addDays, iso } from "@/lib/date";
import {
  defaultDue,
  parseOmni,
  tagBg,
  taskTitleEnd,
  tokenizeOmniInput,
  type OmniInputToken,
} from "@/lib/parse";
import { createLabel, getCaptureContext } from "@/lib/capture-context";
import { createProjectAction } from "@/lib/actions/projects";
import { PROJECT_TITLE_MAX, projectCreatedLine } from "@/lib/project-created";
import { capturableTags, isViewOnly } from "@/lib/sharing/rules";
import { projectNamed } from "@/lib/project-needed";
import { useWhichProject, WhichProjectRow } from "@/components/shell/WhichProject";
import { createFromOmni, undoCreate } from "@/lib/actions/tasks";
import { announceNewTask } from "@/lib/new-task-arrival";
import { announceNewNote } from "@/lib/new-note-arrival";
import { entityHref } from "@/lib/entity-href";
import { hrefWithLife, lifeAreaForCreate, viewShowing } from "@/lib/life-area";
import { useLifeView } from "@/components/shell/LifeAreaToggle";
import { useKeyboardInset } from "@/lib/use-keyboard-inset";
import { useTapKeepsFocus } from "@/lib/use-tap-keeps-focus";
import { CreateKey } from "@/components/shell/CreateKey";
import { OmniTokenSpans } from "@/components/shell/OmniHighlightInput";
import {
  activeToken,
  applyCompletion,
  bareHashTags,
  captureProjectId,
  rankTags,
  suggestCompletions,
  tagSuggestions,
  type OmniSuggestion,
  type TagUse,
} from "@/lib/omni-suggest";
import { deriveLifeAreaFromTags, withLifeTags } from "@/lib/life-area-sync";
import { useAssistant } from "@/components/assistant/AssistantProvider";
import { isTutorialActive } from "@/lib/tutorial-lock";
import { CAPTURE_SHEET_EVENT } from "@/lib/ask-capture";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { cn } from "@/lib/utils";
import { classifyDue } from "@/lib/nudge";
import { NudgeOffer, useNudgeOffer } from "@/components/shell/NudgeOffer";
import {
  PRIORITY_COLOR,
  PRIORITY_INK,
  PRIORITY_GLYPH,
} from "@/components/tasks/PriorityChip";
import type { TaskPriority } from "@/lib/types";
import type { DateOrder } from "@/lib/date-tokens";
import { trySave } from "@/lib/try-save";
import { paint } from "@/lib/themes";

const PRIORITY_OPTIONS: { value: TaskPriority; label: string }[] = [
  { value: "high", label: "High" },
  { value: "med", label: "Mid" },
  { value: "low", label: "Low" },
];

// Same single Assistant entry as the desktop omnibar: the assistant works
// out whether the text is a question or a request, so the user no longer has
// to pick Plan or Ask before typing.
type Mode = "capture" | "assistant";

const TYPES: {
  type: OmniType;
  label: string;
  color: string;
  shape: "square" | "dot" | "diamond";
}[] = [
  {
    type: "task",
    label: "Task",
    color: "var(--tasks)",
    shape: "square",
  },
  { type: "habit", label: "Habit", color: "var(--habits)", shape: "dot" },
  {
    type: "goal",
    label: "Goal",
    color: "var(--goals)",
    shape: "diamond",
  },
  { type: "note", label: "Note", color: "var(--notes)", shape: "square" },
];

// Keep the example inside the two-line field on narrow screens. The
// destination stays in the header while typing, even for a long project name.
const EXAMPLES: Record<OmniType, string> = {
  task: "Try “pay rent friday #finance !high”",
  habit: "Try “read 20 min #health”",
  goal: "Try “run a half marathon”",
  note: "Try “Meeting ideas #work”",
};

const LIFE_META: Record<
  EntityLifeArea,
  { label: string; border: string; bg: string; text: string } | null
> = {
  work: {
    label: "Work",
    border: "var(--projects)",
    bg: "color-mix(in oklab, var(--projects) 14%, transparent)",
    text: "color-mix(in oklab, var(--projects) 58%, var(--ink))",
  },
  personal: {
    label: "Personal",
    border: "var(--goals)",
    bg: "color-mix(in oklab, var(--goals) 14%, transparent)",
    text: "color-mix(in oklab, var(--goals) 58%, var(--ink))",
  },
  both: null,
};

type Props = {
  tags: Tag[];
  /** The shell's own list, to tell which project a line sounds like. */
  tasks: ShellTask[];
  /** How often each tag is used, in all and in each project: the order of the row on the keyboard. */
  tagUse: TagUse;
  projects: Project[];
  defaultType?: OmniType;
  defaultDueToday: boolean;
  /** Set in Settings: a task that names no project is asked for one before it is saved. */
  taskNeedsProject?: boolean;
  /** How "5/12" reads, from settings; the server reads the same when it saves. */
  dateOrder?: DateOrder;
};

/** What the coloured copy takes from the field, its type and padding, so their glyphs land on each other. */
const FIELD_TYPE = [
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-stretch",
  "font-kerning",
  "font-feature-settings",
  "font-variation-settings",
  "font-optical-sizing",
  "font-variant-ligatures",
  "letter-spacing",
  "word-spacing",
  "line-height",
  "text-transform",
  "text-indent",
  "text-align",
  "text-rendering",
  "tab-size",
  "white-space",
  "overflow-wrap",
  "word-break",
  "line-break",
  "hyphens",
  "direction",
] as const;

/**
 * Phone capture: a compact pill that opens a purpose-built full-screen
 * capture form — big input, large mode/type/due/tag controls stacked down
 * the whole screen, submit pinned at the bottom. Shares the exact same
 * server logic as the desktop OmniBox (parseOmni syntax still works).
 */
export function MobileCapture({
  tags,
  tasks,
  tagUse,
  projects,
  defaultType = "task",
  defaultDueToday: settingDueToday,
  taskNeedsProject = false,
  dateOrder = "dmy",
}: Props) {
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);
  // Where the caret is, tracked separately because a suggestion has to know
  // which "#" it is finishing — the one being typed, not the last one in the
  // string. Typing in the middle of a capture is normal.
  const [caret, setCaret] = useState(0);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [life] = useLifeView();
  const assistant = useAssistant();
  const timeZone = useTimezone();
  const nudge = useNudgeOffer();

  const [open, setOpen] = useState(false);
  const showCapture = usePresence(open);
  const [mode, setMode] = useState<Mode>("capture");
  const [type, setType] = useState<OmniType>(defaultType);
  // Set only by a New project button: the sheet does not offer a project by itself.
  const [asProject, setAsProject] = useState(false);
  // How much of the screen the keyboard has taken, so the type bar can ride
  // on top of it. Zero when there is no on-screen keyboard.
  const keyboardInset = useKeyboardInset();
  const [text, setText] = useState("");
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [pickedDue, setPickedDue] = useState<string | null>(null);
  const [pickedPriority, setPickedPriority] = useState<TaskPriority>("med");
  const [pending, startTransition] = useTransition();
  const busy = assistant.status === "pending";

  const capture = useMemo(
    () =>
      getCaptureContext(
        pathname,
        searchParams,
        defaultType,
        projects.map((p) => ({
          id: p.id,
          title: p.title,
          viewOnly: isViewOnly(p),
        })),
      ),
    [pathname, searchParams, defaultType, projects],
  );

  const defaultDueToday =
    capture.presetToday || (settingDueToday && !capture.noDay);

  const openWith = useCallback((t: OmniType, project = false) => {
    // Tell the shell a capture is opening (the dock closes its More menu).
    window.dispatchEvent(new CustomEvent("pumma:capture-opening"));
    setType(t);
    setAsProject(project);
    // Opening the sheet from the Assistant page means you want the assistant,
    // same as the desktop bar switching itself over there.
    setMode(pathname === "/assistant" ? "assistant" : "capture");
    setText("");
    setSelectedTagIds([]);
    setPickedDue(
      defaultDue(
        capture.due?.slice(0, 10) ?? null,
        defaultDueToday,
        iso(new Date(), timeZone),
      ),
    );
    setPickedPriority("med");
    setOpen(true);
  }, [pathname, capture.due, defaultDueToday, timeZone]);

  useEffect(() => {
    const onCapture = (e: Event) => {
      const detail = (e as CustomEvent).detail as
        | { type?: OmniType; project?: boolean }
        | undefined;
      openWith(detail?.type ?? capture.type, Boolean(detail?.project));
    };
    const onKey = (e: KeyboardEvent) => {
      if (isTutorialActive()) return;
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener(CAPTURE_SHEET_EVENT, onCapture);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(CAPTURE_SHEET_EVENT, onCapture);
      window.removeEventListener("keydown", onKey);
    };
  }, [capture.type, openWith]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const isTask = type === "task";
  // What is typed is the project's name, whole: no tags, dates or priority are read out of it.
  const makingProject = mode === "capture" && isTask && asProject;
  // A project belongs to the task side of capture: leaving it is changing your mind.
  useEffect(() => {
    if (!isTask || mode !== "capture") setAsProject(false);
  }, [isTask, mode]);
  // What the sheet offers. A tag typed out in full is still read against all of them.
  const offeredTags = useMemo(
    () => capturableTags(tags, isTask),
    [tags, isTask],
  );
  const parsed = parseOmni(text, tags, undefined, { dateOrder }, timeZone);
  const takenIds = [...new Set([...selectedTagIds, ...parsed.tagIds])];
  // The project this is about, from its tag or from the page a task is made on.
  const rowProject = captureProjectId(
    takenIds,
    tags,
    isTask ? (capture.projectId ?? null) : null,
  );
  // One string, so the row is ranked again when a tag goes on or off and not on every letter.
  const takenKey = takenIds.join(" ");
  const row = useMemo(
    () => rankTags(offeredTags, tagUse, rowProject, takenKey.split(" ")),
    [offeredTags, tagUse, rowProject, takenKey],
  );
  const token = activeToken(text, caret);
  const inToken = token !== null;
  const activeFragment = token?.fragment ?? "";
  // What the "#" under the caret could become. Empty whenever the caret is
  // not inside one, which is what puts the row of tags back on screen.
  const completions = useMemo(() => {
    if (!inToken) return [];
    // A "#" with nothing after it asks what the row asks, so it keeps the row's order.
    const inOrder = activeFragment
      ? offeredTags
      : bareHashTags(offeredTags, row, takenKey.split(" "));
    return suggestCompletions(text, caret, inOrder);
  }, [text, caret, offeredTags, inToken, activeFragment, row, takenKey]);
  const chips = completions.length
    ? completions
    : tagSuggestions([...row.own, ...row.rest]);
  // Where the tags the project uses end and the ones that fill a short row begin.
  const ownEnd =
    !completions.length && row.own.length && row.rest.length
      ? row.own.length
      : -1;
  // Another set of tags is read from its first place, wherever the row was scrolled to.
  const chipRowRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (chipRowRef.current) chipRowRef.current.scrollLeft = 0;
  }, [rowProject, inToken, activeFragment]);

  const complete = (choice: OmniSuggestion) => {
    const next = applyCompletion(text, caret, choice);
    setText(next.text);
    setCaret(next.caret);
    // Put the caret back where the completion left it. The field never lost
    // focus — the bar prevents that on pointerdown — but its selection is
    // still sitting where the old text ended, so React writing a longer value
    // would otherwise drop the caret at the end of the whole capture.
    requestAnimationFrame(() => {
      const el = fieldRef.current;
      if (!el) return;
      el.setSelectionRange(next.caret, next.caret);
    });
  };

  /**
   * Type a "#" without hunting for it.
   *
   * The hash is the whole capture grammar — tags AND dates start with it —
   * and on most phone keyboards it lives behind the 123 key, sometimes
   * behind 123 and then #+=. Asking someone to make two keyboard trips for
   * the character the bar is built around is the one place a button beats
   * teaching the syntax.
   *
   * A space goes in front when the caret is mid-word, so tapping it after
   * "pay rent" gives "pay rent #" rather than "pay rent#", which parses as
   * part of the title.
   */
  const insertHash = () => {
    const before = text.slice(0, caret);
    const after = text.slice(caret);
    const needsSpace = before.length > 0 && !/\s$/.test(before);
    const insert = `${needsSpace ? " " : ""}#`;
    const nextText = before + insert + after;
    const nextCaret = caret + insert.length;
    setText(nextText);
    setCaret(nextCaret);
    requestAnimationFrame(() => {
      const el = fieldRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextCaret, nextCaret);
    });
  };

  // Days of work typed and no due date: it has none, unless one was picked over the default.
  const planned = Boolean(parsed.start || parsed.end);
  const defaultPick = defaultDue(
    capture.due?.slice(0, 10) ?? null,
    defaultDueToday,
    iso(new Date(), timeZone),
  );
  const taskDue =
    parsed.due ?? (planned && pickedDue === defaultPick ? null : pickedDue);
  // The desktop bar's colours: tags, a #date and a !priority in theirs, a task's description dimmed; a question stays plain.
  const taskFields = isTask && !makingProject;
  const fieldTokens: OmniInputToken[] =
    mode === "capture"
      ? tokenizeOmniInput(text, tags, {
          showTags: !makingProject,
          showPriority: taskFields,
          dimFrom: taskFields ? taskTitleEnd(text, parsed) : undefined,
        })
      : [{ kind: "text", text }];
  // A tap on the bar on the keyboard or on a tag leaves the keyboard up.
  const keepFocus = useTapKeepsFocus(fieldRef);
  // The coloured copy sits where the field draws its text: inside its border, beside any scrollbar, in its type.
  const fieldClipRef = useRef<HTMLDivElement>(null);
  const fieldTextRef = useRef<HTMLDivElement>(null);
  const matchField = useCallback(() => {
    const field = fieldRef.current;
    const clip = fieldClipRef.current;
    const copy = fieldTextRef.current;
    if (!field || !clip || !copy) return;
    const cs = getComputedStyle(field);
    const px = (p: string) => parseFloat(cs.getPropertyValue(p)) || 0;
    for (const p of FIELD_TYPE)
      copy.style.setProperty(p, cs.getPropertyValue(p));
    const top = px("border-top-width");
    const right = px("border-right-width");
    const bottom = px("border-bottom-width");
    const left = px("border-left-width");
    const bar = Math.max(
      0,
      field.offsetWidth - field.clientWidth - left - right,
    );
    clip.style.inset = `${top}px ${right + bar}px ${bottom}px ${left}px`;
    clip.style.borderRadius = `${Math.max(0, px("border-top-left-radius") - left)}px`;
  }, []);
  // Read from the field itself, so a sheet opened again starts where its field does.
  const followScroll = useCallback(() => {
    const field = fieldRef.current;
    const copy = fieldTextRef.current;
    if (field && copy)
      copy.style.transform = `translateY(-${field.scrollTop}px)`;
  }, []);
  // Again as the text grows, since a computer's scrollbar can appear with it.
  useLayoutEffect(() => {
    if (!open) return;
    matchField();
    followScroll();
  }, [open, text, matchField, followScroll]);
  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", matchField);
    return () => window.removeEventListener("resize", matchField);
  }, [open, matchField]);

  // Preview exactly what will be stored: the view's life tags get attached on
  // create unless one was typed or picked. Every capture type carries tags —
  // habits and goals included — so the chip is true for all of them.
  const captureArea: EntityLifeArea = deriveLifeAreaFromTags(
    withLifeTags(
      [...new Set([...selectedTagIds, ...parsed.tagIds])],
      life,
      tags,
    ),
    tags,
  );
  // A project takes the side of life the view is on; no tag is read from its name.
  const lifeTint =
    LIFE_META[makingProject ? lifeAreaForCreate(life) : captureArea];

  const which = useWhichProject({
    isOn: taskNeedsProject,
    isLoose:
      mode === "capture" &&
      taskFields &&
      Boolean(text.trim()) &&
      projectNamed(
        { page: capture.projectId, picked: selectedTagIds, typed: parsed.tagIds },
        tags,
        projects,
      ) === null,
    text: parsed.title || text,
    tasks,
    projects,
    tags,
  });
  /** The button that asked: whether the sheet stays for the next one once it is answered. */
  const stayOpen = useRef(false);

  const td = iso(new Date(), timeZone);
  const tomorrow = iso(addDays(1, new Date(), timeZone), timeZone);

  const toggleTag = (id: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const close = () => setOpen(false);

  /**
   * Add what is written and stay put.
   *
   * Same creation path as the button at the bottom of the sheet, minus the
   * close: capturing five things in a row meant five rounds of dismiss,
   * reopen and wait for the keyboard. The field keeps focus throughout — the
   * bar prevents the pointerdown that would blur it, and this refocuses
   * afterwards in case the transition moved it.
   */
  const quickAdd = () => submit({ keepOpen: true });

  // The same save as the bar's New project, and the same words after it.
  const submitProject = (title: string) => {
    if (title.length > PROJECT_TITLE_MAX) {
      toast.error(
        `A project's name can be ${PROJECT_TITLE_MAX} characters at most.`,
      );
      return;
    }
    const lifeArea = lifeAreaForCreate(life);
    startTransition(async () => {
      const res = await trySave(() => createProjectAction({ title, lifeArea }));
      if (!res?.ok) return;
      if (!res.data) {
        toast.error("Could not create project");
        return;
      }
      const openIt = hrefWithLife(
        `/projects?project=${res.data.project.id}`,
        viewShowing(lifeArea, life),
      );
      // On Projects the new board is what you came for. Anywhere else you stay, with a way over to it.
      const here = pathname === "/projects";
      toast.success(projectCreatedLine(res.data), {
        cancel: here
          ? undefined
          : { label: "SEE →", onClick: () => router.push(openIt) },
      });
      setText("");
      setCaret(0);
      close();
      if (here) router.push(openIt);
      router.refresh();
    });
  };

  /** `into` is the answer to "Which project?". */
  const submit = (options?: { keepOpen?: boolean; into?: string }) => {
    const keepOpen = options?.keepOpen ?? false;
    const trimmed = text.trim();
    if (!trimmed || pending || (mode === "assistant" && busy)) return;
    if (mode === "assistant") {
      setText("");
      close();
      // Land on /assistant first so the thinking state is what you see.
      router.push("/assistant");
      assistant.run(trimmed);
      return;
    }
    if (makingProject) {
      submitProject(trimmed);
      return;
    }
    // Asked once, under the line; a second press or Enter takes the likeliest.
    const into = options?.into ?? which.answer;
    if (!into && which.ask()) {
      stayOpen.current = keepOpen;
      return;
    }
    startTransition(async () => {
      const res = await trySave(() =>
        createFromOmni({
          text: trimmed,
          type,
          projectId: type === "task" ? (into ?? capture.projectId) : undefined,
          due: type === "task" ? taskDue : undefined,
          priority: type === "task" ? pickedPriority : undefined,
          goalCategory: type === "goal" ? capture.goalCategory : undefined,
          lifeView: life,
          tagIds: selectedTagIds,
        }),
      );
      if (!res?.ok) return;
      // No bar to fly from on a phone: the card makes room for itself and glows.
      if (type === "task" && res.data) {
        for (const id of res.data.ids ?? [res.data.id])
          announceNewTask(id, null);
      }
      if (type === "note" && res.data) announceNewNote(res.data.id);
      // After the save. Same rule as the desk bar: only a quick-picked due is
      // a preference worth learning from.
      nudge.record("captureType", type);
      if (
        type === "task" &&
        !parsed.due &&
        !planned &&
        // Taken off this one task: it says nothing about the next.
        !(defaultDueToday && pickedDue === null) &&
        !capture.presetToday &&
        !capture.noDay
      ) {
        // td / tomorrow are already the user's own timezone; deriving them
        // from UTC here would misfile a late-evening capture.
        nudge.record(
          "captureDue",
          classifyDue(pickedDue ?? null, td, tomorrow),
        );
      }
      const created = res.undo?.entity;
      // In a view that shows it, or a #work capture made in Personal opens on an empty panel.
      const seeHref =
        res.data && created && created !== "tag"
          ? hrefWithLife(
              entityHref(created, res.data.id),
              viewShowing(res.data.lifeArea, life),
            )
          : null;
      toast.success(res.data?.label ?? "Added", {
        // Drawn before the action ("SEE → UNDO"); closes the sheet, which stays open between captures.
        cancel: seeHref
          ? {
              label: "SEE →",
              onClick: () => {
                close();
                router.push(seeHref);
              },
            }
          : undefined,
        action: res.undo
          ? {
              label: "UNDO",
              onClick: async () => {
                const undone = await trySave(() =>
                  undoCreate(res.undo!.entity, res.undo!.snapshot as string),
                );
                if (undone) router.refresh();
              },
            }
          : undefined,
      });
      setText("");
      setSelectedTagIds([]);
      setCaret(0);
      if (keepOpen) {
        if (capture.presetToday) setPickedDue(td);
        // The next capture reads the row from its first tag again.
        if (chipRowRef.current) chipRowRef.current.scrollLeft = 0;
        // Put the caret back in the field before the toast can take it.
        requestAnimationFrame(() => fieldRef.current?.focus());
      } else {
        close();
      }
      router.refresh();
    });
  };

  const createWords = createLabel(makingProject ? "project" : type);

  return (
    <div className="lg:hidden">
      {showCapture && (
        <div
          inert={!open}
          data-leaving={!open}
          className="capture-layer pumma-floating fixed inset-0 z-[70] flex flex-col bg-background"
          style={{ paddingTop: "calc(0.5rem + env(safe-area-inset-top))" }}
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between px-4 pb-1">
            <span className="min-w-0 truncate pr-2 font-mono text-[11px] font-semibold uppercase tracking-widest text-faint">
              {mode !== "capture"
                ? "Assistant"
                : makingProject
                  ? "New project"
                  : type === capture.type && capture.hint
                    ? `Capture · ${capture.hint}`
                    : "Capture"}
            </span>
            <div className="flex shrink-0 items-center gap-2">
              {mode === "capture" && lifeTint && (
                <span
                  className="rounded-lg border px-2.5 py-1 font-mono text-[12px] font-semibold"
                  style={{
                    borderColor: lifeTint.border,
                    background: lifeTint.bg,
                    color: lifeTint.text,
                  }}
                >
                  → {lifeTint.label}
                </span>
              )}
              <CloseButton onClick={close} aria-label="Close capture" />
            </div>
          </div>

          {/* Big input */}
          <div className="shrink-0 px-4 pt-1">
            <div className="relative">
              <textarea
                readOnly={pending}
                autoFocus
                ref={fieldRef}
                value={text}
                onScroll={followScroll}
                onChange={(e) => {
                  setText(e.target.value);
                  setCaret(e.target.selectionStart ?? e.target.value.length);
                }}
                onSelect={(e) =>
                  setCaret(
                    (e.target as HTMLTextAreaElement).selectionStart ?? 0,
                  )
                }
                onKeyDown={(e) => {
                  // Enter that confirms a word in a Japanese or Chinese keyboard is not a capture.
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submit();
                  }
                }}
                rows={2}
                aria-label={
                  mode === "assistant"
                    ? "Ask the assistant"
                    : makingProject
                      ? "Project name"
                      : `New ${type}`
                }
                placeholder={
                  mode === "assistant"
                    ? "Ask a question or describe a plan…"
                    : makingProject
                      ? "Try “Website redesign”"
                      : capture.presetToday && isTask
                        ? 'Try “review deploy #today 5pm #work”'
                        : EXAMPLES[type]
                }
                // Its own text is clear: the coloured copy laid over it is what shows.
                className="block w-full resize-none rounded-2xl border-2 border-ink bg-surface px-4 py-3.5 text-[17px] font-medium leading-snug text-transparent caret-ink outline-none [-webkit-text-fill-color:transparent] placeholder:text-faint placeholder:[-webkit-text-fill-color:var(--faint)]"
              />
              {/* The text again, coloured, over the field: a textarea cannot colour words. */}
              <div
                ref={fieldClipRef}
                aria-hidden
                className="pointer-events-none absolute inset-0 overflow-hidden"
              >
                <div
                  ref={fieldTextRef}
                  className="whitespace-pre-wrap break-words text-ink"
                >
                  <OmniTokenSpans tokens={fieldTokens} />
                  {/* Holds the line a trailing newline opens. */}
                  {"\u200b"}
                </div>
              </div>
            </div>
            {mode === "capture" && !makingProject && parsed.dateLabel && (
              <span className="mt-1.5 inline-block rounded-md bg-primary/10 px-2 py-0.5 font-mono text-[12px] text-primary">
                📅 {parsed.dateLabel}
              </span>
            )}
            {which.asking && (
              <WhichProjectRow
                projects={which.shown}
                onPick={(id) =>
                  submit({ keepOpen: stayOpen.current, into: id })
                }
              />
            )}
          </div>

          {/* Mode switch */}
          <div className="shrink-0 px-4 pt-3">
            <div className="grid grid-cols-2 gap-1 rounded-2xl border border-border bg-surface2 p-1">
              {(
                [
                  ["capture", "Capture", Pencil],
                  ["assistant", "Assistant", Sparkles],
                ] as const
              ).map(([m, label, Icon]) => {
                const active = mode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={cn(
                      "flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-[13px] font-semibold transition-all",
                      active
                        ? m === "assistant"
                          ? "bg-primary text-background"
                          : "bg-surface text-ink shadow-[1px_1px_0_var(--shadow)]"
                        : "text-faint",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* The type row, riding on top of the keyboard.
              Changing what you are writing is a decision you make WHILE
              writing, and every control for it lived below the fold: the
              keyboard covers the bottom half of the sheet, so switching from
              task to habit meant dismissing the keyboard, scrolling, tapping,
              and starting again.
              There is no way to add a button to the keyboard's own accessory
              bar from a web page — on iOS that strip belongs to Safari. So
              this is our own bar, held exactly on top of the keyboard by
              `visualViewport`, which is what every app that appears to have
              one is really doing.
              `onPointerDown` is prevented rather than handled on click: any
              press outside the field would otherwise blur it, the keyboard
              would start closing, and the bar would chase it down the screen
              while the tap was still resolving. */}
          {mode === "capture" && keyboardInset > 0 && (
            <div
              className="fixed inset-x-0 z-[71]"
              style={{ bottom: keyboardInset }}
              onPointerDown={(e) => e.preventDefault()}
              {...keepFocus}
            >
              {/* The offer rides above the floating bar, so it never covers
                  the field you are typing in. */}
              <NudgeOffer
                offer={nudge.offer}
                onAnswer={nudge.answer}
                className="mx-3 mb-2"
              />
              {/* A solid bar docked to the keyboard, not a pill floating
                  over the form.
                  The pill read as something hovering ON TOP of the options —
                  and on iOS it genuinely was, landing across Due and
                  Priority. A full-width opaque bar with a hairline top edge
                  reads as chrome belonging to the keyboard, the way an
                  autocomplete strip does, so it stops competing with the
                  fields for the same space.
                  An earlier attempt at flush was abandoned because it
                  "disappeared on a white background" — but that version had
                  neither a border nor elevation. The hairline gives it an
                  edge on white and the upward shadow gives it a body on
                  dark, so it survives both without floating. */}
              <div className="capture-dock flex items-center gap-1.5 px-3 py-2.5">
                {/* Boxed and first, before the suggestions, because it is a
                    key rather than a choice — the one thing here that types
                    a character instead of picking a value. */}
                {!makingProject && (
                  <button
                    type="button"
                    onClick={insertHash}
                    aria-label="Type a hash"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface2 font-mono text-[17px] font-bold leading-none text-ink"
                  >
                    #
                  </button>
                )}
                <div
                  ref={chipRowRef}
                  className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]"
                >
                  {makingProject && (
                    <span className="shrink-0 px-1 font-mono text-[10px] uppercase tracking-widest text-faint2">
                      the name of the project
                    </span>
                  )}
                  {!makingProject && activeFragment && (
                    <span className="shrink-0 font-mono text-[10px] uppercase tracking-widest text-faint2">
                      #{activeFragment}
                    </span>
                  )}
                  {(makingProject ? [] : chips).map((s, i) => (
                    <Fragment key={`${s.kind}:${s.word}`}>
                      {i === ownEnd && (
                        <span
                          aria-hidden
                          className="h-5 w-px shrink-0 bg-border"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => complete(s)}
                        className={cn(
                          "shrink-0 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors",
                          s.kind === "new"
                            ? "border-dashed border-faint2 text-muted"
                            : "border-border bg-background text-ink",
                        )}
                        style={
                          s.color
                            ? {
                                color: paint(s.color),
                                background: tagBg(s.color),
                              }
                            : undefined
                        }
                      >
                        {s.kind === "new" ? `+ #${s.word}` : `#${s.word}`}
                      </button>
                    </Fragment>
                  ))}
                  {!makingProject && chips.length === 0 && (
                    <span className="shrink-0 px-1 font-mono text-[10px] uppercase tracking-widest text-faint2">
                      type # for tags
                    </span>
                  )}
                </div>

                {/* Add without leaving. Outside the scroller so it stays under
                    the thumb however long the tag list is. */}
                <CreateKey
                  kind={makingProject ? "project" : type}
                  ready={Boolean(text.trim())}
                  onClick={quickAdd}
                  disabled={pending || !text.trim()}
                  aria-label={
                    makingProject
                      ? createWords
                      : `${createWords} and keep writing`
                  }
                  isTight
                  className="h-9 rounded-[10px] text-[13px]"
                />
              </div>
            </div>
          )}

          {/* Scrollable options — the whole vertical space works for you */}
          {/* Room for the keyboard AND the bar sitting on it, or the last
              option is unreachable behind them. */}
          <div
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-4"
            style={
              keyboardInset > 0
                ? { paddingBottom: keyboardInset + 56 }
                : undefined
            }
          >
            {mode === "capture" ? (
              <>
                <p className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2">
                  Save as
                </p>
                {/* Only while a project is being named, and only after a New
                    project button asked for one. Tapping it, or a kind below,
                    is how to change your mind. */}
                {makingProject && (
                  <button
                    type="button"
                    aria-pressed
                    onClick={() => setAsProject(false)}
                    title="Back to adding a task"
                    // No border colour class: the theme redraws a button that names one. The edge is drawn inline.
                    className="mb-2 flex w-full items-center justify-between rounded-2xl border-2 px-4 py-3 text-[13px] font-bold text-ink shadow-[2px_2px_0_var(--shadow)]"
                    style={{
                      borderColor: "var(--projects)",
                      background:
                        "color-mix(in oklab, var(--projects) 14%, transparent)",
                    }}
                  >
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="h-2.5 w-2.5 rounded-[3px]"
                        style={{ background: "var(--projects)" }}
                      />
                      New project
                    </span>
                    <span className="font-mono text-[11px] font-medium text-muted">
                      what you type is its name
                    </span>
                  </button>
                )}
                <div className="mb-5 grid grid-cols-4 gap-2">
                  {TYPES.map((t) => {
                    const active = type === t.type && !makingProject;
                    return (
                      <button
                        key={t.type}
                        type="button"
                        onClick={() => {
                          setAsProject(false);
                          setType(t.type);
                        }}
                        className={cn(
                          "flex flex-col items-center gap-1.5 rounded-[7px] border py-3 text-[13px] transition-all",
                          active
                            ? "font-bold"
                            : "border-border bg-surface font-medium text-muted",
                        )}
                        style={
                          active
                            ? {
                                borderColor: t.color,
                                background: `color-mix(in oklab, ${t.color} 14%, transparent)`,
                              }
                            : undefined
                        }
                      >
                        <span
                          className={cn(
                            "h-2.5 w-2.5",
                            t.shape === "square" && "rounded-[3px]",
                            t.shape === "dot" && "rounded-full",
                            t.shape === "diamond" && "rotate-45",
                          )}
                          style={{ background: t.color }}
                        />
                        {t.label}
                      </button>
                    );
                  })}
                </div>

                {isTask && !makingProject && !parsed.due && (
                  <>
                    <p className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2">
                      Due
                    </p>
                    <div className="mb-5 flex flex-wrap items-center gap-2">
                      {(
                        [
                          [td, "Today"],
                          [tomorrow, "Tomorrow"],
                        ] as const
                      ).map(([value, label]) => {
                        const active = taskDue === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setPickedDue(active ? null : value)}
                            className={cn(
                              "rounded-xl border px-4 py-2.5 font-mono text-[13px] font-semibold transition-colors",
                              active
                                ? "border-primary bg-primary/10 text-primary"
                                : "border-border bg-surface text-muted",
                            )}
                          >
                            {label}
                          </button>
                        );
                      })}
                      <label className="flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 font-mono text-[13px] text-muted">
                        <CalendarDays className="h-4 w-4" />
                        <input
                          type="date"
                          aria-label="Due date"
                          value={
                            pickedDue &&
                            pickedDue !== td &&
                            pickedDue !== tomorrow
                              ? pickedDue
                              : ""
                          }
                          onChange={(e) => setPickedDue(e.target.value || null)}
                          className="w-[7.5rem] border-none bg-transparent text-[13px] text-ink outline-none"
                        />
                      </label>
                    </div>
                  </>
                )}

                {isTask && !makingProject && !parsed.hasPriorityToken && (
                  <>
                    <p className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2">
                      Priority
                    </p>
                    <div className="mb-5 flex flex-wrap items-center gap-2">
                      {PRIORITY_OPTIONS.map(({ value, label }) => {
                        const active = pickedPriority === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            onClick={() => setPickedPriority(value)}
                            aria-pressed={active}
                            className={cn(
                              "flex items-center gap-1.5 rounded-xl border px-4 py-2.5 font-mono text-[13px] font-semibold transition-colors",
                              active
                                ? "border-2"
                                : "border-border bg-surface text-muted",
                            )}
                            style={
                              active
                                ? {
                                    borderColor: PRIORITY_COLOR[value],
                                    background: `color-mix(in oklab, ${PRIORITY_COLOR[value]} 12%, transparent)`,
                                    color: PRIORITY_INK[value],
                                  }
                                : undefined
                            }
                          >
                            <span
                              aria-hidden
                              className="w-3 text-center text-[17px] font-bold leading-[13px]"
                              style={
                                active
                                  ? undefined
                                  : { color: PRIORITY_INK[value] }
                              }
                            >
                              {PRIORITY_GLYPH[value]}
                            </span>
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                {offeredTags.length > 0 && !makingProject && (
                  <>
                    <p className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2">
                      Tags
                    </p>
                    <div className="flex flex-wrap gap-2" {...keepFocus}>
                      {offeredTags.map((tg) => {
                        const active = selectedTagIds.includes(tg.id);
                        return (
                          <button
                            key={tg.id}
                            type="button"
                            // A press here would take focus from the field and drop the keyboard mid-sentence.
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => toggleTag(tg.id)}
                            className={cn(
                              "flex items-center gap-1.5 rounded-xl border px-3.5 py-2 font-mono text-[13px] font-medium transition-all",
                              active
                                ? "border-2 font-semibold"
                                : "border-border bg-surface text-muted",
                            )}
                            style={
                              active
                                ? {
                                    borderColor: paint(tg.color),
                                    background: tagBg(tg.color),
                                    color: paint(tg.color),
                                  }
                                : undefined
                            }
                          >
                            {/* Every tag shows its colour, picked or not, as the desktop bar does. */}
                            <span
                              aria-hidden
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ background: paint(tg.color) }}
                            />
                            {tg.name}
                            {active && <X className="h-3 w-3" />}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </>
            ) : (
              <p className="rounded-2xl border border-dashed border-border bg-surface2/50 px-4 py-5 text-center text-[13.5px] leading-relaxed text-faint">
                Ask a question about your own data, or describe a change to make
                and the assistant works out which you meant. Changes arrive as a
                draft you review before anything is saved.
              </p>
            )}
          </div>

          {/* Pinned submit */}
          <div
            className="shrink-0 border-t border-border2 bg-background px-4 pt-3"
            style={{
              paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))",
            }}
          >
            {mode === "assistant" ? (
              <button
                type="button"
                onClick={() => submit()}
                disabled={pending || busy || !text.trim()}
                className="h-[50px] w-full rounded-2xl bg-primary text-[15px] font-bold text-background transition-opacity disabled:opacity-40"
              >
                {busy ? "Thinking…" : "Send to assistant"}
              </button>
            ) : (
              <CreateKey
                kind={makingProject ? "project" : type}
                ready={Boolean(text.trim())}
                busy={pending}
                onClick={() => submit()}
                disabled={pending || !text.trim()}
                className="h-[50px] w-full rounded-2xl pl-5 text-[15px]"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
