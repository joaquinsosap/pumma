"use client";

import Assistant from "@/app/(app)/assistant/placeholder";
import Calendar from "@/app/(app)/calendar/placeholder";
import Daily from "@/app/(app)/daily/placeholder";
import Goals from "@/app/(app)/goals/placeholder";
import Habits from "@/app/(app)/habits/placeholder";
import Life from "@/app/(app)/life/placeholder";
import Home from "@/app/(app)/placeholder";
import Notes from "@/app/(app)/notes/placeholder";
import Projects from "@/app/(app)/projects/placeholder";
import ProjectMap from "@/app/(app)/projects/[id]/placeholder";
import Settings from "@/app/(app)/settings/placeholder";
import Tasks from "@/app/(app)/tasks/placeholder";
import { projectOnPath } from "@/lib/slim-page";

const pages: Record<string, React.ComponentType> = {
  assistant: Assistant,
  calendar: Calendar,
  daily: Daily,
  goals: Goals,
  habits: Habits,
  life: Life,
  home: Home,
  notes: Notes,
  projects: Projects,
  settings: Settings,
  tasks: Tasks,
};

/** The grey shape of the page a pending link opens. */
export function PagePlaceholder({ href }: { href: string }) {
  const Page = projectOnPath(href.split("?")[0])
    ? ProjectMap
    : (pages[href.split(/[/?]/)[1]] ?? Home);
  return <Page />;
}
