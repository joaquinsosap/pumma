"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight } from "@/components/icons";
import type { Headline } from "@/lib/daily-news";

export function News({ timezone }: { timezone: string }) {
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
              className="h-12 animate-pulse rounded-lg bg-skeleton"
            />
          ))}
        </div>
      ) : stories.length ? (
        stories.map((s) => (
          <a
            key={s.url}
            className="paper-row paper-arrival group"
            href={s.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            <div className="min-w-0 flex-1">
              <span className="paper-label text-primary">
                {s.source} ·{" "}
                {new Date(s.date).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  timeZone: timezone,
                })}
              </span>
              <div className="mt-1 font-semibold leading-snug">{s.title}</div>
            </div>
            <ArrowUpRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </a>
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
