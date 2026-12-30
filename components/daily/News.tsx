"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "@/components/icons";
import type { Headline } from "@/lib/daily-news";
import type { Tie, Ties } from "@/lib/news-work";
import { hrefWithLife, type LifeView } from "@/lib/life-area";
import { noteHref } from "@/lib/note-href";
import { TaskLink } from "./TaskWindow";

function WorkLink({ tie, life }: { tie: Tie; life: LifeView }) {
  const { kind, id, title } = tie;
  if (kind === "task")
    return (
      <TaskLink id={id} life={life}>
        {title}
      </TaskLink>
    );
  const path =
    kind === "note" ? noteHref(id) : "/projects/" + encodeURIComponent(id);
  return (
    <Link href={hrefWithLife(path, life)} prefetch={false}>
      {title}
    </Link>
  );
}

/** How it matters: to what they work on when there is something, or to anybody. */
function Why({
  story,
  ties,
  life,
}: {
  story: Headline;
  ties: Ties;
  life: LifeView;
}) {
  // Prefer the specific subject over a broader platform in the same title.
  const tie = story.topics.map((topic) => ties[topic]).find(Boolean);
  if (!tie)
    return (
      <p className="paper-why">
        <b>In general</b> {story.is} {story.means}
      </p>
    );
  return (
    <p className="paper-why" data-yours>
      <b>For you</b> {tie.lead} <WorkLink tie={tie} life={life} />
      {/[.!?]$/.test(tie.title) ? " " : ". "}
      {story.means}
    </p>
  );
}

export function News({
  timezone,
  life,
  ties,
}: {
  timezone: string;
  life: LifeView;
  ties: Ties;
}) {
  const [stories, setStories] = useState<Headline[] | null>(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/daily/news", { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!controller.signal.aborted)
          setStories(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!controller.signal.aborted) setStories([]);
      });
    return () => controller.abort();
  }, [attempt]);
  return (
    <section className="paper-section paper-news">
      <h2>DevOps wire</h2>
      {stories === null ? (
        <div role="status" className="space-y-3 py-2" aria-label="Loading news">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-36 animate-pulse rounded-lg bg-skeleton"
            />
          ))}
        </div>
      ) : stories.length ? (
        stories.map((s) => (
          <article key={s.url} className="paper-story paper-arrival">
            <span className="paper-label text-primary">
              {s.source} ·{" "}
              {new Date(s.date).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                timeZone: timezone,
              })}
            </span>
            <h3>
              <a
                className="group"
                href={s.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>{s.title}</span>
                <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </a>
            </h3>
            <p>{s.brief}</p>
            <Why story={s} ties={ties} life={life} />
          </article>
        ))
      ) : (
        <div role="status" className="py-2 text-muted">
          No recent headlines available.{" "}
          <button
            className="paper-link"
            onClick={() => {
              setStories(null);
              retry((a) => a + 1);
            }}
          >
            Try again
          </button>
        </div>
      )}
    </section>
  );
}
