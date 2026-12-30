"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Plus, RefreshCw, ArrowUpRight } from "@/components/icons";
import {
  useSendToJira,
  useStatusLock,
} from "@/components/tasks/JiraLinkProvider";
import { askCapture } from "@/lib/ask-capture";
import { toggleTask, updateTaskDetail } from "@/lib/actions/tasks";
import { dateOf, dayIn, hoursOn } from "@/lib/task-dates";
import { toggleHabitPeriod } from "@/lib/actions/habits";
import { trySave } from "@/lib/try-save";
import { hrefWithLife, type LifeView } from "@/lib/life-area";
import { isoDateInTz, addDaysToIsoDate } from "@/lib/timezone";
import { noteHref } from "@/lib/note-href";
import type { DailyReport } from "@/lib/daily";
import type { Ties } from "@/lib/news-work";
import { isOnPage, type ImprovementsData } from "@/lib/improvements/view";
import { PIECED, planTable, reviewTitle } from "@/lib/daily-review/said";
import { isAsking, tasksShown } from "@/lib/daily-review/screen";
import type { ReviewView, ViewRow } from "@/lib/daily-review/view";
import type { Task as FullTask } from "@/lib/schemas";
import { Improvements } from "./Improvements";
import { More, Opens, lineKeys } from "./More";
import { News } from "./News";
import { Review, receiptRows, reviewHref } from "./Review";
import { TaskLink, TaskWindow } from "./TaskWindow";
import { Tick } from "./Tick";
import { useImprovements } from "./use-improvements";
import { useReview } from "./use-review";
import "./daily.css";

type Props = {
  report: DailyReport;
  /** In full, the tasks the page names. */
  tasks: FullTask[];
  /** The task the address asked for when the page was made. */
  looked: string | null;
  meetings: { id: string; title: string; time: string }[];
  /** Null when it could not be read, "off" when there is none. */
  review: ReviewView | null | "off";
  /** The address asks for this review by its date. */
  asked: boolean;
  /** Null with nothing to show. */
  improvements: ImprovementsData | null;
  /** What the news can be tied to. */
  ties: Ties;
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
  const on = dayIn(dateOf(task));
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
      <TaskLink
        className={
          "flex-1 py-2 font-medium hover:underline " +
          (done ? "text-muted line-through" : "")
        }
        id={task.id}
        life={day.life}
      >
        {task.title}
      </TaskLink>
      {move && on && (
        <span className="paper-label text-muted">
          {on === addDaysToIsoDate(day.today, -1, "UTC")
            ? "Yesterday"
            : new Date(on + "T12:00Z").toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                timeZone: "UTC",
              })}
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
                updateTaskDetail({ id: task.id, day: date }),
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
            {hoursOn(task, day.today)?.from ??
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

function Plan({
  report: r,
  day,
  children,
}: {
  report: DailyReport;
  day: Day;
  /** What else goes in the wide column. */
  children?: ReactNode;
}) {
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
        <button
          type="button"
          onClick={() => askCapture("task")}
          className="mb-3 flex min-h-11 w-full items-center gap-2 rounded-lg border border-border bg-surface2 px-3 text-sm font-medium text-muted transition-colors hover:bg-hover lg:hidden"
        >
          <Plus className="size-4 text-primary" />
          Add a task
          <span className="paper-label ml-auto text-primary">Today</span>
        </button>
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
                ? "Nothing for today. Pick up an overdue task below."
                : "Nothing for today. Add your first task above."}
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
      {children}
    </div>
  );
}

/** Something done, as a link to its task. */
function DoneTask({
  id,
  title,
  life,
}: {
  id: string;
  title: string;
  life: LifeView;
}) {
  return (
    <TaskLink className="paper-row" id={id} life={life}>
      <Check className="size-4 shrink-0 text-habits" />
      {title}
    </TaskLink>
  );
}

/** Work the review had nothing to ask about. */
const workRows = (rows: ViewRow[], life: LifeView) =>
  rows.map((row) =>
    row.cards.length ? (
      <DoneTask
        key={row.id}
        id={row.cards[0].id}
        title={row.title}
        life={life}
      />
    ) : (
      <div className="paper-row" key={row.id}>
        <Check className="size-4 shrink-0 text-habits" />
        {row.title}
      </div>
    ),
  );

