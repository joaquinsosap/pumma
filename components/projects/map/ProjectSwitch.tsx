"use client";

import { useState } from "react";
import { ChevronDown } from "@/components/icons";
import { SpaceLink } from "@/components/shell/NavigationPending";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { hrefWithLife, type LifeView } from "@/lib/life-area";
import { projectProgress } from "@/lib/metrics";
import type { Project, Task } from "@/lib/schemas";
import { paint } from "@/lib/themes";
import type { ViewName } from "./engine/types";

/** The project's name, and the way to another one. */
export function ProjectSwitch({
  project,
  projects,
  tasks,
  lifeView,
  view,
}: {
  project: Project;
  projects: Project[];
  tasks: Task[];
  lifeView: LifeView;
  /** The other project opens the same way. */
  view: ViewName;
}) {
  const [open, setOpen] = useState(false);
  const asIs = view === "map" ? "" : `?view=${view}`;
  return (
    <h1 className="m-0 flex min-w-0">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" className="map-title" data-map-title>
            <i className="sq" />
            <b>{project.title}</b>
            <ChevronDown aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent className="max-h-[min(70dvh,560px)] w-[320px] overflow-y-auto p-1.5">
          {projects.map((p) => {
            const { progress, label } = projectProgress(p.id, tasks);
            return (
              <SpaceLink
                key={p.id}
                href={hrefWithLife(`/projects/${p.id}${asIs}`, lifeView)}
                onClick={() => setOpen(false)}
                aria-current={p.id === project.id ? "page" : undefined}
                className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-semibold text-ink hover:bg-hover aria-[current]:bg-hover"
              >
                <span
                  className="h-[11px] w-[11px] shrink-0 rounded-[3px]"
                  style={{ background: paint(p.color) }}
                />
                <span className="min-w-0 flex-1 truncate">{p.title}</span>
                <span className="h-[5px] w-14 shrink-0 overflow-hidden rounded-full bg-border2">
                  <span
                    className="block h-full"
                    style={{
                      width: `${progress}%`,
                      background: paint(p.color),
                    }}
                  />
                </span>
                <span className="w-12 shrink-0 text-right font-mono text-[11px] font-medium text-faint">
                  {label}
                </span>
              </SpaceLink>
            );
          })}
        </PopoverContent>
      </Popover>
    </h1>
  );
}
