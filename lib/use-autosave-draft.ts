"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  committedRequired,
  draftFrom,
  fromServer,
  landed,
  nameRefused,
  reverted,
  send,
  sendFailed,
  typed,
  type DraftState,
} from "@/lib/draft-state";
import { caretAfter } from "@/lib/merge-text";
import { trySave } from "@/lib/try-save";

type Save = (
  entityKey: string,
  value: string,
  /** What the words were written over, for a text other people write in too. */
  over: string[],
) => void | Promise<{ ok: boolean; error?: string } | void>;

/** The caret of the box showing this text, when it is the one being written in. */
function caretIn(text: string) {
  const el = document.activeElement;
  if (
    !(el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) ||
    el.value !== text ||
    el.selectionStart === null ||
    el.selectionEnd === null
  ) {
    return null;
  }
  return { el, start: el.selectionStart, end: el.selectionEnd };
}

/**
 * A text field that saves only what you typed, and never loses it.
 *
 * Debounced saves alone are a data-loss trap: the timer lives in an effect, so
 * closing the editor (or switching to another record) cancels it and the text
 * goes with it. This commits what was typed:
 *   • after `delay` ms of no typing (never, when `delay` is null),
 *   • on blur (via the returned `flush`),
 *   • when the record changes or the component unmounts.
 *
 * Nothing but typing can make it save, so an open panel can't write its old copy
 * over newer text. The server's value shows as soon as it changes, unless
 * unsaved typing is in the box. The rules are in lib/draft-state.ts.
 *
 * `required` is for titles: a blank box is never sent and goes back to what is
 * stored when you leave it. A name the server refuses stays in the box and is
 * not sent again until it is changed.
 *
 * Returns [draft, setDraft, flush, cancel].
 */
export function useAutosaveDraft(
  serverValue: string,
  entityKey: string,
  save: Save,
  {
    delay = 500,
    required = false,
  }: { delay?: number | null; required?: boolean } = {},
): [string, (value: string) => void, () => void, () => void] {
  const [shown, setShown] = useState(serverValue);
  const stateRef = useRef(draftFrom(serverValue));
  // Moves on only after the outgoing record's flush, so that text goes to the record it was typed into.
  const keyRef = useRef(entityKey);
  const timerRef = useRef<number | undefined>(undefined);

  // Keep the latest save fn without restarting anything (callers usually pass an inline closure).
  const saveRef = useRef(save);
  saveRef.current = save;

  // A new text put in the box by React sends the caret to its end, so it is put back beside the words it was beside.
  const caretRef = useRef<ReturnType<typeof caretIn>>(null);
  const apply = useCallback((next: DraftState) => {
    const before = stateRef.current.shown;
    // Typing is already in the box here, so this finds one only when the text changes under the caret.
    const caret = next.shown === before ? null : caretIn(before);
    if (caret) {
      caretRef.current = {
        el: caret.el,
        start: caretAfter(before, next.shown, caret.start),
        end: caretAfter(before, next.shown, caret.end),
      };
    }
    stateRef.current = next;
    setShown(next.shown);
  }, []);
  useLayoutEffect(() => {
    const caret = caretRef.current;
    caretRef.current = null;
    if (caret && caret.el.value === shown) {
      caret.el.setSelectionRange(caret.start, caret.end);
    }
  }, [shown]);

  const sendNow = useCallback(() => {
    if (required && !stateRef.current.shown.trim()) return;
    const out = send(stateRef.current);
    if (!out) return;
    stateRef.current = out.state;
    const key = keyRef.current;
    void trySave(
      () => saveRef.current(key, out.value, out.over),
      (why) => {
        if (keyRef.current !== key) return;
        const failed = required && why === "refused" ? nameRefused : sendFailed;
        apply(failed(stateRef.current, out.value));
      },
    ).then((res) => {
      if (res !== null && keyRef.current === key) {
        stateRef.current = landed(stateRef.current, out.value);
      }
    });
  }, [apply, required]);

  const flush = useCallback(() => {
    window.clearTimeout(timerRef.current);
    if (required) apply(committedRequired(stateRef.current));
    sendNow();
  }, [apply, required, sendNow]);

  const setDraft = useCallback(
    (value: string) => {
      window.clearTimeout(timerRef.current);
      apply(typed(stateRef.current, value));
      if (delay !== null && stateRef.current.unsaved) {
        timerRef.current = window.setTimeout(sendNow, delay);
      }
    },
    [apply, delay, sendNow],
  );

  const cancel = useCallback(() => {
    window.clearTimeout(timerRef.current);
    apply(reverted(stateRef.current));
  }, [apply]);

  useEffect(() => {
    if (keyRef.current === entityKey) {
      apply(fromServer(stateRef.current, serverValue));
      return;
    }
    keyRef.current = entityKey;
    apply(draftFrom(serverValue));
  }, [serverValue, entityKey, apply]);

  // Runs on unmount AND before entityKey changes: commits the outgoing edit.
  useEffect(() => {
    return () => {
      flush();
    };
  }, [entityKey, flush]);

  return [shown, setDraft, flush, cancel];
}