/** The day in a table: a line for each thing it counts, and the names under it. */
function DayTable({
  report: r,
  review,
  life,
}: {
  report: DailyReport;
  review: ReviewView | null;
  life: LifeView;
}) {
  const plan = review && planTable(review.plan);
  const receipt = review?.receipt ?? [];
  const known = review?.known ?? [];
  const small = review?.small ?? [];
  return (
    <div onKeyDown={lineKeys}>
      <Opens
        name="Tasks completed"
        value={r.completed.length}
        items={r.completed.map((t) => (
          <DoneTask key={t.id} id={t.id} title={t.title} life={life} />
        ))}
      />
      {plan && (
        <Opens
          name="Done from the plan"
          note={plan.held}
          value={plan.value}
          items={[
            ...plan.rows.map((row) => (
              <div className="paper-row" key={row.name}>
                <span className="flex-1">{row.name}</span>
                <span className="font-mono">{row.count}</span>
              </div>
            )),
            !review.plan.whole && (
              <p className="paper-row text-[13px] text-muted" key="pieced">
                {PIECED}
              </p>
            ),
          ]}
        />
      )}
      {r.yesterdayTotal > 0 && (
        <Opens
          name="Daily habits"
          value={`${r.yesterdayTotal - r.missed.length} of ${r.yesterdayTotal}`}
          items={r.missed.map((name, n) => (
            <div className="paper-row" key={n}>
              <span className="flex-1">{name}</span>
              <span className="text-[12px] text-muted">Missed</span>
            </div>
          ))}
        />
      )}
      {receipt.length > 0 && (
        <Opens
          name="Changed by your review"
          value={receipt.length}
          items={receiptRows(receipt, life)}
        />
      )}
      {known.length > 0 && (
        <Opens
          name="Work already on your tasks"
          value={known.length}
          items={workRows(known, life)}
        />
      )}
      {small.length > 0 && (
        <Opens
          name="Small things"
          value={small.length}
          items={workRows(small, life)}
        />
      )}
    </div>
  );
}

