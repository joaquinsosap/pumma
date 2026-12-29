"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useQueryState } from "nuqs";
import { useShellLists } from "@/components/find/QuickFind";
import { TaskDetailPanel } from "@/components/tasks/TaskDetailPanel";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { hrefWithLife, type LifeView } from "@/lib/life-area";
import type { Task } from "@/lib/schemas";
import { useIsDesktop } from "@/lib/use-media-query";

const OpenTask = createContext<(id: string) => void>(() => {});

/** The name of a task. A click opens it over the page; with a key held it goes to a tab of its own, as any link. */
export function TaskLink({
  id,
  life,
  className,
  children,
}: {
  id: string;
  life: LifeView;
  className?: string;
  children: ReactNode;
}) {
  const open = useContext(OpenTask);
  return (
    <Link
      prefetch={false}
      className={className}
      href={hrefWithLife("/tasks?tab=all&task=" + encodeURIComponent(id), life)}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        open(id);
      }}
    >
      {children}
    </Link>
  );
}

/** Opens a task over The Daily, in the window a project's map has. */
export function TaskWindow({
  tasks,
  looked,
  children,
}: {
  /** In full, the ones the page names and the one the address asks for. */
  tasks: Task[];
  /** The one the address asked for when the page was made. */
  looked: string | null;
  children: ReactNode;
}) {
  const [taskId, setTaskId] = useQueryState("task");
  const { tags, projects } = useShellLists();
  const isDesktop = useIsDesktop();
  const task = taskId ? tasks.find((t) => t.id === taskId) : undefined;
  const close = () => void setTaskId(null);
  const open = useCallback(
    (id: string) =>
      // One the page does not have in full is fetched with the page.
      void setTaskId(id, { shallow: tasks.some((t) => t.id === id) }),
    [setTaskId, tasks],
  );
  // Deleted: the address stops asking for it.
  useEffect(() => {
    if (taskId && !task && looked === taskId) void setTaskId(null);
  }, [taskId, task, looked, setTaskId]);

  const editor = task && { task, tags, projects, onClose: close };
  return (
    <OpenTask.Provider value={open}>
      {children}
      {editor && isDesktop && (
        <TaskDetailPanel
          {...editor}
          key={editor.task.id}
          expand={{
            open: true,
            onOpenChange: (isOpen) => !isOpen && close(),
            behind: null,
          }}
        />
      )}
      {editor && !isDesktop && (
        <BottomSheet open panelHasClose onClose={close}>
          <TaskDetailPanel {...editor} key={editor.task.id} embedded />
        </BottomSheet>
      )}
    </OpenTask.Provider>
  );
}
