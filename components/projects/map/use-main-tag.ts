"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { mainTags, withHidden } from "@/lib/project-map";
import type { MapData, MapTag, Save } from "./engine/types";

const KEY = "pumma:project-main";
/** Shows them all. */
const ALL = "all";

/** What was looked at last on this device, by project. */
function read(): Record<string, string> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return kept && typeof kept === "object"
      ? (kept as Record<string, string>)
      : {};
  } catch {
    // No storage, or not ours: as on a first visit.
    return {};
  }
}

/**
 * The main tag that is on, and the project with only its tasks. On a first
 * visit it is the first one: a project with a "v1" opens on what v1 needs.
 */
export function useMainTag(all: MapData, save: (next: Save) => void) {
  const { projectId, tasks, tags, layout } = all;
  const [kept, setKept] = useState<string>();
  useEffect(() => setKept(read()[projectId]), [projectId]);

  const main = useMemo<MapTag[]>(() => {
    const cards = tasks.map(({ labels, rest, status }) => ({
      labels: [...labels, ...rest],
      status,
    }));
    const ids = mainTags(tags, cards, layout.main);
    return ids.map((id) => tags.find((t) => t.id === id)!);
  }, [tasks, tags, layout.main]);
  const mainId =
    kept === ALL
      ? null
      : (main.find((t) => t.id === kept) ?? main[0])?.id ?? null;

  const shown = useMemo<MapData>(
    () =>
      mainId
        ? {
            ...all,
            tasks: tasks.filter(
              (t) => t.rest.includes(mainId) || t.labels.includes(mainId),
            ),
          }
        : all,
    [all, tasks, mainId],
  );

  const setMain = (id: string) => {
    setKept(id);
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...read(), [projectId]: id }));
    } catch {
      // Not remembered, still so for this visit.
    }
  };

  // A task typed while one main tag is on belongs to it, or it would be gone as it lands.
  const fresh = useRef(new Set<string>());
  const filed = useCallback((id: string) => void fresh.current.add(id), []);
  useEffect(() => {
    for (const id of fresh.current) {
      const task = tasks.find((t) => t.id === id);
      if (!task) continue;
      fresh.current.delete(id);
      const own = [...task.labels, ...task.rest];
      if (!mainId || own.includes(mainId)) continue;
      const other = main.find((t) => own.includes(t.id));
      if (other) {
        toast(`It is in ${other.name}`);
        continue;
      }
      if (task.refused) continue;
      const { labels, rest } = task;
      save({
        cards: [{ id, labels, rest: [...rest, mainId] }],
        back: [{ id, labels, rest }],
        said: null,
      });
    }
  }, [tasks, mainId, main, save]);

  /** A link to a task that doesn't show now stays when the others change. */
  const keepHidden = (next: Save): Save => {
    const here = new Set(shown.tasks.map((t) => t.id));
    return { ...next, cards: withHidden(next.cards, tasks, here) };
  };

  return { shown, main, mainId, setMain, filed, keepHidden };
}