function Yesterday({
  report: r,
  listed,
  isReviewOpen,
  review,
  link,
  life,
}: {
  report: DailyReport;
  /** What to name here while a review is open. The count is of everything done. */
  listed: DailyReport["completed"];
  /** A review is open beside this. */
  isReviewOpen: boolean;
  /** Yesterday's review once nothing is left to ask, to say what came of it. */
  review: ReviewView | null;
  /** Whether it can be opened from here. */
  link: boolean;
  life: LifeView;
}) {
  const max = Math.max(1, ...r.week.map((w) => w.count));
  const total = r.week.reduce((sum, d) => sum + d.count, 0);
  return (
    <Section
      title="Yesterday"
      aside={
        link && (
          <Link className="paper-link" href={reviewHref(r.yesterday, life)}>
            Open review
          </Link>
        )
      }
    >
      {isReviewOpen ? (
        <>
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
            items={listed.map((t) => (
              <DoneTask key={t.id} id={t.id} title={t.title} life={life} />
            ))}
          />
          {r.missed.length > 0 && (
            <p className="mt-2 text-[13px] text-muted">
              <b>Missed</b> · {r.missed.join(", ")}
            </p>
          )}
        </>
      ) : (
        <DayTable report={r} review={review} life={life} />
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

export function Daily({ tasks, looked, ...paper }: Props) {
  return (
    <TaskWindow tasks={tasks} looked={looked}>
      <Paper {...paper} />
    </TaskWindow>
  );
}

function Paper({
  report,
  meetings,
  review,
  asked,
  improvements,
  ties,
  timezone,
  life,
  cookieName,
  auto,
}: Omit<Props, "tasks" | "looked">) {
  const router = useRouter();
  const [automatic, setAutomatic] = useState(auto);
  const { today, yesterday } = report;
  const day = { today, life, timezone };
  const page = useRef<HTMLDivElement>(null);
  const state = useReview(review === "off" ? null : review, life);
  const { view, said } = state;
  const asking = view !== null && (asked || isAsking(view));
  const ideas = useImprovements(improvements);
  const toPick = ideas.items.filter((i) => i.state === "waiting").length;
  // With something to pick it goes first. There it stays for this visit, so the last pick does not make it jump.
  const [ideasFirst, setIdeasFirst] = useState(toPick > 0);
  if (toPick > 0 && !ideasFirst) setIdeasFirst(true);
  const ideasSection = improvements &&
    ideas.items.some((i) => isOnPage(i, improvements.now)) && (
      <Improvements data={improvements} state={ideas} />
    );
  const leads = asking || (ideasSection && ideasFirst);
  // Nothing is on the paper twice: the review names these itself.
  const inReview = asking ? tasksShown(view) : null;
  const apart = <T extends { id: string }>(list: T[]) =>
    inReview ? list.filter((t) => !inReview.has(t.id)) : list;
  const r = { ...report, late: apart(report.late) };
  const planned = r.plan.length;
  const isYesterdays = view?.date === yesterday;
  const folded = isYesterdays && !asking ? view : null;
  const changed = new Set(view?.receipt.map((c) => c.taskId));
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
    // On the next task: Next hears of the address from an effect above this one.
    const keep = window.setTimeout(() => {
      const url = new URL(window.location.href);
      if (url.pathname === "/" && !url.searchParams.has("edition")) {
        url.searchParams.set("edition", "daily");
        window.history.replaceState(null, "", url);
      }
    }, 0);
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
      window.clearTimeout(keep);
      document.removeEventListener("visibilitychange", refresh);
      clearInterval(timer);
    };
  }, [today, automatic, cookieName, timezone, router]);
  // The last answers were just applied: the review folds away and the day comes first.
  const told = useRef(said);
  useEffect(() => {
    if (asking || !said || told.current === said) return;
    told.current = said;
    toast.success(said.well ? said.text : "The review is up to date.");
    page.current?.scrollTo({ top: 0 });
    const heading = page.current?.querySelector<HTMLElement>(".paper-plan h2");
    if (!heading) return;
    // The button that was pressed is gone, so the keyboard goes on from here.
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, [asking, said]);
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
      <div className="mx-auto max-w-[1800px]">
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
        <nav
          className="paper-index"
          aria-label="Daily sections"
          data-quiet={(!asking && !ideasSection) || undefined}
        >
          {asking && (
            <button onClick={() => jump(".paper-asked")}>
              {isYesterdays ? (
                <span>
                  <span className="paper-long">Yesterday’s </span>review
                </span>
              ) : (
                <span>
                  Review
                  <span className="paper-long">
                    {reviewTitle(view.date, today).slice("Review".length)}
                  </span>
                </span>
              )}
              {view.open > 0 && <b>{view.open}</b>}
            </button>
          )}
          {ideasSection && (
            <button onClick={() => jump(".paper-ideas")}>
              Improvements {toPick > 0 && <b>{toPick}</b>}
            </button>
          )}
          {/* Beside each other on a wide screen, where these need no way to them. */}
          <span className="paper-far">
            {asking ? (
              <button onClick={() => jump(".paper-plan")}>
                Today{" "}
                <i>
                  {r.plan.filter((t) => t.status === "done").length}/{planned}
                </i>
              </button>
            ) : (
              <button onClick={() => jump(".paper-review")}>
                Yesterday <i>{r.completed.length} ✓</i>
              </button>
            )}
            <button onClick={() => jump(".paper-now")}>
              Calendar <i>{meetings.length}</i>
            </button>
            <button onClick={() => jump(".paper-habits")}>
              Habits{" "}
              <i>
                {r.habits.filter((h) => h.done).length}/{r.habits.length}
              </i>
            </button>
            <button onClick={() => jump(".paper-news")}>News</button>
          </span>
        </nav>
        {review === null && (
          <div className="paper-section mb-4 flex flex-wrap items-center justify-between gap-x-4">
            <p role="status">
              Yesterday’s review could not be loaded. Nothing in it was lost.
            </p>
            <button
              type="button"
              className="paper-link min-h-10"
              onClick={() => router.refresh()}
            >
              Try again
            </button>
          </div>
        )}
        <div className="paper-grid" data-ask={leads || undefined}>
          {leads && (
            <div className="paper-ask">
              {asking && (
                <Review
                  key={view.date}
                  state={state}
                  view={view}
                  life={life}
                  asked={asked}
                />
              )}
              {ideasSection}
            </div>
          )}
          <div className="paper-side">
            <Plan report={r} day={day}>
              {/* With nothing asked the day comes first, and this goes under it. */}
              {!leads && ideasSection}
            </Plan>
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
          </div>
          <div className="paper-review">
            <Yesterday
              report={r}
              listed={apart(r.completed).filter((t) => !changed.has(t.id))}
              isReviewOpen={asking}
              review={folded}
              link={view !== null && !(isYesterdays && asking)}
              life={life}
            />
            <News key={today} timezone={timezone} life={life} ties={ties} />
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
