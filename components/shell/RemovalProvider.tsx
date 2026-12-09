"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useOptimistic,
  useRef,
  useTransition,
} from "react";
import { trySave } from "@/lib/try-save";

type SaveResult = { ok: boolean; error?: string };

type Remove = <R extends SaveResult>(
  keys: string | string[],
  save: () => Promise<R>,
  after?: (res: Extract<R, { ok: true }>) => void,
) => void;

type Removal = {
  /** What a delete has taken off the screen while its save runs. */
  gone: ReadonlySet<string>;
  /**
   * Takes the keys off the screen now and runs the save. They come back if the
   * server says no or no answer comes ("Could not save", from trySave). On
   * success the server's next copy, which no longer has them, takes over in
   * the same draw, so nothing flashes back. `after` runs on success only.
   */
  remove: Remove;
};

/** One spelling per kind of thing, so the list that hides it and the button that deletes it agree. */
export const removalKey = {
  task: (id: string) => `task:${id}`,
  note: (id: string) => `note:${id}`,
  /** With a date, that one day of a repeating meeting; without, every day of it. */
  meeting: (id: string, date?: string) =>
    date ? `meeting:${id}@${date}` : `meeting:${id}`,
  habit: (id: string) => `habit:${id}`,
  goal: (id: string) => `goal:${id}`,
  project: (id: string) => `project:${id}`,
  tag: (id: string) => `tag:${id}`,
  folder: (name: string) => `folder:${name}`,
};

/** Whether a meeting is off the screen on that day: that day was deleted, or all of it was. */
export function meetingGone(
  set: ReadonlySet<string>,
  id: string,
  date: string,
): boolean {
  return (
    set.has(removalKey.meeting(id)) || set.has(removalKey.meeting(id, date))
  );
}

const NONE: ReadonlySet<string> = new Set();

/** A second delete this soon is the same double click, landing on the next thing that slid under the pointer. */
const DOUBLE_CLICK_MS = 500;

// Outside the provider nothing hides early, and the save still runs guarded.
const RemovalContext = createContext<Removal>({
  gone: NONE,
  remove: (_keys, save, after) => {
    void trySave(save).then((res) => {
      if (res?.ok)
        after?.(res as Extract<NonNullable<typeof res>, { ok: true }>);
    });
  },
});

/** A delete takes its thing off the screen on the click, not when the server's answer and the new page arrive. */
export function RemovalProvider({ children }: { children: React.ReactNode }) {
  const [, startTransition] = useTransition();
  const [hidden, hide] = useOptimistic(
    NONE,
    (set: ReadonlySet<string>, keys: string[]) => new Set([...set, ...keys]),
  );

  const lastAt = useRef(-Infinity);
  const remove = useCallback<Remove>(
    (keys, save, after) => {
      const now = performance.now();
      if (now - lastAt.current < DOUBLE_CLICK_MS) return;
      lastAt.current = now;
      startTransition(async () => {
        hide(typeof keys === "string" ? [keys] : keys);
        const res = await trySave(save);
        // A yes narrows to the success shape; the cast only tells the type so.
        if (res?.ok)
          after?.(res as Extract<NonNullable<typeof res>, { ok: true }>);
      });
    },
    [hide],
  );

  const value = useMemo(() => ({ gone: hidden, remove }), [hidden, remove]);
  return (
    <RemovalContext.Provider value={value}>{children}</RemovalContext.Provider>
  );
}

export const useRemoval = () => useContext(RemovalContext);
