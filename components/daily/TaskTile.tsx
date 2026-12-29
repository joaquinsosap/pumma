"use client";

import type { CSSProperties } from "react";
import { Check, Maximize2 } from "@/components/icons";
import { SiteChip } from "@/components/tasks/SiteChip";
import { toggleTask } from "@/lib/actions/tasks";
import type { Card } from "@/lib/daily-review/tile";
import type { LifeView } from "@/lib/life-area";
import { paint } from "@/lib/themes";
import { trySave } from "@/lib/try-save";
import { TaskLink } from "./TaskWindow";
import { Tick } from "./Tick";

/** One of the person's tasks, big enough to press anywhere: it opens over the page. */
export function TaskTile({
  card,
  life,
  done = card.done,
  ticks = false,
}: {
  card: Card;
  life: LifeView;
  /** What the answer on the card makes of it, before that is applied. */
  done?: boolean;
  /** Its box finishes the task there and then. */
  ticks?: boolean;
}) {
  const { project, steps } = card;
  return (
    <div
      className="paper-tile"
      data-done={done || undefined}
      style={
        project
          ? ({ "--pc": paint(project.color) } as CSSProperties)
          : undefined
      }
    >
      {ticks ? (
        <Tick
          label={`Finished: ${card.title}`}
          value={card.done}
          lock={card.lock}
          onChange={async (want) => {
            await trySave(() => toggleTask(card.id, want));
          }}
        />
      ) : (
        <span aria-hidden className="paper-tile-box">
          {done && <Check className="size-3" />}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <TaskLink className="paper-tile-name" id={card.id} life={life}>
          {card.title}
          <span className="sr-only">{done ? " (done)" : " (open)"}</span>
        </TaskLink>
        <div className="paper-tile-about">
          <span>{project?.title ?? "No project"}</span>
          {steps.all > 0 && (
            <span className="flex items-center gap-1.5">
              {steps.all <= 8 && (
                <span aria-hidden className="paper-pips">
                  {Array.from({ length: steps.all }, (_, i) => (
                    <i key={i} data-on={i < steps.done || undefined} />
                  ))}
                </span>
              )}
              {steps.done} of {steps.all} steps
            </span>
          )}
          <SiteChip url={card.link} className="paper-tile-link" />
        </div>
      </div>
      <span aria-hidden className="paper-tile-open">
        <Maximize2 className="size-3.5" />
        Open
      </span>
    </div>
  );
}
