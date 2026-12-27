"use client";

import { cn } from "@/lib/utils";

/**
 * A link out of the app, as a small chip on a row or a card.
 *
 * `nested` is for rows that are already one big link. A link inside a link is
 * not valid, so there the chip is a span that opens the address itself.
 */
export function LinkChip({
  url,
  label,
  nested = false,
  className,
  children,
}: {
  /** Checked by the caller: a stored address that is not safe draws no chip. */
  url: string;
  /** What it opens, read out and shown on hover. */
  label: string;
  nested?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  // 13px of text plus the border is 15px: inside the tag line's own height, so a row with a chip is no taller than its neighbours.
  const look = cn(
    // No shrink-0: on a line narrower than the chip, the label gives way with an ellipsis instead of being cut mid-letter.
    "inline-flex min-w-0 items-center gap-1 whitespace-nowrap rounded-[5px] border border-border bg-surface2 px-1.5 font-mono text-[10px] font-semibold leading-[13px] text-ink no-underline transition-colors hover:border-faint2 hover:bg-hover",
    className,
  );

  if (nested) {
    const open = () => window.open(url, "_blank", "noopener,noreferrer");
    return (
      <span
        role="link"
        tabIndex={0}
        title={label}
        aria-label={label}
        className={cn(look, "cursor-pointer")}
        onClick={(e) => {
          // The row around it is a link of its own, and must not follow.
          e.preventDefault();
          e.stopPropagation();
          open();
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key !== "Enter") return;
          e.preventDefault();
          open();
        }}
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
        {children}
      </span>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={label}
      aria-label={label}
      className={look}
      // Opening it is not picking the row, opening the task or lifting the
      // card. The drag sensors listen for mouse, touch and key presses, so
      // each is kept from reaching the card: Enter on the chip follows the link.
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {children}
    </a>
  );
}
