"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { isSlimPage, projectOnPath } from "@/lib/slim-page";

/**
 * The box around the menu and the page. It says which kind of page is open, for the styles of the menu and the bar.
 * They read it here and never look for the page with `:has()`: the browser then searches the whole page on every letter typed anywhere.
 */
export function AppFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div
      className="app-frame flex h-dvh overflow-hidden bg-background text-ink"
      data-slim={isSlimPage(pathname) || undefined}
      data-map={projectOnPath(pathname) !== null || undefined}
    >
      {children}
    </div>
  );
}
