"use client";

import { useLinkStatus } from "next/link";

// The outgoing page stays usable during navigation. Show which link is
// waiting when the server takes long enough for the wait to be noticeable.
export function NavigationPending() {
  const { pending } = useLinkStatus();
  return pending ? <span aria-hidden className="nav-pending" /> : null;
}
