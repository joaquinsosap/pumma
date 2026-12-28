"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import type { EntityLifeArea, OmniType } from "@/lib/types";
import type { Project, Tag, ShellTask, ShellNote } from "@/lib/schemas";
import { formatDay, iso } from "@/lib/date";
import { parseOmni, taskTitleEnd } from "@/lib/parse";
import {
  PROJECT_PLACEHOLDER,
  capturePlaceholder,
  getCaptureContext,
} from "@/lib/capture-context";
import { createProjectAction } from "@/lib/actions/projects";
import { PROJECT_TITLE_MAX, projectCreatedLine } from "@/lib/project-created";
import { CAPTURE_BAR_EVENT } from "@/lib/ask-capture";
import { createFromOmni, undoCreate } from "@/lib/actions/tasks";
import { entityHref } from "@/lib/entity-href";
import { cn } from "@/lib/utils";
import { useLifeView } from "@/components/shell/LifeAreaToggle";
import {
  hrefWithLife,
  lifeAreaForCreate,
  viewShowing,
} from "@/lib/life-area";
import {
  deriveLifeAreaFromTags,
  withLifeTags,
  goalCategoryForLifeArea,
} from "@/lib/life-area-sync";
import {
  TagQuickPick,
  SelectedTagsTray,
} from "@/components/shell/TagQuickPick";
import { DueQuickPick } from "@/components/shell/DueQuickPick";
import { PriorityQuickPick } from "@/components/shell/PriorityQuickPick";
import type { TaskPriority } from "@/lib/types";
import type { DateOrder } from "@/lib/date-tokens";
import { OmniHighlightInput } from "@/components/shell/OmniHighlightInput";
import { announceNewTask } from "@/lib/new-task-arrival";
import { announceBarDraft, announceBarSent } from "@/lib/bar-draft";
import { announceNewNote } from "@/lib/new-note-arrival";
import { isEditableTarget, isUntouchedNote } from "@/lib/is-editable-target";
import {
  completeOmniToken,
  cycleTypeAtCaret,
  tokenAtCaret,
} from "@/lib/omni-complete";
import { RESERVED_TYPE_WORDS, RESERVED_WORDS } from "@/lib/omni-reserved";
import { omniHint } from "@/lib/omni-hint";
import { classifyDue } from "@/lib/nudge";
import { dayToSave, NO_DAY, tapDay } from "@/lib/capture-day";
import { NudgeOffer, useNudgeOffer } from "@/components/shell/NudgeOffer";
import { useAssistant } from "@/components/assistant/AssistantProvider";
import { isTutorialActive } from "@/lib/tutorial-lock";
import { trySave } from "@/lib/try-save";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { EnterKey, Pencil, Sparkles } from "@/components/icons";
import { CreateKey } from "@/components/shell/CreateKey";
import { useOmniHold } from "@/components/shell/OmniHold";
import { HOLD_MS, POP_EASE } from "@/lib/omni-hold";
import { nextOmniKind, type OmniMode } from "@/lib/omni-switch";
import { useTapKeepsFocus } from "@/lib/use-tap-keeps-focus";
import { capturableTags, isViewOnly } from "@/lib/sharing/rules";
import { projectNamed } from "@/lib/project-needed";
import { useWhichProject, WhichProject } from "@/components/shell/WhichProject";

/**
 * The bar's bottom row, the same height in both modes.
 *
 * Capture fills it with type chips, the assistant with one hint and a Send
 * button, and the chips are a few pixels taller. Letting each row size itself
 * meant the whole bar hopped every time you switched, under the cursor and
 * mid-thought, for no reason a reader could see. So the row is told what it
 * is: 52px, which is what the taller of the two comes to, and the shorter one
 * carries the spare space rather than the layout carrying the difference.
 * Under 1180 of bar the tags take a second line, and both come to 97px.
 *
 * One string, used by both, so they cannot drift apart again.
 */
const OMNI_FOOT =
  "mt-2.5 flex min-h-[52px] gap-2 border-t border-border2 py-2.5 pb-3 @max-[1180px]/omni:min-h-[97px]";

const TYPE_META: Record<
  OmniType,
  { label: string; color: string; text: string }
> = {
  task: {
    label: "#task",
    color: "oklch(0.64 0.18 25)",
    text: "var(--task-ink)",
  },
  habit: {
    label: "#habit",
    color: "oklch(0.6 0.13 155)",
    text: "var(--habit-ink)",
  },
  goal: {
    label: "#goal",
    color: "oklch(0.58 0.17 300)",
    text: "var(--goal-ink)",
  },
  note: { label: "#note", color: "var(--faint)", text: "var(--muted)" },
};

const OMNI_TYPES: OmniType[] = ["task", "habit", "goal", "note"];

function omniAccent(type: OmniType): string {
  return type === "note" ? "var(--ink)" : TYPE_META[type].color;
}

/** The bar's colour for where it stands: the assistant's, a project's, or the capture type's. */
function barAccent(mode: OmniMode, type: OmniType, project = false): string {
  if (mode === "assistant") return "var(--primary)";
  return project ? "var(--projects)" : omniAccent(type);
}

// Where a capture will land — same palette as the sidebar Personal/Work toggle.
// "both" stays neutral (no tint) so only an explicit area shouts.
const LIFE_META: Record<
  EntityLifeArea,
  { label: string; border: string; bg: string; text: string } | null
