"use client";

import type { ComponentProps } from "react";
import { ArrowRight } from "@/components/icons";
import { createLabel, type CaptureButtonKind } from "@/lib/capture-context";
import { createColors } from "@/lib/create-key";
import { cn } from "@/lib/utils";

/**
 * The button that saves a capture, on the bar and on the phone. It wears the
 * colour of what it makes: a tint while nothing is written, full once a press
 * would create something.
 */
export function CreateKey({
  kind,
  ready,
  busy = false,
  isTight = false,
  className,
  ...rest
}: Omit<ComponentProps<"button">, "children"> & {
  kind: CaptureButtonKind;
  ready: boolean;
  busy?: boolean;
  /** Words only, where the arrow would take the room of a tag. */
  isTight?: boolean;
}) {
  const { background, words, tile } = createColors(kind, ready);
  return (
    <button
      type="button"
      {...rest}
      // No border or surface class: the theme redraws a button that names one.
      className={cn(
        "flex shrink-0 cursor-pointer items-center justify-between gap-2 whitespace-nowrap font-bold transition-[background-color,color,filter] duration-150 disabled:cursor-default",
        isTight ? "px-3" : "pr-1",
        ready && "enabled:hover:brightness-110",
        className,
      )}
      style={{ background, color: words }}
    >
      {busy ? "Creating…" : createLabel(kind)}
      {/* The arrow has a tile of its own, so it is seen before the words are read. */}
      {!isTight && (
        <span
          aria-hidden
          className="flex aspect-square h-[calc(100%-8px)] shrink-0 items-center justify-center rounded-[max(6px,22%)]"
          style={{ background: tile }}
        >
          <ArrowRight className="h-[62%] w-[62%]" />
        </span>
      )}
    </button>
  );
}
