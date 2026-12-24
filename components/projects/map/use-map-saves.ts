"use client";

import { useOptimistic, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { useSendToJira } from "@/components/tasks/JiraLinkProvider";
import {
  saveCardsAction,
  setProjectCategoriesAction,
  setProjectLayoutAction,
} from "@/lib/actions/project-map";
import { joinTagsAction } from "@/lib/actions/tags";
import { withChanges, type CardChange } from "@/lib/project-map";
import type { ProjectCategory, Task } from "@/lib/schemas";
import { tryAsk, trySave } from "@/lib/try-save";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { NEW_TAG_COLOR, newTagKey } from "./engine/stage";
import type { MapData, Save } from "./engine/types";

/** What was done, and what there was before: cards that moved, or tags sorted another way. */
type Step =
  | Pick<Save, "cards" | "back">
  | { sorted: ProjectCategory[]; before: ProjectCategory[] };

/** As many as anybody goes back by hand. */
const UNDO_MAX = 40;
/** One message at a time: the next move's takes its place. */
const TOAST = "map-moved";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * What the project's page shows, and every save it makes.
 *
 * A move shows at once and is saved behind; one that is refused goes back by
 * itself, because what shows is the server's own list with the moves still on
 * their way laid over it.
 */
export function useMapSaves(base: MapData, tasks: Task[]) {
  const [shown, change] = useOptimistic(
    base,
    (data: MapData, make: (data: MapData) => MapData) => make(data),
  );
  const [, start] = useTransition();
  const sendToJira = useSendToJira();
  const confirm = useConfirm();
  const { projectId } = base;

  const steps = useRef<Step[]>([]);
  const [undos, setUndos] = useState(0);
  const keep = (next: Step[]) => {
    steps.current = next.slice(-UNDO_MAX);
    setUndos(steps.current.length);
  };
  const forget = (step: Step) => keep(steps.current.filter((s) => s !== step));

  /** Tags being made, by the name they stand under until they have an id. */
  const making = useRef(new Map<string, Promise<string | null>>());
  /** The same tags by their ids. One that could not be made is left out. */
  const real = async (keys: string[]) => {
    const ids = await Promise.all(
      keys.map((key) => making.current.get(key) ?? key),
    );
    return ids.filter((id): id is string => id !== null);
  };
  const realCards = (cards: CardChange[]) =>
    Promise.all(
      cards.map(async (card) =>
        card.labels ? { ...card, labels: await real(card.labels) } : card,
      ),
    );

  const send = ({ cards, newTag }: Save, onFail: () => void) => {
    start(async () => {
      const key = newTag && newTagKey(newTag);
      let made: (id: string | null) => void = () => {};
      if (key) {
        making.current.set(key, new Promise((resolve) => (made = resolve)));
      }
      change((data) => ({
        ...data,
        tasks: withChanges(data.tasks, cards),
        tags: key
          ? [...data.tags, { id: key, name: newTag, color: NEW_TAG_COLOR }]
          : data.tags,
      }));
      // The server makes the tag and puts them in it, so they go without the name it had here.
      const list = key
        ? cards.map(({ id }) => ({ id }))
        : await realCards(cards);
      const res = await trySave(
        () => saveCardsAction({ projectId, cards: list, newTag }),
        onFail,
      );
      made((res?.ok && res.data?.tagId) || null);
      if (!res?.ok) return;
      if (res.data?.why) toast(res.data.why);
      for (const { id, status } of cards) {
        const task = status && tasks.find((t) => t.id === id);
        if (task) void sendToJira(task, status);
      }
    });
  };

  const sendSorted = (categories: ProjectCategory[], onFail: () => void) => {
    start(async () => {
      change((data) => ({ ...data, categories }));
      const list = await Promise.all(
        categories.map(async (c) => ({ ...c, tagIds: await real(c.tagIds) })),
      );
      await trySave(
        () => setProjectCategoriesAction({ projectId, categories: list }),
        onFail,
      );
    });
  };

  const takeBack = (step: Step) => {
    forget(step);
    toast.dismiss(TOAST);
    if ("sorted" in step) sendSorted(step.before, () => {});
    else send({ cards: step.back, back: step.cards, said: null }, () => {});
  };

  /** Can be taken back from now on. Answers what to do when the save is refused. */
  const did = (step: Step, said: string | null) => {
    keep([...steps.current, step]);
    if (said) {
      toast(said, {
        id: TOAST,
        action: { label: "UNDO", onClick: () => takeBack(step) },
      });
    }
    return () => {
      forget(step);
      toast.dismiss(TOAST);
    };
  };

  return {
    shown,
    undos,

    save(next: Save) {
      const { cards, back, said } = next;
      send(next, did({ cards, back }, said));
    },

    sort(
      sorted: ProjectCategory[],
      before: ProjectCategory[],
      said: string | null,
    ) {
      sendSorted(sorted, did({ sorted, before }, said));
    },

    undo() {
      const step = steps.current.at(-1);
      if (step) takeBack(step);
    },

    arrange(layout: MapData["layout"]) {
      start(async () => {
        change((data) => ({ ...data, layout }));
        const order = await real(layout.order);
        const folded = await Promise.all(
          layout.folded.map(async (id) => {
            const tag =
              id.startsWith("tag:") && making.current.get(id.slice(4));
            return tag ? `tag:${await tag}` : id;
          }),
        );
        await trySave(() =>
          setProjectLayoutAction({ projectId, order, folded }),
        );
      });
    },

    /** It reaches every place the tag is used in and can't be taken back, so it asks first. */
    async join(fromKey: string, intoKey: string) {
      const [from, into] = await real([fromKey, intoKey]);
      if (!from || !into) return;
      const res = await tryAsk(() => joinTagsAction({ from, into }));
      if (!res) return;
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const asked = res.data;
      if (asked?.status !== "needs-confirm") return;
      const where =
        asked.projects > 1 ? ` in ${plural(asked.projects, "project")}` : "";
      const moves = [
        plural(asked.tasks, "task") + where,
        asked.notes ? plural(asked.notes, "note") : "",
        asked.goals ? plural(asked.goals, "goal") : "",
      ].filter(Boolean);
      const yes = await confirm({
        title: `Join "${asked.from}" into "${asked.into}"?`,
        description: `${moves.join(", ")} will have "${asked.into}" instead, and "${asked.from}" is deleted. This can't be undone.`,
        confirmLabel: "Join them",
      });
      if (!yes) return;
      // Going back past this would ask for a tag that is gone.
      keep([]);
      start(async () => {
        change((data) => ({
          ...data,
          tags: data.tags.filter((t) => t.id !== from),
          tasks: data.tasks.map((t) =>
            t.labels.includes(from)
              ? {
                  ...t,
                  labels: [
                    ...new Set(t.labels.map((id) => (id === from ? into : id))),
                  ],
                }
              : t,
          ),
        }));
        const done = await trySave(() =>
          joinTagsAction({ from, into, confirm: true }),
        );
        if (done?.ok) toast(`"${asked.from}" joined "${asked.into}"`);
      });
    },
  };
}
