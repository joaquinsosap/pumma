"use client";

import { useState, useTransition } from "react";
import { X } from "@/components/icons";
import { setHiddenMeetingWordsAction } from "@/lib/actions/settings";
import {
  MAX_MEETING_WORDS,
  MAX_MEETING_WORD_LENGTH,
  normalizeMeetingWords,
} from "@/lib/meeting-words";
import { trySave } from "@/lib/try-save";

/**
 * Settings, Calendars: the words that hide a linked calendar's meeting.
 *
 * Each change saves the whole list at once and shows it straight away; a save
 * that fails puts the list back as it was.
 */
export function MeetingWordsField({ initial }: { initial: string[] }) {
  const [words, setWords] = useState(initial);
  const [draft, setDraft] = useState("");
  const [, start] = useTransition();
  const full = words.length >= MAX_MEETING_WORDS;

  const save = (next: string[]) => {
    const before = words;
    setWords(normalizeMeetingWords(next));
    start(async () => {
      const res = await trySave(
        () => setHiddenMeetingWordsAction(next),
        () => setWords(before),
      );
      if (res?.ok && res.data) setWords(res.data);
    });
  };

  const add = () => {
    const word = draft.trim();
    if (!word) return;
    setDraft("");
    // The same word in another case is already there: nothing to save.
    if (normalizeMeetingWords([...words, word]).length === words.length) return;
    save([...words, word]);
  };

  return (
    <div className="max-w-2xl pt-3">
      <div className="text-sm text-ink">Hide meetings whose title has</div>
      <p className="mt-0.5 text-[12px] leading-snug text-faint">
        From your linked calendars, everywhere they show: Home, Calendar,
        reminders and apps connected through MCP. Your own meetings stay.
        Cancelled ones already drop out.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {words.map((w) => (
          <span
            key={w}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-surface2 py-0.5 pl-2 pr-1 font-mono text-[11px] text-ink"
          >
            {w}
            <button
              type="button"
              aria-label={`Stop hiding meetings with ${w}`}
              onClick={() => save(words.filter((x) => x !== w))}
              className="flex h-4 w-4 items-center justify-center rounded text-faint transition-colors hover:bg-hover hover:text-ink"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          onBlur={add}
          disabled={full}
          maxLength={MAX_MEETING_WORD_LENGTH}
          placeholder={full ? `${MAX_MEETING_WORDS} words, the most` : "Add a word, like Lunch"}
          aria-label="Add a word that hides a meeting"
          spellCheck={false}
          autoComplete="off"
          className="min-w-[160px] flex-1 rounded-md border border-dashed border-border bg-transparent px-2 py-1 font-mono text-[11px] text-ink outline-none placeholder:text-faint2 focus:border-faint disabled:opacity-50"
        />
      </div>
    </div>
  );
}
