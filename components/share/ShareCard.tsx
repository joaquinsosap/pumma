"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import {
  cardHeading,
  cardRefusal,
  cardText,
  LinkCard,
  mainButton,
  otherButton,
} from "@/components/auth/link-card";
import { saveSharedAction } from "@/lib/actions/share";
import { findLink, kindOf, siteOf } from "@/lib/share/link";
import { IDEA_ROW, RECENT_TAGS } from "@/lib/share/menu";
import { namedAfter } from "@/lib/share/words";
import { paint } from "@/lib/themes";
import { tryAsk } from "@/lib/try-save";
import { cn } from "@/lib/utils";

type ShareTag = {
  /** What pressing it sends back. */
  row: string;
  name: string;
  color: string;
  /** It files the thing in a project, so only one of these at a time. */
  project: boolean;
};

const readHash = () => {
  const raw = window.location.hash.slice(1);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

/** What was shared, the tags used last, a line of why, and Save. */
export function ShareCard({ tags }: { tags: ShareTag[] }) {
  // Null until the browser has read the address: the server never sees that part.
  const [text, setText] = useState<string | null>(null);
  const [picks, setPicks] = useState<string[]>([]);
  const [all, setAll] = useState(false);
  const [words, setWords] = useState("");
  const [refused, setRefused] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const read = () => {
      setText(readHash());
      setPicks([]);
      setWords("");
      setRefused(null);
      setSaid(null);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const found = useMemo(() => findLink(text ?? ""), [text]);
  const site = siteOf(found.url);
  const title = found.text
    ? namedAfter(found.text).title
    : found.url && kindOf(found.url);
  const shown = all ? tags : tags.slice(0, RECENT_TAGS);

  const press = (row: string, project = false) =>
    setPicks((now) => {
      if (now.includes(row)) return now.filter((r) => r !== row);
      const others = project
        ? now.filter((r) => !tags.some((t) => t.project && t.row === r))
        : now;
      return [...others, row];
    });

  const save = () =>
    startTransition(async () => {
      setRefused(null);
      const res = await tryAsk(() =>
        saveSharedAction({ text: text ?? "", picks, words }),
      );
      if (!res) return;
      if (res.ok) setSaid(res.data?.say ?? "Saved in PUMMA.");
      else setRefused(res.error);
    });

  if (text === null) {
    return (
      <LinkCard label="Shared with PUMMA">
        <p className="m-0 text-[13px] text-faint">One moment…</p>
      </LinkCard>
    );
  }
  if (!title) {
    return (
      <LinkCard label="Shared with PUMMA">
        <p className={cardText}>
          There is nothing here to save. In any app, press Share and pick PUMMA.
        </p>
        <Link href="/" className={mainButton}>
          Open PUMMA
        </Link>
      </LinkCard>
    );
  }

  return (
    <LinkCard label="Shared with PUMMA">
      <div className="mb-4 rounded-lg border border-border2 bg-surface2/60 px-3 py-2.5">
        <p className="m-0 break-words text-[13.5px] font-bold leading-snug">{title}</p>
        {site && <p className="m-0 mt-1 font-mono text-[11px] text-faint">{site}</p>}
      </div>
      {said ? (
        <>
          <p role="status" className={cardText}>
            {said}
          </p>
          <Link href="/" className={otherButton}>
            Open PUMMA
          </Link>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!pending) save();
          }}
        >
          <p className={cardHeading}>Tags, if you want</p>
          <div className="mb-4 flex flex-wrap gap-1.5">
            {shown.map((t) => (
              <Chip
                key={t.row}
                on={picks.includes(t.row)}
                color={paint(t.color)}
                tint={paint(t.color, 0.16)}
                onClick={() => press(t.row, t.project)}
              >
                #{t.name}
              </Chip>
            ))}
            <Chip
              on={picks.includes(IDEA_ROW)}
              color="var(--ink)"
              tint="var(--hover)"
              onClick={() => press(IDEA_ROW)}
            >
              Idea
            </Chip>
            {tags.length > shown.length && (
              <Chip on={false} color="var(--muted)" tint="transparent" onClick={() => setAll(true)}>
                All tags
              </Chip>
            )}
          </div>
          <label className="mb-4 block">
            <span className={cn(cardHeading, "block")}>Why, if you want</span>
            <textarea
              value={words}
              onChange={(e) => setWords(e.target.value)}
              rows={2}
              maxLength={5000}
              placeholder="A few words"
              // 16px, or a phone zooms the page in when the box is tapped.
              className="w-full resize-none rounded-lg border border-border bg-surface px-3 py-2 text-[16px] leading-snug text-ink outline-none placeholder:text-faint2 focus:border-faint"
            />
          </label>
          {refused && <p className={cn(cardRefusal, "mb-3")}>{refused}</p>}
          <button type="submit" disabled={pending} className={mainButton}>
            {pending ? "Saving…" : "Save"}
          </button>
        </form>
      )}
    </LinkCard>
  );
}

function Chip({
  on,
  color,
  tint,
  onClick,
  children,
}: {
  on: boolean;
  color: string;
  tint: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "max-w-full cursor-pointer truncate rounded-[7px] border-none px-2.5 py-1.5 font-mono text-[12px] font-semibold",
        on && "ring-2 ring-current",
      )}
      // Inline: the theme redraws a button that names a border or surface colour.
      style={{ color, background: tint }}
    >
      {children}
    </button>
  );
}
