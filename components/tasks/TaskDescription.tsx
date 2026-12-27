"use client";

import {
  createContext,
  useCallback,
  useContext,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { Maximize2 } from "@/components/icons";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { Task } from "@/lib/schemas";
import { useAutosaveDraft } from "@/lib/use-autosave-draft";
import { cn } from "@/lib/utils";

type Draft = {
  value: string;
  set: (value: string) => void;
  flush: () => void;
  /** The same text in a wide editor, for when the panel is too narrow to write in. */
  wideOpen: boolean;
  setWideOpen: (open: boolean) => void;
};

const DescriptionContext = createContext<Draft | null>(null);

/**
 * Holds the half-typed description of a task, above the panel and the window
 * that show it, so it crosses from one to the other. It is apart from the
 * panel because a key pressed in it redraws only what reads it: with the text
 * in the panel itself, each letter redrew every date, project and tag there.
 */
export function DescriptionDraft({
  task,
  save,
  flushRef,
  children,
}: {
  task: Task;
  save: Parameters<typeof useAutosaveDraft>[2];
  /** Saves what is typed now, for a panel about to close. */
  flushRef: Ref<() => void>;
  children: ReactNode;
}) {
  // Autosaves, and survives closing the panel / switching tasks mid-sentence.
  const [value, set, flush] = useAutosaveDraft(task.description, task.id, save);
  const [wideOpen, setWideOpen] = useState(false);
  useImperativeHandle(flushRef, () => flush, [flush]);
  const draft = useMemo(
    () => ({ value, set, flush, wideOpen, setWideOpen }),
    [value, set, flush, wideOpen],
  );
  return (
    <DescriptionContext.Provider value={draft}>
      {children}
    </DescriptionContext.Provider>
  );
}

/** Browsers that size a box to its words by themselves. The others get `fitToWords`. */
const sizesItself = () =>
  typeof CSS !== "undefined" && CSS.supports("field-sizing", "content");

/** The box grows with what is written in it, up to most of the screen, so a
 *  long description is read and edited without a four-line window onto it. */
function fitToWords(el: HTMLTextAreaElement) {
  const frame = el.parentElement;
  if (!frame) return;
  // The frame holds its room while the box is measured small, or the panel's scroll is cut short and jumps.
  frame.style.minHeight = `${frame.offsetHeight}px`;
  el.style.height = "auto";
  const edges = el.offsetHeight - el.clientHeight;
  const most = Math.round(window.innerHeight * 0.6);
  el.style.height = `${Math.min(el.scrollHeight + edges, most)}px`;
  frame.style.minHeight = "";
}

export function DescriptionBox({ title, wide }: { title: string; wide: boolean }) {
  const { value, set, flush, wideOpen, setWideOpen } =
    useContext(DescriptionContext)!;

  const boxRef = useRef<HTMLTextAreaElement>(null);
  const holdBox = useCallback((el: HTMLTextAreaElement | null) => {
    boxRef.current = el;
    if (el && !sizesItself()) fitToWords(el);
  }, []);
  useLayoutEffect(() => {
    if (boxRef.current && !sizesItself()) fitToWords(boxRef.current);
  }, [value]);

  return (
    <>
      <div className="relative">
        <textarea
          ref={holdBox}
          value={value}
          onChange={(e) => set(e.target.value)}
          onBlur={flush}
          placeholder="Add notes, context, links…"
          rows={wide ? 12 : 4}
          className={cn(
            "block max-h-[60vh] w-full resize-none overflow-y-auto rounded-lg border border-border bg-surface2/50 py-2.5 pl-3 pr-9 text-[14px] leading-relaxed text-ink outline-none transition-colors [field-sizing:content] placeholder:text-faint2 focus:border-faint",
            // As many lines as `rows`, which a box that sizes itself does not read.
            wide ? "min-h-[295px]" : "min-h-[113px]",
          )}
        />
        <button
          type="button"
          onClick={() => setWideOpen(true)}
          title="Open wide"
          aria-label="Open the description in a wide editor"
          className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-md border border-border bg-surface text-faint transition-colors hover:border-faint hover:text-ink"
        >
          <Maximize2 className="h-3 w-3" strokeWidth={2.4} />
        </button>
      </div>
      <Dialog
        open={wideOpen}
        onOpenChange={(open) => {
          // Leaving the wide editor is a commit, the same as leaving the box.
          if (!open) flush();
          setWideOpen(open);
        }}
      >
        {/* Portaled out of the page, but React still hands its touches up
            to whatever rendered it. On a phone that is the bottom sheet,
            which reads a downward swipe as "close me": scrolling the text
            would shut the panel under the editor. */}
        <DialogContent
          className="flex h-[min(80dvh,720px)] max-w-3xl flex-col gap-3 p-5"
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          <DialogTitle className="pr-8 text-[15px] font-bold leading-snug">
            {title}
          </DialogTitle>
          <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2">
            Description
          </div>
          <textarea
            autoFocus
            // Opens ready to carry on writing, not at the first character.
            onFocus={(e) => {
              const end = e.currentTarget.value.length;
              e.currentTarget.setSelectionRange(end, end);
            }}
            value={value}
            onChange={(e) => set(e.target.value)}
            onBlur={flush}
            placeholder="Add notes, context, links…"
            className="min-h-0 w-full flex-1 resize-none rounded-lg border border-border bg-surface2/50 px-4 py-3 text-[14.5px] leading-relaxed text-ink outline-none transition-colors placeholder:text-faint2 focus:border-faint"
          />
          <div className="font-mono text-[10px] text-faint2">autosaves</div>
        </DialogContent>
      </Dialog>
    </>
  );
}
