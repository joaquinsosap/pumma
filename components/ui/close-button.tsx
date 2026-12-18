import { forwardRef, type ComponentPropsWithoutRef } from "react";
import { X } from "@/components/icons";
import { cn } from "@/lib/utils";

type Props = Omit<ComponentPropsWithoutRef<"button">, "children"> & {
  "aria-label": string;
  compact?: boolean;
  emphasis?: boolean;
};

/** Let each look draw the same face and rim as the toolbar. Color the
 * glyph itself because the theme sets the button's foreground. */
export const CloseButton = forwardRef<HTMLButtonElement, Props>(
  ({ compact, emphasis, className, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      className={cn(
        "relative flex shrink-0 items-center justify-center rounded-lg border border-border bg-surface after:absolute after:-inset-[5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        compact ? "size-8" : "size-9",
        className,
      )}
      {...props}
    >
      <X
        className={cn(
          compact ? "size-4" : "size-5",
          emphasis ? "text-tasks" : "text-muted",
        )}
      />
    </button>
  ),
);
CloseButton.displayName = "CloseButton";
