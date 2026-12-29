"use client";

import { useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  answerReviewRows,
  applyReview,
  gatherSmall,
  linkReviewRow,
  writeReviewWork,
} from "@/lib/actions/daily-review";
import { oid } from "@/lib/date";
import type { Answer } from "@/lib/daily-review/answer";
import { applied } from "@/lib/daily-review/said";
import { isOwn, withPressed, withoutRow } from "@/lib/daily-review/screen";
import type { ReviewView, ViewRow } from "@/lib/daily-review/view";
import type { LifeView } from "@/lib/types";
import { trySave } from "@/lib/try-save";

type Work = {
  title: string;
  projectId: string | null;
  tagIds: string[];
  pick?: "add_done" | "add_open";
};

/**
 * The review on the screen and what can be done to it. Every answer is saved
 * the moment it is given, as a draft: it is there after a reload and on another
 * device, and no task changes until `apply`.
 */
export function useReview(stored: ReviewView | null, life: LifeView) {
  const [view, change] = useOptimistic(
    stored,
    (v, edit: (v: ReviewView) => ReviewView) => v && edit(v),
  );
  const [, start] = useTransition();
  const [said, say] = useState<{
    date: string;
    text: string;
    well: boolean;
  } | null>(null);
  const date = stored?.date ?? "";

  /** Saves a piece of work in the person's own words. `id` is the row it is about, or a new one. */
  const write = async (id: string, work: Work): Promise<boolean> => {
    say(null);
    const stamp = oid();
    return Boolean(
      await trySave(() => writeReviewWork({ date, id, stamp, ...work })),
    );
  };
  const link = async (id: string, taskId: string) => {
    say(null);
    const stamp = oid();
    return trySave(() => linkReviewRow({ date, id, stamp, taskId }));
  };

  /** Saves answers, as drafts: one, or all the clear ones in one press. */
  const answer = (answers: { row: ViewRow; answer: Answer }[]) => {
    const sent = answers.map(({ row, answer }) => ({
      row,
      said: { id: row.id, stamp: oid(), ...answer },
    }));
    say(null);
    start(async () => {
      change((v) =>
        sent.reduce(
          (v, { row, said: { id, stamp, ...answer } }) =>
            isOwn(row) && answer.pick === "skip"
              ? withoutRow(id)(v)
              : withPressed(id, answer, stamp)(v),
          v,
        ),
      );
      await trySave(() =>
        answerReviewRows({ date, rows: sent.map((s) => s.said) }),
      );
    });
  };

  return {
    view,
    /** What Apply answered, until the next change. */
    said: said?.date === date ? said : null,

    answer: (row: ViewRow, next: Answer) => answer([{ row, answer: next }]),
    answerAll: answer,
    write,
    /** The same for a box that saves what is typed in it, which shows a refusal itself. */
    rewrite: (row: ViewRow, work: Work) => {
      say(null);
      return writeReviewWork({ date, id: row.id, stamp: oid(), ...work });
    },

    /** Puts the small things on one line, ready to be applied. */
    async gather(): Promise<boolean> {
      say(null);
      return Boolean(
        await trySave(() =>
          gatherSmall({ date, id: `m:${oid()}`, stamp: oid() }),
        ),
      );
    },

    /** Puts a task on a piece of work. When that task has a line already this one joins it and leaves the page, so there is a way back. */
    async link(row: ViewRow, taskId: string): Promise<boolean> {
      const res = await link(row.id, taskId);
      if (res?.ok && res.data?.joined) {
        const { work: title, projectId, tagIds } = row;
        toast.success(
          "That task is in this review already, so it’s asked about once.",
          {
            action: {
              label: "UNDO",
              onClick: () =>
                void (row.taskId
                  ? link(row.id, row.taskId)
                  : write(row.id, { title, projectId, tagIds })),
            },
          },
        );
      }
      return res !== null;
    },

    /** Makes the changes for these rows as they were shown. Pressing it again after a lost answer makes nothing twice. */
    async apply(rows: ViewRow[]): Promise<boolean> {
      const res = await trySave(() =>
        applyReview({
          date,
          today: stored?.today ?? "",
          life,
          rows: rows.map(({ id, stamp }) => ({ id, stamp })),
        }),
      );
      if (!res?.ok || !res.data) return false;
      say({ date, ...applied(res.data) });
      return true;
    },
  };
}

export type ReviewState = ReturnType<typeof useReview>;
