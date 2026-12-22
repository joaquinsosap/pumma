"use client";

import { Suspense, useState, type ReactNode } from "react";

/**
 * Whether the app waits behind a placeholder is settled when it is first
 * drawn. A redraw comes back fast or slow as it may: following it would swap
 * the shape above the whole app, which builds it again and drops whatever was
 * half typed.
 */
export function ShellFrame({
  waiting,
  placeholder,
  children,
}: {
  waiting: boolean;
  placeholder: ReactNode;
  children: ReactNode;
}) {
  const [behind] = useState(waiting);
  if (!behind) return children;
  return <Suspense fallback={placeholder}>{children}</Suspense>;
}
