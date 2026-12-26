"use client";

import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { pressImprovement } from "@/lib/actions/improvements";
import {
  asSeen,
  backTo,
  pressed,
  type Press,
} from "@/lib/improvements/rules";
import { pressSaid } from "@/lib/improvements/said";
import type { ImprovementsData } from "@/lib/improvements/view";
import type { Improvement } from "@/lib/schemas/improvement";
import { trySave } from "@/lib/try-save";

const NONE: Improvement[] = [];

/** The improvements on the screen. A press shows at once and is saved on its own, so there is nothing to send at the end. */
export function useImprovements(stored: ImprovementsData | null) {
  const [items, change] = useOptimistic(
    stored?.items ?? NONE,
    (list, edit: (i: Improvement) => Improvement) => list.map(edit),
  );
  const [, start] = useTransition();

  const press = (i: Improvement, how: Press, isBack = false) => {
    const now = new Date().toISOString();
    start(async () => {
      change((shown) => {
        if (shown.id !== i.id) return shown;
        const next = pressed(shown, how, now);
        return typeof next === "string" ? shown : next;
      });
      const res = await trySave(() =>
        pressImprovement({ id: i.id, seen: asSeen(i), press: how }),
      );
      if (!res?.ok || isBack) return;
      toast.success(pressSaid(i, how), {
        action: { label: "UNDO", onClick: () => press(i, backTo(i), true) },
      });
    });
  };

  return { items, press };
}

export type ImprovementsState = ReturnType<typeof useImprovements>;
