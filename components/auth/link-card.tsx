"use client";

// What the two pages behind a link share, the one into a project and the one into an account: reading the link, and the card around the answer.

import { useCallback, useEffect, useState } from "react";

export const cardHeading =
  "m-0 mb-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2";
export const cardText = "m-0 mb-4 text-[13px] leading-relaxed text-muted";
export const cardRefusal =
  "m-0 rounded-lg border border-tasks/30 bg-tasks/[0.07] px-3 py-2 text-[12.5px] text-tasks";
export const mainButton =
  "block w-full cursor-pointer rounded-lg border-none bg-ink px-4 py-2 text-center text-[13px] font-bold text-background no-underline disabled:cursor-not-allowed disabled:opacity-60";
export const otherButton =
  "block w-full cursor-pointer rounded-lg border border-border bg-surface px-4 py-2 text-center text-[13px] font-semibold text-ink no-underline";

/** What a link opens, or why there is nothing to show. */
type Look<T> = T | "asking" | "dead" | "lost";

async function lookAt<T>(
  path: string,
  field: string,
  token: string,
): Promise<Look<T>> {
  if (!token) return "dead";
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    if (!res.ok) return "lost";
    return ((await res.json()) as Record<string, T | null>)[field] ?? "dead";
  } catch {
    return "lost";
  }
}

/** Reads the link out of this page's address, its "#" part, and asks `path` what it opens. The answer comes under `field`. */
export function useLink<T extends object>(path: string, field: string) {
  const [token, setToken] = useState<string | null>(null);
  const [look, setLook] = useState<Look<T>>("asking");

  const read = useCallback(async () => {
    const asked = window.location.hash.slice(1);
    setToken(asked);
    setLook("asking");
    const found = await lookAt<T>(path, field, asked);
    // A second link opened in this tab meanwhile has its own answer coming.
    if (window.location.hash.slice(1) === asked) setLook(found);
  }, [path, field]);

  useEffect(() => {
    void read();
    const again = () => void read();
    window.addEventListener("hashchange", again);
    return () => window.removeEventListener("hashchange", again);
  }, [read]);

  return { token, look, read };
}

export function LinkCard({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6 py-10 text-ink">
      <main className="w-full max-w-sm">
        <div className="rounded-[14px] border-2 border-ink bg-surface p-5 shadow-[3px_3px_0_var(--shadow)]">
          <p className={cardHeading}>{label}</p>
          {children}
        </div>
      </main>
    </div>
  );
}

/** The card while the link is being read, or when no answer came. */
export function NotRead({
  look,
  onAgain,
}: {
  look: "asking" | "lost";
  onAgain: () => void;
}) {
  if (look === "asking") {
    return <p className="m-0 text-[13px] text-faint">Reading the link…</p>;
  }
  return (
    <>
      <p className={cardText}>
        PUMMA did not answer, so this link could not be read.
      </p>
      <button type="button" onClick={onAgain} className={mainButton}>
        Try again
      </button>
    </>
  );
}
