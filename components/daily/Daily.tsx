"use client";

import {
  useEffect,
  useLayoutEffect,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Check,
  ChevronDown,
  Plus,
  RefreshCw,
  ArrowUpRight,
} from "@/components/icons";
import {
  useSendToJira,
  useStatusLock,
} from "@/components/tasks/JiraLinkProvider";
import { addTask, toggleTask, updateTaskDetail } from "@/lib/actions/tasks";
import { toggleHabitPeriod } from "@/lib/actions/habits";
import { trySave } from "@/lib/try-save";
import { hrefWithLife, type LifeView } from "@/lib/life-area";
import { isoDateInTz, addDaysToIsoDate } from "@/lib/timezone";
import { noteHref } from "@/lib/note-href";
import type { DailyReport } from "@/lib/daily";
import { News } from "./News";
import "./daily.css";

type Props = {
  report: DailyReport;
  meetings: { id: string; title: string; time: string }[];
  life: LifeView;
  timezone: string;
  cookieName: string;
  auto: boolean;
};
type Task = DailyReport["plan"][number];
type Day = { today: string; life: LifeView; timezone: string };

function remember(name: string, value: string) {
  document.cookie = `${name}=${value}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

function Section({
  title,
  aside,
  children,
  className = "",
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={"paper-section " + className}>
      <div className="flex items-center justify-between gap-2">
        <h2>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function More({ items, limit = 4 }: { items: ReactNode[]; limit?: number }) {
  const [expanded, set] = useState(false);
  return (
    <>
      {items.slice(0, limit)}
      {items.length > limit && (
        <>
          <div
            className="paper-more"
            inert={!expanded}
            data-expanded={expanded}
          >
            <div className="min-h-0 overflow-hidden">{items.slice(limit)}</div>
          </div>
          <button
            className="paper-link flex min-h-10 items-center gap-1"
            aria-expanded={expanded}
            onClick={() => set(!expanded)}
          >
            {expanded ? "Show less" : `Show ${items.length - limit} more`}
            <ChevronDown
              className={
                "size-3 transition-transform " + (expanded ? "rotate-180" : "")
              }
            />
          </button>
        </>
      )}
    </>
  );
}

function Tick({
  value,
  label,
  onChange,
  lock,
}: {
  value: boolean;
  label: string;
  onChange: (done: boolean) => Promise<void>;
  lock?: string | null;
}) {
  const [pending, start] = useTransition();
  const [checked, set] = useOptimistic(value);
  return (
    <button
      type="button"
      className="paper-check"
      aria-label={label}
      aria-pressed={checked}
      title={lock ?? label}
      disabled={pending || !!lock}
      onClick={() =>
        start(async () => {
          set(!value);
          await onChange(!value);
        })
      }
    >
      <span>{checked && <Check className="size-3 animate-pumma-pop" />}</span>
    </button>
  );
}

function TaskLine({
  task,
  day,
  move = false,
}: {
  task: Task;
  day: Day;
  move?: boolean;
}) {
  const [pending, start] = useTransition();
  const send = useSendToJira();
  const lock = useStatusLock(task);
  const done = task.status === "done";
  return (
    <div data-paper-task={task.id} className="paper-row paper-arrival">
      {!move && (
        <Tick
          label={task.title}
          value={done}
          lock={lock}
          onChange={async (want) => {
            const res = await trySave(() => toggleTask(task.id, want));
            if (res?.ok) void send(task, want ? "done" : "todo");
          }}
        />
      )}
      <Link
        className={
          "flex-1 py-2 font-medium hover:underline " +
          (done ? "text-muted line-through" : "")
        }
        href={hrefWithLife(
          "/tasks?tab=all&task=" + encodeURIComponent(task.id),
          day.life,
        )}
      >
        {task.title}
      </Link>
      {move && task.due && (
        <span className="paper-label text-muted">
          {task.due.slice(0, 10) === addDaysToIsoDate(day.today, -1, "UTC")
            ? "Yesterday"
            : new Date(task.due.slice(0, 10) + "T12:00Z").toLocaleDateString(
                "en-US",
                { month: "short", day: "numeric", timeZone: "UTC" },
              )}
        </span>
      )}
      {move ? (
        <button
          className="paper-move"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const date = isoDateInTz(new Date(), day.timezone);
              const res = await trySave(() =>
                updateTaskDetail({ id: task.id, dueDate: date }),
              );
              if (res?.ok) toast.success("Added to today");
            })
          }
        >
          {pending ? "Moving…" : "+ Today"}
        </button>
      ) : (
        !done && (
          <span
            className={
              "paper-label " +
              (task.priority === "high" ? "text-tasks" : "text-faint")
            }
          >
            {task.due?.split("T")[1]?.slice(0, 5) ??
              (task.priority === "high"
                ? "High"
                : task.status === "doing"
                  ? "Doing"
                  : "")}
          </span>
        )
      )}
    </div>
  );
}

function Capture({ day }: { day: Day }) {
  const [text, set] = useState("");
  const [time, setTime] = useState("");
  const [pending, start] = useTransition();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <form
      className="paper-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim() || pending) return;
        const today = isoDateInTz(new Date(), day.timezone);
        start(async () => {
          const res = await trySave(() =>
            addTask({
              text: text.trim(),
              lifeView: day.life,
              due: today + (time ? "T" + time : ""),
            }),
          );
          if (!res?.ok) return;
          set("");
          setTime("");
          ref.current?.focus();
          toast.success("Task added for today");
        });
      }}
    >
      <input
        ref={ref}
        type="text"
        value={text}
        onChange={(e) => set(e.target.value)}
        readOnly={pending}
        placeholder="Add a task for today"
        aria-label="New task for today"
        maxLength={4000}
      />
      <span className="paper-time" data-empty={!time}>
        <input
          type="time"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          readOnly={pending}
          aria-label="Optional deadline today"
          title="Optional deadline today"
        />
      </span>
      <button
        className="bg-primary text-background"
        type="submit"
        aria-label="Add for today"
        disabled={pending || !text.trim()}
      >
        <Plus className="size-4" />
      </button>
    </form>
  );
}

function Plan({ report: r, day }: { report: DailyReport; day: Day }) {
  const root = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number>());
  // A check, capture or reschedule can change priority order. Ease the
  // visible rows into place without moving focus or scrolling the list.
  useLayoutEffect(() => {
    const rows =
      root.current?.querySelectorAll<HTMLElement>("[data-paper-task]");
    if (!rows) return;
    const next = new Map<string, number>();
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    for (const row of rows) {
      const id = row.dataset.paperTask!;
      const y = row.offsetTop;
      const before = positions.current.get(id);
      if (!reduce && before !== undefined && before !== y && row.clientHeight) {
        row.animate(
          [{ translate: "0 " + (before - y) + "px" }, { translate: "0 0" }],
          { duration: 360, easing: "cubic-bezier(.22,1,.36,1)" },
        );
      }
      next.set(id, y);
    }
    positions.current = next;
  }, [r.plan, r.late]);
  const [pick, setPick] = useState(0);
  const done = r.plan.filter((t) => t.status === "done").length;
  const suggestions = r.backlog;
  const next = suggestions.length
    ? suggestions[pick % suggestions.length]
    : undefined;
  return (
    <div ref={root} className="paper-plan">
      <Section
        title="Today’s plan"
        aside={
          <span className="paper-label text-tasks">
            {done} of {r.plan.length} done
          </span>
        }
      >
        <Capture day={day} />
        {r.plan.length > 0 && (
          <div className="my-2 h-1 overflow-hidden rounded-full bg-border2">
            <div
              className="h-full rounded-full bg-habits transition-[width] duration-500"
              style={{ width: (100 * done) / r.plan.length + "%" }}
            />
          </div>
        )}
        {!r.plan.length && (
          <div className="py-3 text-muted">
            {next
              ? "Nothing scheduled. Want to start with this?"
              : r.late.length
                ? "No tasks due today. Pick up an overdue task below."
                : "Nothing due today. Add your first task above."}
          </div>
        )}
        {done === r.plan.length && next && (
          <div className="rounded-lg bg-surface2 px-3 py-1">
            <div className="flex items-center justify-between">
              <span className="paper-label text-muted">From your backlog</span>
              {suggestions.length > 1 && (
                <button
                  className="paper-link flex min-h-10 items-center gap-1"
                  onClick={() =>
                    setPick(
                      (i) =>
                        i +
                        1 +
                        Math.floor(Math.random() * (suggestions.length - 1)),
                    )
                  }
                >
                  <RefreshCw className="size-3" />
                  Another
                </button>
              )}
            </div>
            <TaskLine key={next.id} task={next} day={day} move />
          </div>
        )}
        <More
          limit={7}
          items={r.plan.map((t) => (
            <TaskLine key={t.id} task={t} day={day} />
          ))}
        />
      </Section>
      {r.late.length > 0 && (
        <Section
          title="Still open"
          aside={
            <span className="paper-label text-tasks">
              {r.late.length} overdue
            </span>
          }
        >
          <More
            limit={3}
            items={r.late.map((t) => (
              <TaskLine key={t.id} day={day} task={t} move />
            ))}
          />
        </Section>
      )}
      {r.brief && (
        <Section
          title="Morning brief"
          aside={
            <Link
              className="paper-link"
              href={hrefWithLife(noteHref(r.brief.id), day.life)}
            >
              Open note
            </Link>
          }
        >
          <p className="whitespace-pre-wrap py-2">{r.brief.text}</p>
        </Section>
      )}
    </div>
  );
}

function Yesterday({
  report: r,
  life,
}: {
  report: DailyReport;
  life: LifeView;
}) {
  const max = Math.max(1, ...r.week.map((w) => w.count));
  const total = r.week.reduce((sum, d) => sum + d.count, 0);
  return (
    <Section title="Yesterday">
      <p className="mb-1 text-muted">
        {r.completed.length} {r.completed.length === 1 ? "task" : "tasks"}{" "}
        completed
      </p>
      {r.yesterdayTotal > 0 && (
        <p className="text-muted">
          {r.yesterdayTotal - r.missed.length} of {r.yesterdayTotal} daily
          habits logged
        </p>
      )}
      <More
        limit={3}
        items={r.completed.map((t) => (
          <Link
            className="paper-row"
            key={t.id}
            href={hrefWithLife(
              "/tasks?tab=all&task=" + encodeURIComponent(t.id),
              life,
            )}
          >
            <Check className="size-4 shrink-0 text-habits" />
            {t.title}
          </Link>
        ))}
      />
      {r.missed.length > 0 && (
        <p className="mt-2 text-[13px] text-muted">
          <b>Missed</b> · {r.missed.join(", ")}
        </p>
      )}
      <div className="mt-4 border-t border-border pt-3">
        <div className="paper-label text-muted">Last 7 days · {total} done</div>
        <div className="mt-3 flex justify-between gap-1">
          {r.week.map((w) => (
            <div
              key={w.date}
              title={w.date + " · " + w.count + " completed"}
              className="flex min-w-0 flex-1 flex-col items-center gap-1 font-mono text-[11px] text-muted"
            >
              <span>{w.count}</span>
              <div className="flex h-10 w-3/5 items-end rounded-sm bg-surface2">
                <div
                  style={{ height: (100 * w.count) / max + "%" }}
                  className={
                    "paper-bar w-full rounded-sm " +
                    (w.date === r.yesterday ? "bg-primary" : "bg-primary/40")
                  }
                />
              </div>
              {new Date(w.date + "T12:00Z")
                .toLocaleDateString("en-US", {
                  weekday: "short",
                  timeZone: "UTC",
                })
                .slice(0, 2)}
            </div>
          ))}
        </div>
      </div>
    </Section>
  );
}

export function Daily({
  report: r,
  meetings,
  timezone,
  life,
  cookieName,
  auto,
}: Props) {
  const router = useRouter();
  const [automatic, setAutomatic] = useState(auto);
  const { today } = r;
  const day = { today, life, timezone };
  const page = useRef<HTMLDivElement>(null);
  const jump = (selector: string) => {
    const section = page.current?.querySelector<HTMLElement>(selector);
    section?.scrollIntoView({
      block: "start",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  };
  useEffect(() => {
    // Home renders the first edition directly. Keep it selected during
    // action refreshes without a second navigation racing hydration.
    const url = new URL(window.location.href);
    if (url.pathname === "/" && !url.searchParams.has("edition")) {
      url.searchParams.set("edition", "daily");
      window.history.replaceState(null, "", url);
    }
    if (automatic) remember(cookieName, today);
    const refresh = () => {
      if (
        document.visibilityState === "visible" &&
        isoDateInTz(new Date(), timezone) !== today
      )
        router.refresh();
    };
    document.addEventListener("visibilitychange", refresh);
    const timer = setInterval(refresh, 60000);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      clearInterval(timer);
    };
  }, [today, automatic, cookieName, timezone, router]);
  const date = new Date(today + "T12:00Z").toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <div
      ref={page}
      className="daily-page animate-pumma-view min-h-0 flex-1 overflow-y-auto pb-5"
    >
      <div className="mx-auto max-w-[1400px]">
        <header className="paper-mast">
          <div>
            <div className="paper-label text-primary">{date}</div>
            <h1>
              The Daily<span className="text-primary">.</span>
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <span className="paper-label hidden text-muted sm:block">
              {life === "both" ? "Personal + work" : life} edition
            </span>
            <Link
              prefetch={false}
              href={hrefWithLife("/?home=1", life)}
              className="flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3 font-semibold text-background"
            >
              Home <ArrowUpRight className="size-4" />
            </Link>
          </div>
        </header>
        <nav className="paper-index" aria-label="Daily sections">
          <button onClick={() => jump(".paper-review")}>
            Yesterday <b>{r.completed.length} ✓</b>
          </button>
          <button onClick={() => jump(".paper-now")}>
            Calendar <b>{meetings.length}</b>
          </button>
          <button onClick={() => jump(".paper-habits")}>
            Habits{" "}
            <b>
              {r.habits.filter((h) => h.done).length}/{r.habits.length}
            </b>
          </button>
          <button onClick={() => jump(".paper-news")}>News</button>
        </nav>
        <div className="paper-grid">
          <Plan report={r} day={day} />
          <div className="paper-now">
            <Section
              title="On the calendar"
              aside={
                <Link
                  className="paper-link"
                  href={hrefWithLife("/calendar?day=" + today, life)}
                >
                  Open
                </Link>
              }
            >
              {meetings.length ? (
                <More
                  items={meetings.map((m) => (
                    <Link
                      className="paper-row"
                      key={m.id}
                      href={hrefWithLife("/calendar?day=" + today, life)}
                    >
                      <span className="paper-label w-14 shrink-0 text-calendar">
                        {m.time || "All day"}
                      </span>
                      {m.title}
                    </Link>
                  ))}
                />
              ) : (
                <p className="py-2 text-muted">No meetings today.</p>
              )}
            </Section>
            <Section
              className="paper-habits"
              title="Habits"
              aside={
                <Link
                  className="paper-link"
                  href={hrefWithLife("/habits", life)}
                >
                  {r.habits.filter((h) => h.done).length} / {r.habits.length}
                </Link>
              }
            >
              {r.habits.length ? (
                <More
                  limit={6}
                  items={r.habits.map((h) => {
                    const unit =
                      h.frequency === "daily"
                        ? "day"
                        : h.frequency === "weekly"
                          ? "week"
                          : "month";
                    return (
                      <div className="paper-row" key={h.id}>
                        <Tick
                          label={h.name}
                          value={h.done}
                          onChange={async (done) => {
                            await trySave(() =>
                              toggleHabitPeriod({
                                habitId: h.id,
                                start: h.start,
                                end: h.end,
                                markDate: today,
                                done,
                              }),
                            );
                          }}
                        />
                        <span className="flex-1 font-medium">{h.name}</span>
                        <span
                          className={
                            "paper-label " +
                            (h.streak ? "text-habits" : "text-muted")
                          }
                        >
                          {h.streak
                            ? `${h.streak} ${unit}${h.streak === 1 ? "" : "s"}`
                            : h.frequency}
                        </span>
                      </div>
                    );
                  })}
                />
              ) : (
                <p className="py-2 text-muted">No habits scheduled today.</p>
              )}
            </Section>
          </div>
          <div className="paper-review">
            <Yesterday report={r} life={life} />
            <News key={today} timezone={timezone} />
            {r.notes.length > 0 && (
              <Section
                title="Recent & pinned"
                aside={
                  <Link
                    className="paper-link"
                    href={hrefWithLife("/notes", life)}
                  >
                    Notes
                  </Link>
                }
              >
                {r.notes.map((n) => (
                  <Link
                    className="paper-row"
                    key={n.id}
                    href={hrefWithLife(noteHref(n.id), life)}
                  >
                    {n.title || "Untitled note"}
                  </Link>
                ))}
              </Section>
            )}
          </div>
        </div>
        <footer className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border py-3 text-[13px] text-muted">
          <label className="flex min-h-10 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={automatic}
              className="size-4 accent-primary"
              onChange={(e) => {
                setAutomatic(e.target.checked);
                remember(cookieName, e.target.checked ? today : "off");
              }}
            />
            Open on my first Home visit each day
          </label>
          <Link href={hrefWithLife("/notes", life)} className="hover:underline">
            Include a note titled “Daily brief {today}”
          </Link>
        </footer>
      </div>
    </div>
  );
}
