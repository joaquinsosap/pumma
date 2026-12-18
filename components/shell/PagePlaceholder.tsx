"use client";

import { usePathname } from "next/navigation";
import Assistant from "@/app/(app)/assistant/placeholder";
import Calendar from "@/app/(app)/calendar/placeholder";
import Goals from "@/app/(app)/goals/placeholder";
import Habits from "@/app/(app)/habits/placeholder";
import Life from "@/app/(app)/life/placeholder";
import Home from "@/app/(app)/placeholder";
import Notes from "@/app/(app)/notes/placeholder";
import Projects from "@/app/(app)/projects/placeholder";
import Settings from "@/app/(app)/settings/placeholder";
import Tasks from "@/app/(app)/tasks/placeholder";

const pages: Record<string, React.ComponentType> = {
  assistant: Assistant,
  calendar: Calendar,
  goals: Goals,
  habits: Habits,
  life: Life,
  home: Home,
  notes: Notes,
  projects: Projects,
  settings: Settings,
  tasks: Tasks,
};

// One shared Suspense boundary lets a navigation keep the outgoing screen.
// Cold visits still get a placeholder shaped like their destination.
export function PagePlaceholder() {
  const path = usePathname().split("/")[1];
  const Page = pages[path] ?? Home;
  return <Page />;
}