> = {
  work: {
    label: "Work",
    border: "oklch(0.58 0.14 245)",
    bg: "oklch(0.58 0.14 245 / 0.14)",
    text: "var(--project-ink)",
  },
  personal: {
    label: "Personal",
    border: "oklch(0.58 0.17 300)",
    bg: "oklch(0.58 0.17 300 / 0.14)",
    text: "var(--goal-ink)",
  },
  both: null,
};

type Props = {
  tags: Tag[];
  tasks: ShellTask[];
  notes: ShellNote[];
  projects: Project[];
  defaultType?: OmniType;
  defaultDueToday?: boolean;
  /** Set in Settings: a task that names no project is asked for one before it is saved. */
  taskNeedsProject?: boolean;
  /** How "5/12" reads, from settings; the server reads the same when it saves. */
  dateOrder?: DateOrder;
};

export function OmniBox({
  tags,
  tasks,
  notes,
  projects,
  defaultType = "task",
  defaultDueToday: settingDueToday = true,
  taskNeedsProject = false,
  dateOrder = "dmy",
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [life] = useLifeView();
  const [text, setText] = useState("");
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [pickedDue, setPickedDue] = useState<string | null>(null);
  const nudge = useNudgeOffer();
  const [pickedPriority, setPickedPriority] = useState<TaskPriority>("med");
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
  const [type, setType] = useState<OmniType>(capture.type);
  const [mode, setMode] = useState<OmniMode>("capture");
  // A project is made from the task side of the bar: same place, same typing,
  // and what is typed becomes the project's name instead of a task's.
  const [asProject, setAsProject] = useState(false);
  const [pending, startTransition] = useTransition();
  const assistant = useAssistant();
  const timeZone = useTimezone();
  const inputRef = useRef<HTMLInputElement>(null);
  // On a tablet a tap on the row under the bar leaves the keyboard up.
  const keepFocus = useTapKeepsFocus(inputRef);
  const omniRef = useRef<HTMLDivElement>(null);
  const omniEscBlurredAtRef = useRef<number | null>(null);
  const busy = assistant.status === "pending";
  const aiMode = mode === "assistant";

  // Everything you can capture carries tags — habits and goals included, since
  // their life area is read from them like everything else's.
  const isTask = type === "task";
  // What Tab and the picker offer. A tag typed out in full is still read against all of them.
  const offeredTags = useMemo(
    () => capturableTags(tags, isTask),
    [tags, isTask],
  );
  const makingProject = mode === "capture" && isTask && asProject;
  // A project takes its own tag from its name, so there is nothing to pick.
  const taggable = mode === "capture" && !makingProject;
  /** The task-only parts: a date, a priority, the title dimming. A project has none of them. */
  const taskFields = isTask && !makingProject;

  // Hold Tab to switch. Where the bar stands, read when a hold begins.
  const hold = useOmniHold();
  const standRef = useRef({ mode, type, project: makingProject });
  useEffect(() => {
    standRef.current = { mode, type, project: makingProject };
  }, [mode, type, makingProject]);
  // The switch landing: the bar bumps and the new kind's chip pops, once React has drawn the chip.
  const [landed, setLanded] = useState(0);
  useEffect(() => {
    if (!landed) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const bar = omniRef.current;
    bar?.animate([{ transform: "scale(0.99)" }, { transform: "scale(1)" }], {
      duration: 300,
      easing: POP_EASE,
    });
    bar
      ?.querySelector("[data-omni-pop]")
      ?.animate([{ transform: "scale(0.6)" }, { transform: "scale(1)" }], {
        duration: 360,
        easing: POP_EASE,
      });
  }, [landed]);

  const agendaDay =
    pathname === "/" ? (searchParams.get("day")?.slice(0, 10) ?? null) : null;

  const toggleTag = (tagId: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId)
        ? prev.filter((id) => id !== tagId)
        : [...prev, tagId],
    );
  };

  const removeTag = (tagId: string) => {
    setSelectedTagIds((prev) => prev.filter((id) => id !== tagId));
  };

  // Drop a previous quick pick on entering or leaving a dated view.
  useLayoutEffect(() => {
    setPickedDue(null);
  }, [capture.presetToday, capture.due]);

  useLayoutEffect(() => {
    setType(capture.type);
  }, [capture.type, pathname, searchParams]);

  // On the Assistant page the bar IS the assistant's input — there is no
  // second field there to type into. Leaving it takes you back to capture.
  useLayoutEffect(() => {
    setMode(pathname === "/assistant" ? "assistant" : "capture");
  }, [pathname, capture.presetToday]);

  useEffect(() => {
    if (!taggable) setSelectedTagIds([]);
  }, [taggable]);

  // "New project" belongs to the task side and to the page it was asked on.
  useEffect(() => {
    if (!isTask || mode !== "capture") setAsProject(false);
  }, [isTask, mode]);
  useEffect(() => {
    setAsProject(false);
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // The tour owns the keyboard while it's up (see lib/tutorial-lock).
      if (isTutorialActive() || !omniRef.current?.getClientRects().length) return;
      if (e.defaultPrevented || e.isComposing) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.length !== 1 || document.querySelector('[role="dialog"]')) return;
      if (isEditableTarget(document.activeElement)) return;

      e.preventDefault();
      inputRef.current?.focus();
      omniEscBlurredAtRef.current = null;
      setText((prev) => prev + e.key);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Capture and plan/ask render different input elements, so a cycle can swap
  // the node out from under the ref. Focusing from the key handler (or a
  // requestAnimationFrame inside it) lands before React commits the swap and
  // hits the node on its way out — so the request is recorded here and honoured
  // in an effect, once the new input actually exists.
  const wantFocusRef = useRef(false);
  /** Where the last Tab completion left the caret, and which option it showed. */
  const rotateRef = useRef<{
    from: string;
    index: number;
    base: string;
  } | null>(null);

  // Tab's caret or guess, applied after React writes the text and before paint, so the hint never lags a frame.
  const pendingSelectionRef = useRef<[number, number] | null>(null);
  const [selectionTick, setSelectionTick] = useState(0);
  useLayoutEffect(() => {
    const want = pendingSelectionRef.current;
    const el = inputRef.current;
    if (!want || !el) return;
    pendingSelectionRef.current = null;
    el.setSelectionRange(want[0], want[1]);
    setSelectionTick((n) => n + 1);
  }, [text]);

  // What Tab would do at the caret, from the same pool and cycle as the Tab handler below.
  const hintFor = useCallback(
    (value: string, start: number, end: number) => {
      const cycle = rotateRef.current;
      return omniHint(value, start, end, {
        // A project's name has no tags or type words in it to finish.
        pool: makingProject
          ? []
          : [...offeredTags.map((t) => t.name), ...RESERVED_WORDS],
        typeWords: makingProject ? [] : RESERVED_TYPE_WORDS,
        // Matches the handler's "again" test: the text before the caret is what Tab left.
        cycle:
          cycle && value.slice(0, start) === cycle.from
            ? { base: cycle.base, index: cycle.index }
            : null,
      });
    },
    [offeredTags, makingProject],
  );

  // A "New note" button somewhere on the page: become what it named, take the
  // caret, and move once so the eye finds where the typing will go.
  //
  // A kind already typed into the bar ("#habit run") still wins, as it does
  // against the chips: what was written is the more deliberate of the two.
  useEffect(() => {
    const onAsk = (e: Event) => {
      if (isTutorialActive() || !omniRef.current?.getClientRects().length) return;
      const detail = (e as CustomEvent).detail as
        | { type?: OmniType; project?: boolean }
        | undefined;
      const asked = detail?.type;
      const kind = asked && OMNI_TYPES.includes(asked) ? asked : type;
      setAsProject(kind === "task" && detail?.project === true);
      // The input is swapped when the mode changes, and the effect below
      // focuses the new one once it exists. Asked only when something will
      // change: a request nothing answers would wait, and pull the caret up
      // here the next time the kind changed for any other reason.
      wantFocusRef.current = mode !== "capture" || kind !== type;
      setMode("capture");
      setType(kind);
      const el = inputRef.current;
      if (el) {
        el.focus();
        const end = el.value.length;
        el.setSelectionRange(end, end);
      }
      omniEscBlurredAtRef.current = null;
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!still) {
        omniRef.current?.animate(
          [
            { transform: "scale(1)" },
            { transform: "scale(1.012)" },
            { transform: "scale(1)" },
          ],
          { duration: 420, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
        );
      }
    };
    window.addEventListener(CAPTURE_BAR_EVENT, onAsk);
    return () => window.removeEventListener(CAPTURE_BAR_EVENT, onAsk);
  }, [mode, type]);

  useEffect(() => {
    if (!wantFocusRef.current) return;
    wantFocusRef.current = false;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    const end = el.value?.length ?? 0;
    try {
      el.setSelectionRange(end, end);
    } catch {
      // Some input types reject selection ranges; focus alone is enough.
    }
  }, [mode, type]);

  // Tab drives the omnibar from anywhere on the page. It lives on the window
  // rather than the input because switching to plan/ask swaps the input element
  // itself — the old handler died with the unmounted node, which is why the
  // press after a switch went to the browser and moved focus to a button
  // instead of cycling.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // The tour owns the keyboard while it's up (see lib/tutorial-lock).
      if (isTutorialActive() || !omniRef.current?.getClientRects().length) return;
      if (e.key !== "Tab") {
        // Any other key ends a hold: with Cmd down the app switcher eats Tab's key-up.
        if (e.key !== "Shift" && hold.down()) hold.release();
        return;
      }
      if (e.defaultPrevented || e.isComposing) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const active = document.activeElement;
      // Someone typing in another field keeps normal Tab — that's their form's
      // business, not ours.
      if (
        active !== inputRef.current &&
        isEditableTarget(active) &&
        !isUntouchedNote(active)
      ) {
        return;
      }
      // Dialogs, sheets and popovers keep normal Tab too, or they stop being
      // navigable by keyboard at all once open.
      if (
        active instanceof HTMLElement &&
        active.closest('[role="dialog"], [data-radix-popper-content-wrapper]')
      ) {
        return;
      }

      if (hold.down()) {
        // Still down from the press that started a switch: the colour is already crossing.
        if (e.repeat) {
          e.preventDefault();
          return;
        }
        // A fresh press while the bar thinks the key is down: its key-up was lost. Start over.
        hold.release();
      }

      // Same text means React skips the render, so select at once; otherwise after the write.
      const selectAfterWrite = (
        el: HTMLInputElement,
        next: string,
        start: number,
        end: number,
      ) => {
        if (el.value === next) el.setSelectionRange(start, end);
        else pendingSelectionRef.current = [start, end];
      };

      // Half-typed "#gam" or "!hi"? Tab finishes the word rather than
      // switching type — completing what you're writing is the more specific
      // intent, and there's nothing to complete the rest of the time.
      const el = inputRef.current;
      if (el && active === el && !e.shiftKey && !makingProject) {
        const selStart = el.selectionStart ?? el.value.length;
        const selEnd = el.selectionEnd ?? selStart;
        // The last press left its guess SELECTED after the caret. Complete
        // against the text without it — the way typing over a selection
        // works — or the leftover gets spliced in and "#prime" cycles to
        // "#pummarime".
        const value = el.value.slice(0, selStart) + el.value.slice(selEnd);
        const caretNow = selStart;
        const before = value.slice(0, caretNow);
        // Tab again on the same token steps to the next option; touching the
        // text at all starts the cycle over from the narrowed set.
        const again = rotateRef.current?.from === before;

        // A token that is already a type spelled out in full — "#task" — has
        // nothing left to complete, so Tab means "not that one, the next one"
        // and swaps it for "#habit". Only when not mid-cycle: rotating from
        // "#h" passes through "habit" on its way to "health", and stealing
        // that press would strand the rotation.
        // A bare "#" is left alone: Tab there already cycles the bar's own
        // capture type below, which is the same intent by another route.
        const bareHash = tokenAtCaret(value, caretNow)?.word === "";
        if (!again && !bareHash) {
          // Forwards only: this whole branch is behind `!e.shiftKey`, and
          // shift-Tab is already spoken for by the backwards mode cycle below.
          const cycled = cycleTypeAtCaret(value, caretNow, RESERVED_TYPE_WORDS);
          if (cycled) {
            e.preventDefault();
            setText(cycled.text);
            // Nothing to remember: the next press re-reads the token, finds
            // another type word, and steps on from there.
            rotateRef.current = null;
            selectAfterWrite(el, cycled.text, cycled.caret, cycled.caret);
            return;
          }
        }

        const done = completeOmniToken(
          value,
          caretNow,
          [...offeredTags.map((t) => t.name), ...RESERVED_WORDS],
          again ? rotateRef.current!.index + 1 : undefined,
          again ? rotateRef.current!.base : undefined,
        );
        if (done) {
          e.preventDefault();
          setText(done.text);
          // What you actually typed, as opposed to what Tab filled in.
          const typedWord = again
            ? rotateRef.current!.base
            : (tokenAtCaret(value, caretNow)?.word ?? "");
          rotateRef.current = done.exact
            ? null
            : {
                // Measured to the end of YOUR text, not the end of the
                // suggestion — that's where the caret is about to sit, and
                // it's what the next Tab compares against.
                from: done.text.slice(
                  0,
                  done.caret - (done.completion.length - typedWord.length),
                ),
                // The option this press wrote, -1 after a shared-part fill.
                index: done.index ?? -1,
                // The partial as first typed — the cycle is over that set, not
                // over whatever the last press wrote in.
                base: typedWord,
              };
          {
            if (done.exact) {
              selectAfterWrite(el, done.text, done.caret, done.caret);
              return;
            }
            // Still cycling: leave the caret after what you typed and SELECT
            // the guessed part, the way a browser address bar does. Type on
            // and the guess is replaced, so "#p" + "u" narrows to "#pu"
            // instead of turning into "#primeu" — before this you had to
            // delete the suggestion to refine it, which made Tab a dead end
            // unless it guessed right first time.
            const typedEnd =
              done.caret - (done.completion.length - typedWord.length);
            selectAfterWrite(el, done.text, typedEnd, done.caret);
          }
          return;
        }
      }

      e.preventDefault();
      // A key held since it finished a word is not asking for a switch.
      if (e.repeat) return;

      // Switching is a hold: the next kind's colour crosses the bar and it switches when the colour gets there.
      const direction = e.shiftKey ? -1 : 1;
      // The caret goes to the bar at once, so the colour crosses a bar that is awake.
      inputRef.current?.focus();
      // Kept down, the key goes on to the next kind at the same pace, so you let go on the one you want.
      const step = () => {
        const here = standRef.current;
        const kind = nextOmniKind(here.mode, here.type, direction);
        hold.begin({
          from: barAccent(here.mode, here.type, here.project),
          to: barAccent("capture", kind),
          backwards: direction === -1,
          ms: HOLD_MS,
          onFull: () => {
            standRef.current = { mode: "capture", type: kind, project: false };
            wantFocusRef.current = true;
            setMode("capture");
            setType(kind);
            // Covers the case where the cycle doesn't remount the input: the effect
            // below only runs when mode/type actually change the rendered branch.
            inputRef.current?.focus();
            setLanded((n) => n + 1);
            if (hold.down()) step();
          },
        });
      };
      step();
    };

    // Letting go, or leaving the window with the key down, calls the switch off.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Tab") hold.release();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", hold.release);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", hold.release);
    };
  }, [mode, type, offeredTags, setText, makingProject, hold]);

  useEffect(() => {
    const OMNI_CLEAR_MS = 3000;

    const onKeyDown = (e: KeyboardEvent) => {
      // The tour owns the keyboard while it's up (see lib/tutorial-lock).
      if (isTutorialActive() || !omniRef.current?.getClientRects().length) return;
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // The second Escape clears a draft only while the bar still owns it.
      if (document.querySelector('[role="dialog"]')) {
        omniEscBlurredAtRef.current = null;
        return;
      }
      const root = omniRef.current;
      if (!root) return;

      const omniFocused = root.contains(document.activeElement);

      if (omniFocused) {
        e.preventDefault();
        omniEscBlurredAtRef.current = Date.now();
        (document.activeElement as HTMLElement | null)?.blur();
        return;
      }

      const blurredAt = omniEscBlurredAtRef.current;
      if (blurredAt === null || Date.now() - blurredAt > OMNI_CLEAR_MS) return;

      e.preventDefault();
      omniEscBlurredAtRef.current = null;
      setText("");
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const root = omniRef.current;
    if (!root) return;
    const onFocusIn = () => {
      omniEscBlurredAtRef.current = null;
    };
    root.addEventListener("focusin", onFocusIn);
    return () => root.removeEventListener("focusin", onFocusIn);
  }, []);

  const parsed = parseOmni(text, tags, undefined, { dateOrder }, timeZone);

  // The area this capture will actually land in: the current life view, unless
  // typed/picked work/personal tags override it (mirrors the server's derive
  // rule, so the chip is always truthful).
  const baseArea = lifeAreaForCreate(life);
  // Preview exactly what will be stored: the view's life tags get attached
  // on create unless one was typed or picked explicitly.
  const captureArea: EntityLifeArea = taggable
    ? deriveLifeAreaFromTags(
        withLifeTags(
          [...new Set([...selectedTagIds, ...parsed.tagIds])],
          life,
          tags,
        ),
        tags,
      )
    : baseArea;
  const lifeTint = LIFE_META[captureArea];
  // The goals page hints which column you're capturing into. That column is
  // the life tag under another name, so a typed "#work" moves the hint too —
  // otherwise the bar would promise Personal and file under Work.
  const captureHint =
    type === "goal"
      ? goalCategoryForLifeArea(captureArea) === "work"
        ? "Work"
        : "Personal"
      : capture.hint;
  // Only tint when the view (or a tag) pins an area; the Both view stays neutral.
  const showLifeSignal =
    mode === "capture" && (life !== "both" || captureArea !== baseArea);

  // The Daily presets today. Other pages follow the selected date or setting.
  const defaultTaskDue =
    capture.due?.slice(0, 10) ??
    agendaDay ??
    (defaultDueToday ? iso(new Date(), timeZone) : null);

  const which = useWhichProject({
    isOn: taskNeedsProject,
    isLoose:
      taggable &&
      isTask &&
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

  // Days of work typed and no due date: it has none, unless one is picked.
  const planned = Boolean(parsed.start || parsed.end);
  const taskDue = dayToSave({
    typed: parsed.due,
    picked: pickedDue,
    planned,
    byDefault: defaultTaskDue,
  });
  const pickDay = (day: string | null) => {
    setPickedDue(tapDay(day, taskDue));
    // Left on the chip, Enter would put the day back instead of saving.
    inputRef.current?.focus();
  };

  useEffect(() => {
    if (!isTask) {
      setPickedDue(null);
      return;
    }
    if (parsed.due) {
      setPickedDue(null);
    }
  }, [isTask, parsed.due]);

  // A project's own page draws the task while it is typed. Told as one string, so the page hears of changes and not of every render.
  const drafted =
    taggable && isTask && capture.projectId && text.trim()
      ? JSON.stringify({
          projectId: capture.projectId,
          title: parsed.title,
          tagIds: [...new Set([...selectedTagIds, ...parsed.tagIds])],
          due: taskDue,
          start: parsed.start,
          end: parsed.end,
          priority: parsed.hasPriorityToken ? parsed.priority : pickedPriority,
        })
      : null;
  useEffect(() => {
    announceBarDraft(drafted && JSON.parse(drafted));
  }, [drafted]);
  useEffect(() => () => announceBarDraft(null), []);

  // "#ask" and "#plan" in the text both steer the bar to the assistant — they
  // were two doors to one room even before the modes merged.
  //
  // Not while a project is being named. Its name is taken whole, so "Q4 #ask
  // review" is a name there, not a question for the assistant.
  useEffect(() => {
    if (makingProject) return;
    if (parsed.modeToken && mode !== "assistant") setMode("assistant");
  }, [parsed.modeToken, mode, makingProject]);

  useEffect(() => {
    if (makingProject) return;
    if (parsed.typeToken && parsed.typeToken !== type) {
      setMode("capture");
      setType(parsed.typeToken);
    }
  }, [parsed.typeToken, type, makingProject]);

  // What was typed is the project's name, whole: no tags or dates are read out of it.
  const submitProject = (title: string) => {
    if (title.length > PROJECT_TITLE_MAX) {
      toast.error(`A project's name can be ${PROJECT_TITLE_MAX} characters at most.`);
      return;
    }
    startTransition(async () => {
      const res = await trySave(() =>
        createProjectAction({ title, lifeArea: baseArea }),
      );
      if (!res?.ok) return;
      if (!res.data) {
        toast.error("Could not create project");
        return;
      }
      const openIt = hrefWithLife(
        `/projects?project=${res.data.project.id}`,
        viewShowing(baseArea, life),
      );
      // On Projects the new board is what you came for. Anywhere else you
      // stay where you are, with a way over to it.
      const here = pathname === "/projects";
      toast.success(projectCreatedLine(res.data), {
        cancel: here
          ? undefined
          : { label: "SEE →", onClick: () => router.push(openIt) },
      });
      setText("");
      setAsProject(false);
      if (here) router.push(openIt);
      router.refresh();
    });
  };

  /** `picked` is the answer to "Which project?". The button pressed under the question takes the lit one. */
  const submit = (picked?: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const into = picked ?? which.answer;
    if (!into && which.ask()) return;
    if (makingProject) {
      if (!pending) submitProject(trimmed);
      return;
    }
    // Where the bar is now: a board showing the new task flies its card in from here.
    const typedAt = inputRef.current?.getBoundingClientRect() ?? null;

    if (type === "task") announceBarSent();
    // The bar is free for the next one at once. A save that fails puts this one back, ahead of what was typed since.
    setText("");
    setSelectedTagIds([]);
    setPickedDue(null);
    setPickedPriority("med");
    const putBack = () => {
      setText((since) => (since.trim() ? `${trimmed} ${since}` : trimmed));
      setSelectedTagIds(selectedTagIds);
      setPickedDue(pickedDue);
      setPickedPriority(pickedPriority);
    };

    startTransition(async () => {
      const res = await trySave(
        () =>
          createFromOmni({
            text: trimmed,
            type,
            projectId:
              type === "task" ? (into ?? capture.projectId) : undefined,
            due: type === "task" ? taskDue : undefined,
            priority: type === "task" ? pickedPriority : undefined,
            goalCategory: type === "goal" ? capture.goalCategory : undefined,
            lifeView: life,
            tagIds: taggable ? selectedTagIds : undefined,
          }),
        putBack,
      );
      if (!res?.ok) return;
      // Every copy, not the first: a capture tagged for two projects makes a
      // task in each, and the board on screen may be showing either.
      if (type === "task" && res.data) {
        for (const id of res.data.ids ?? [res.data.id]) {
          announceNewTask(id, typedAt);
        }
      }
      if (type === "note" && res.data) announceNewNote(res.data.id);
      // After the save, never before. The due is only worth learning from
      // when it came from the quick-pick: a typed "#friday" is a decision
      // about one task, not a preference.
      nudge.record("captureType", type);
      // Where the page decides the day, the one it had says nothing about what this person likes.
      if (
        type === "task" &&
        !parsed.due &&
        !planned &&
        // Taken off this one task: it says nothing about the next.
        pickedDue !== NO_DAY &&
        !capture.presetToday &&
        !capture.noDay
      ) {
        const today = iso(new Date(), timeZone);
        const tmr = new Date();
        tmr.setDate(tmr.getDate() + 1);
        nudge.record(
          "captureDue",
          classifyDue(taskDue, today, iso(tmr, timeZone)),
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
        // Drawn before the action, so the toast reads "SEE → UNDO".
        cancel: seeHref
          ? { label: "SEE →", onClick: () => router.push(seeHref) }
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
      router.refresh();
    });
  };

  // One entry point: the assistant works out whether this is a question or a
  // request. Plan and Ask were only ever a guess the user had to make first.
  // Navigate BEFORE firing the run — the user should be watching the
  // assistant think, not staring at whatever page they typed from.
  const onAiSubmit = () => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setText("");
    router.push("/assistant");
    assistant.run(trimmed);
  };

  return (
    <div
      ref={omniRef}
      className="omni-box group mb-3 shrink-0 rounded-[14px] border-2 border-ink bg-surface p-[10px_12px] transition-colors lg:mb-[18px] lg:p-[13px_16px]"
      style={
        {
          "--omni-accent": barAccent(mode, type, makingProject),
          ...(showLifeSignal && lifeTint
            ? { borderColor: lifeTint.border }
            : {}),
        } as React.CSSProperties
      }
    >
      {/* Empty on purpose: the hold Tab colour is drawn into it by hand (see OmniHold). */}
      <div ref={hold.layerRef} className="omni-hold" aria-hidden />
      {/* Its width decides the foot: under 1180 the tags take a line of their own, and both feet grow to match. */}
      <div
        className="omni-body relative z-[1] @container/omni"
        onMouseDown={(event) => {
          // Safari blurs the input without focusing the clicked button.
          // Keep the controls open while setting the date and priority.
          if (!(capture.presetToday || capture.noDay) || event.defaultPrevented || event.button !== 0) return;
          const button = (event.target as Element).closest("button");
          if (button && !button.disabled) {
            event.preventDefault();
            button.focus({ preventScroll: true });
          }
        }}
      >
        {/* Both rows of the bar are pinned, not just the foot.
              Capture puts a type chip in here and the assistant does not, and
              the chip is two pixels taller than everything beside it, so the
              bar still moved on every switch after the foot was fixed. Two
              pixels is small enough to look like a rendering fault and big
              enough to see. */}
        <div className="flex min-h-[33px] items-center gap-[11px] max-lg:flex-wrap">
          <ModeSwitch mode={mode} onChange={setMode} />
          {/* No type pill in assistant mode — the switch beside it already says
            Assistant, and there is only one kind of assistant input now. */}
          {mode === "capture" && (
            <span
              data-omni-pop
              className="shrink-0 rounded-[7px] px-[9px] py-1 font-mono text-xs font-semibold lowercase text-background transition-transform duration-200 group-focus-within:scale-[1.04]"
              style={{
                background: makingProject
                  ? "var(--projects)"
                  : TYPE_META[type].color,
              }}
            >
              {makingProject ? "project" : TYPE_META[type].label}
            </span>
          )}
          {showLifeSignal && (
            <span
              className={cn(
                "shrink-0 whitespace-nowrap rounded-[7px] border px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors",
                !lifeTint && "border-border bg-hover text-muted",
              )}
              style={
                lifeTint
                  ? {
                      borderColor: lifeTint.border,
                      background: lifeTint.bg,
                      color: lifeTint.text,
                    }
                  : undefined
              }
              title="Where this capture will land. It follows the Personal/Work view, and work/personal tags override it"
            >
              → {lifeTint?.label ?? "Both"}
            </span>
          )}
          {/* Only while a project is being named. The bar does not offer one
              by itself: a project is asked for with the New project button on
              Projects, and this chip is how to change your mind. */}
          {makingProject && (
            <button
              type="button"
              aria-pressed
              onClick={() => {
                setAsProject(false);
                inputRef.current?.focus();
              }}
              title="Back to adding a task"
              // No border colour: a bordered button is skinned as a control by the theme (white, ink).
              className="shrink-0 cursor-pointer whitespace-nowrap rounded-[7px] border border-transparent px-2 py-0.5 font-mono text-[11px] font-semibold text-background transition-colors"
              style={{ background: "var(--projects)" }}
            >
              New project →
            </button>
          )}
          {mode === "capture" && captureHint && !makingProject && (
            <span
              title={captureHint}
              className="hidden min-w-0 truncate font-mono text-[10px] text-faint transition-colors duration-200 group-focus-within:text-muted md:inline"
            >
              → {captureHint}
            </span>
          )}
          {mode === "capture" ? (
            <OmniHighlightInput
              ref={inputRef}
              aria-label="Capture"
              tags={tags}
              showTags={!makingProject}
              showPriority={taskFields}
              hintFor={hintFor}
              selectionTick={selectionTick}
              dimFrom={taskFields ? taskTitleEnd(text, parsed) : undefined}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                // Enter that confirms a word in a Japanese or Chinese keyboard is not a capture.
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder={
                makingProject
                  ? PROJECT_PLACEHOLDER
                  : capturePlaceholder(capture, type)
              }
              // Never off for a save: that drops the caret, and the whole bar flashes.
              readOnly={pending && makingProject}
              disabled={busy}
            />
          ) : (
            <input
              ref={inputRef}
              className="w-full border-none bg-transparent text-base font-medium text-ink outline-none transition-colors duration-200 placeholder:text-faint placeholder:transition-colors group-focus-within:placeholder:text-faint2"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (aiMode) {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    onAiSubmit();
                  }
                  return;
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder={
                mode === "assistant"
                  ? "Ask about your data, or describe something to change…"
                  : capturePlaceholder(capture, type)
              }
              disabled={busy}
            />
          )}
          {capture.presetToday && !aiMode && taskFields && !parsed.dateLabel && (
            <button
              type="button"
              onClick={() => pickDay(taskDue ?? defaultTaskDue)}
              className={cn(
                "shrink-0 rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold",
                taskDue
                  ? "border-transparent bg-primary/10 text-primary"
                  : "border-dashed border-faint2 text-faint",
              )}
              title={taskDue ? "Tap to save it with no day" : "Tap to put the day back"}
            >
              {!taskDue
                ? "No day"
                : taskDue === iso(new Date(), timeZone)
                  ? "Today"
                  : formatDay(taskDue, timeZone)}
            </button>
          )}
          {mode === "capture" && parsed.dateLabel && (
            <span className="shrink-0 whitespace-nowrap rounded-md bg-primary/10 px-2 py-0.5 font-mono text-[11px] text-primary">
              📅 {parsed.dateLabel}
            </span>
          )}
          <span className="hidden shrink-0 font-mono text-[10px] text-faint2 transition-all duration-200 group-focus-within:font-semibold group-focus-within:text-ink sm:inline">
            <EnterKey className="mr-1 inline-block h-3 w-3 align-[-2px]" />
            {mode === "assistant" && "send"}
          </span>
          {mode === "capture" && (
            <CreateKey
              kind={makingProject ? "project" : type}
              ready={Boolean(text.trim())}
              // Only a project keeps its words in the bar while it saves.
              busy={pending && makingProject}
              // Under the question a press would take focus from it, and the question with it.
              onMouseDown={(e) => which.asking && e.preventDefault()}
              onClick={() => {
                submit();
                if (which.asking) inputRef.current?.focus();
              }}
              disabled={pending && makingProject}
              className="h-[30px] rounded-[9px] pl-3 text-[12px]"
              {...keepFocus}
            />
          )}
        </div>
        <div className="omni-foot">
          {which.asking ? (
            <WhichProject
              which={which}
              onPick={(id) => {
                submit(id);
                which.leave();
                inputRef.current?.focus();
              }}
              onLeave={which.leave}
              onBack={() => {
                which.leave();
                inputRef.current?.focus();
              }}
              className={OMNI_FOOT}
            />
          ) : aiMode ? (
            <div className={cn(OMNI_FOOT, "items-center")}>
              <span className="shrink-0 font-mono text-[10px] text-faint2">
                A question gets an answer · a request gets a draft you can edit
              </span>
              <button
                type="button"
                onClick={onAiSubmit}
                disabled={busy}
                className="ml-auto cursor-pointer rounded-lg border-none bg-primary px-4 py-1 text-[12px] font-bold text-background disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? "Thinking…" : "Send"}
              </button>
            </div>
          ) : (
            <div
              className={cn(
                OMNI_FOOT,
                "min-w-0 flex-wrap items-center overflow-x-auto [scrollbar-width:none] lg:overflow-visible",
              )}
              {...keepFocus}
            >
              {/* Below 1280 the tags need the room more than the hint does. */}
              <span className="hidden shrink-0 font-mono text-[10px] text-faint2 xl:inline">
                HOLD TAB →
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <TypeChip
                  label="Task"
                  dot="oklch(0.64 0.18 25)"
                  accent="oklch(0.64 0.18 25)"
                  textColor={TYPE_META.task.text}
                  square
                  active={type === "task"}
                  onClick={() => setType("task")}
                />
                <TypeChip
                  label="Habit"
                  dot="oklch(0.6 0.13 155)"
                  accent="oklch(0.6 0.13 155)"
                  textColor={TYPE_META.habit.text}
                  active={type === "habit"}
                  onClick={() => setType("habit")}
                />
                <TypeChip
                  label="Goal"
                  dot="oklch(0.58 0.17 300)"
                  accent="oklch(0.58 0.17 300)"
                  textColor={TYPE_META.goal.text}
                  diamond
                  active={type === "goal"}
                  onClick={() => setType("goal")}
                />
                <TypeChip
                  label="Note"
                  dot="var(--faint)"
                  accent="var(--ink)"
                  textColor="var(--ink)"
                  square
                  active={type === "note"}
                  onClick={() => setType("note")}
                />
              </div>
              {taskFields && !parsed.due && (
                <>
                  <span className="h-3.5 w-px shrink-0 bg-border" aria-hidden />
                  <DueQuickPick
                    mode="capture"
                    value={taskDue}
                    onChange={pickDay}
                    // The day can always be taken off, so the picker must be able to show none.
                    nullable
                    clearable={planned || !defaultDueToday}
                    clearLabel="No date"
                  />
                </>
              )}
              {taskFields && !parsed.hasPriorityToken && (
                <>
                  <span className="h-3.5 w-px shrink-0 bg-border" aria-hidden />
                  <PriorityQuickPick
                    value={pickedPriority}
                    onChange={setPickedPriority}
                  />
                </>
              )}
              {/* Beside the options while the bar leaves them room, on a line of their own under them once it does not.
                  By the bar's width alone, so a typed date hiding the due chips never pulls them back up mid-sentence. */}
              {taggable && (
                <div className="flex min-w-0 flex-1 items-center gap-2 @max-[1180px]/omni:order-last @max-[1180px]/omni:min-h-[39px] @max-[1180px]/omni:basis-full @max-[1180px]/omni:border-t @max-[1180px]/omni:border-border2 @max-[1180px]/omni:pt-2">
                  <span
                    className="h-3.5 w-px shrink-0 bg-border @max-[1180px]/omni:hidden"
                    aria-hidden
                  />
                  <TagQuickPick
                    tags={offeredTags}
                    tasks={tasks}
                    notes={notes}
                    selectedTagIds={selectedTagIds}
                    onToggle={toggleTag}
                    showLabel={false}
                  />
                  <SelectedTagsTray
                    selectedTagIds={selectedTagIds}
                    allTags={tags}
                    onRemove={removeTag}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {/* Below the bar, not over it: the capture stays usable while this
          sits there, and any click elsewhere dismisses it for good. */}
      <NudgeOffer
        offer={nudge.offer}
        onAnswer={nudge.answer}
        className="mt-2"
      />
    </div>
  );
}

function ModeSwitch({
  mode,
  onChange,
}: {
  mode: OmniMode;
  onChange: (mode: OmniMode) => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-0.5 rounded-[9px] border border-border bg-surface2 p-0.5">
      <button
        type="button"
        onClick={() => onChange("capture")}
        aria-pressed={mode === "capture"}
        className={cn(
          "flex items-center gap-1 rounded-[7px] px-2 py-1 text-[11px] font-semibold transition-all",
          mode === "capture"
            ? "bg-surface text-ink shadow-[1px_1px_0_var(--shadow)]"
            : "text-faint hover:text-muted",
        )}
      >
        <Pencil className="h-3 w-3" />
        Capture
      </button>
      <button
        type="button"
        onClick={() => onChange("assistant")}
        aria-pressed={mode === "assistant"}
        className={cn(
          "flex items-center gap-1 rounded-[7px] px-2 py-1 text-[11px] font-semibold transition-all",
          mode === "assistant"
            ? "bg-primary text-background shadow-[1px_1px_0_var(--shadow)]"
            : "text-faint hover:text-muted",
        )}
      >
        <Sparkles className="h-3 w-3" />
        Assistant
      </button>
    </div>
  );
}

function TypeChip({
  label,
  dot,
  accent,
  textColor,
  square,
  diamond,
  active,
  onClick,
}: {
  label: string;
  dot: string;
  accent: string;
  textColor: string;
  square?: boolean;
  diamond?: boolean;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        // Constant border width. The active chip used to go 1px -> 2px,
        // which is a layout change: the chip grew, its neighbours shuffled a
        // pixel and the row flickered on every pick. The heavier edge is an
        // inset shadow now, which paints inside the box and moves nothing.
        "flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] transition-[color,background-color,border-color,box-shadow,opacity] duration-150",
        active
          ? "animate-chip-pick font-bold"
          : "border-border bg-surface font-medium text-muted opacity-75 hover:border-faint hover:opacity-100",
      )}
      style={
        active
          ? {
              borderColor: accent,
              background: accent.includes("oklch")
                ? accent.replace(")", " / 0.28)")
                : "var(--hover)",
              color: textColor,
              boxShadow: `inset 0 0 0 1px ${accent}, 2px 2px 0 var(--shadow)`,
            }
          : undefined
      }
    >
      <span
        className={cn(
          "h-[6px] w-[6px]",
          square && "rounded-[2px]",
          !square && !diamond && "rounded-full",
          diamond && "rotate-45",
        )}
        style={{ background: dot }}
      />
      {label}
    </button>
  );
}
