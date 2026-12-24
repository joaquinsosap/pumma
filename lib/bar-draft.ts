// The task being typed in the capture bar, for a page that draws it before it exists.
//
// Like lib/new-task-arrival.ts: the bar and the page share no parent worth
// threading a prop through. The bar says what it reads, and says when it was
// sent; the card of what was sent then waits for the real one.

import type { TaskPriority } from "@/lib/types";

export type BarDraft = {
  projectId: string;
  title: string;
  tagIds: string[];
  due: string | null;
  start?: string | null;
  end?: string | null;
  priority: TaskPriority;
};

type Hear = {
  onDraft: (draft: BarDraft | null) => void;
  onSent: () => void;
};

const listeners = new Set<Hear>();
let latest: BarDraft | null = null;

export function announceBarDraft(draft: BarDraft | null): void {
  latest = draft;
  for (const { onDraft } of listeners) onDraft(draft);
}

/** Enter was pressed: the bar empties, and the task is on its way. */
export function announceBarSent(): void {
  for (const { onSent } of listeners) onSent();
}

/** Called with what is in the bar already, and then with every change. */
export function onBarDraft(hear: Hear): () => void {
  listeners.add(hear);
  hear.onDraft(latest);
  return () => {
    listeners.delete(hear);
  };
}
