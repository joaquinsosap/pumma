"use client";
import { DeleteButton } from "@/components/ui/delete-button";
import { EntityTagRow } from "@/components/tags/EntityTagRow";

import {
  useCallback,
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useQueryState } from "nuqs";
import { Check, ChevronDown } from "@/components/icons";
import { toast } from "sonner";
import type { Goal, Habit, HabitEntry, Tag } from "@/lib/schemas";
import { iso, type WeekStart } from "@/lib/date";
import {
  toggleHabitPeriod,
  archiveHabit,
  deleteHabitAction,
  renameHabit,
  updateHabitFrequencyAction,
  updateHabitsOrderAction,
} from "@/lib/actions/habits";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { attachHabitToGoal, detachHabitFromGoal } from "@/lib/actions/links";
import { Topbar } from "@/components/shell/Topbar";
import { GoalMultiLinkField } from "@/components/links/GoalLinkField";
import { HabitHeatStrip } from "@/components/habits/HabitHeatStrip";
import { HabitDayPicker } from "@/components/habits/HabitDayPicker";
import {
  habitFrequencyLabel,
  currentHabitPeriod,
  habitBestStreak,
  habitStreak,
  normalizeHabitFrequency,
  type HabitFrequencyType,
  type HabitVisibilitySettings,
} from "@/lib/habit-visibility";
import { Switch } from "@/components/ui/switch";
import { EditableTitle } from "@/components/ui/editable-title";
import { trySave } from "@/lib/try-save";
import { removalKey, useRemoval } from "@/components/shell/RemovalProvider";
import { useAutosaveDraft } from "@/lib/use-autosave-draft";
import { cn } from "@/lib/utils";
import { useTimezone } from "@/components/shell/TimeZoneProvider";

type Props = {
  habits: Habit[];
  habitEntries: HabitEntry[];
  goals: Goal[];
  tags: Tag[];
  stats: { dayPct: number; habitsLabel: string; topStreak: number };
  habitVisibility: HabitVisibilitySettings;
  weekStart: WeekStart;
  birthDate?: string | null;
  lifeSpanYears?: number;
};

export function HabitsView({
  habits,
  habitEntries,
  goals,
  tags,
  stats,
  habitVisibility,
  weekStart,
  birthDate = null,
  lifeSpanYears,
}: Props) {
  const [pending, startTransition] = useTransition();

  // The dragged order is held locally so a drop lands on the frame it
  // happens, and the server write follows. Reset whenever the server sends a
  // different set — a habit added or deleted elsewhere must not be dropped
  // by a stale local list.
  const [dragOrder, setDragOrder] = useState<string[] | null>(null);
  useEffect(() => setDragOrder(null), [habits]);
  // Less any a delete has just taken off.
  const { gone, remove } = useRemoval();
  const ordered = useMemo(() => {
    const keep = (h: Habit) => !gone.has(removalKey.habit(h.id));
    if (!dragOrder) return habits.filter(keep);
    const byId = new Map(habits.map((h) => [h.id, h]));
    const moved = dragOrder
      .map((id) => byId.get(id))
      .filter(Boolean) as typeof habits;
    // Anything the local order does not know about keeps its server place.
    return (moved.length === habits.length ? moved : habits).filter(keep);
  }, [habits, dragOrder, gone]);

  const sensors = useSensors(
    // 6px before a drag starts, so clicking a checkbox inside a card is
    // still a click.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 280, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const ids = ordered.map((h) => h.id);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    const next = arrayMove(ids, from, to);
    setDragOrder(next);
    startTransition(async () => {
      await trySave(
        () => updateHabitsOrderAction(next),
        () => setDragOrder(null),
      );
    });
  };
  const [habitId] = useQueryState("habit");
  const timeZone = useTimezone();
  const confirm = useConfirm();

  const handleDelete = async (h: Habit, entryCount: number) => {
    const ok = await confirm({
      title: `Delete "${h.name}"?`,
      description:
        entryCount > 0
          ? `This permanently removes the habit and its ${entryCount} logged ${entryCount === 1 ? "day" : "days"}. To keep the history, archive it instead.`
          : "This permanently removes the habit. To keep it around, archive it instead.",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    // Gone from the list at once; a refused or lost delete brings it back.
    remove(
      removalKey.habit(h.id),
      () => deleteHabitAction(h.id),
      () => toast.success("Habit deleted"),
    );
  };
  const td = iso(new Date(), timeZone);

  // Optimistic entries: the checkbox / heat cell / streaks update instantly,
  // then reconcile when the server action + revalidation returns.
  // Mirrors the server rule: a period reads as done when ANY entry falls in it,
  // so undoing clears the whole range rather than a single date.
  const [optimisticEntries, applyToggle] = useOptimistic(
    habitEntries,
    (
      state: HabitEntry[],
      t: {
        habitId: string;
        start: string;
        end: string;
        markDate: string;
        done: boolean;
      },
    ) => {
      const inRange = (e: HabitEntry) =>
        e.habitId === t.habitId && e.date >= t.start && e.date <= t.end;
      if (!t.done) return state.filter((e) => !inRange(e));
      return state.some(inRange)
        ? state
        : [
            ...state,
            {
              id: `optimistic:${t.habitId}:${t.markDate}`,
              userId: "optimistic",
              habitId: t.habitId,
              date: t.markDate,
              done: true,
            },
          ];
    },
  );

  const entriesFor = (id: string) =>
    new Set(
      optimisticEntries.filter((e) => e.habitId === id).map((e) => e.date),
    );

  const togglePeriod = (
    id: string,
    period: { start: string; end: string; markDate: string },
  ) => {
    const done = !optimisticEntries.some(
      (e) => e.habitId === id && e.date >= period.start && e.date <= period.end,
    );
    startTransition(async () => {
      applyToggle({ habitId: id, ...period, done });
      await trySave(() => toggleHabitPeriod({ habitId: id, ...period, done }));
    });
  };

  // Once for each habit opened by a link: `habits` is new after every save, and following it would scroll back each time.
  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    if (!habitId || scrolledTo.current === habitId) return;
    const card = document.getElementById(`habit-${habitId}`);
    if (!card) return;
    scrolledTo.current = habitId;
    card.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [habitId, habits]);

  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <>
      <Topbar
        title="Habits"
        dayPct={stats.dayPct}
        habitsLabel={stats.habitsLabel}
        topStreak={stats.topStreak}
        birthDate={birthDate}
        lifeSpanYears={lifeSpanYears}
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-0.5 pb-6 animate-pumma-view">
        <div className="mb-4 hidden items-center gap-3 lg:flex">
          <span className="font-mono text-[11px] text-faint">
            {stats.habitsLabel} done today · best streak {stats.topStreak}🔥
          </span>
        </div>
        <DndContext
          id="habits"
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
        >
          <SortableContext
            items={ordered.map((h) => h.id)}
            strategy={rectSortingStrategy}
          >
            <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
              {ordered.map((h) => {
                const expanded = expandedId === h.id;
                const set = entriesFor(h.id);
                const frequency = normalizeHabitFrequency(h.frequency.type);
                // The checkbox reflects the habit's OWN period, not just today —
                // for a weekly habit, "done" means done somewhere this week.
                const period = currentHabitPeriod(
                  frequency,
                  weekStart,
                  td,
                  timeZone,
                );
                const doneToday = [...set].some(
                  (d) => d >= period.start && d <= period.end,
                );
                const linkedGoals = goals.filter((g) =>
                  h.goalIds.includes(g.id),
                );
                const availableGoals = goals.filter(
                  (g) => !h.goalIds.includes(g.id),
                );
                return (
                  <SortableHabitCard
                    key={h.id}
                    id={h.id}
                    className={cn(
                      "flex min-h-[168px] flex-col gap-3 rounded-[13px] border border-border bg-surface p-4 hover:border-faint2 max-lg:min-h-0 max-lg:gap-1.5 max-lg:p-3",
                      h.archived && "opacity-45",
                      habitId === h.id && "ring-2 ring-habits/35",
                    )}
                  >
                    <div
                      className={cn(
                        "flex items-start gap-2.5",
                        !expanded && "max-lg:items-center",
                      )}
                    >
                      <button
                        type="button"
                        aria-label={h.name}
                        aria-pressed={doneToday}
                        onClick={() =>
                          togglePeriod(h.id, { ...period, markDate: td })
                        }
                        className={cn(
                          "mt-0.5 flex h-[22px] max-lg:mt-0 w-[22px] shrink-0 items-center justify-center rounded-md border-2",
                          doneToday ? "border-none bg-habits" : "border-border",
                        )}
                      >
                        {doneToday && (
                          <Check
                            className="h-[13px] w-[13px] text-white"
                            strokeWidth={3.2}
                          />
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 max-lg:flex-col max-lg:items-stretch">
                          <HabitName id={h.id} name={h.name} />
                          <select
                            aria-label="Habit frequency"
                            className={cn(
                              "shrink-0 rounded-md border border-border bg-surface px-2 py-1 font-mono text-[10px] text-muted outline-none focus:border-faint",
                              !expanded && "max-lg:hidden",
                            )}
                            value={frequency}
                            onChange={(e) =>
                              startTransition(async () => {
                                const type = e.target
                                  .value as HabitFrequencyType;
                                await trySave(() =>
                                  updateHabitFrequencyAction(h.id, { type }),
                                );
                              })
                            }
                          >
                            <option value="daily">
                              {habitFrequencyLabel("daily")}
                            </option>
                            <option value="weekly">
                              {habitFrequencyLabel("weekly")}
                            </option>
                            <option value="monthly">
                              {habitFrequencyLabel("monthly")}
                            </option>
                          </select>
                        </div>
                        <div className={expanded ? undefined : "max-lg:hidden"}>
                          {frequency === "daily" && (
                            <div className="mt-2">
                              <HabitDayPicker
                                days={h.frequency.days}
                                weekStart={weekStart}
                                disabled={pending}
                                onChange={(days) =>
                                  startTransition(async () => {
                                    await trySave(() =>
                                      updateHabitFrequencyAction(h.id, {
                                        type: "daily",
                                        days,
                                      }),
                                    );
                                  })
                                }
                              />
                            </div>
                          )}
                          <div className="mt-2">
                            <GoalMultiLinkField
                              label="Goals"
                              items={linkedGoals.map((g) => ({
                                id: g.id,
                                title: g.title,
                              }))}
                              available={availableGoals.map((g) => ({
                                id: g.id,
                                title: g.title,
                              }))}
                              dotShape="diamond"
                              onAttach={(goalId) =>
                                startTransition(async () => {
                                  await trySave(() =>
                                    attachHabitToGoal(h.id, goalId),
                                  );
                                })
                              }
                              onDetach={(goalId) =>
                                startTransition(async () => {
                                  await trySave(() =>
                                    detachHabitFromGoal(h.id, goalId),
                                  );
                                })
                              }
                            />
                          </div>
                          <div className="mt-2">
                            <EntityTagRow
                              entity="habit"
                              entityId={h.id}
                              tags={tags}
                              selectedTagIds={h.tagIds}
                            />
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-center gap-1 self-start">
                        <button
                          type="button"
                          className="flex size-9 items-center justify-center rounded-lg border border-border bg-surface2 text-muted lg:hidden"
                          aria-label={`Options for ${h.name}`}
                          aria-expanded={expanded}
                          onClick={() => setExpandedId(expanded ? null : h.id)}
                        >
                          <ChevronDown
                            className={cn("size-4", expanded && "rotate-180")}
                          />
                        </button>
                        <div
                          className={cn(
                            "flex flex-col items-center gap-1",
                            !expanded && "max-lg:hidden",
                          )}
                        >
                          <Switch
                            checked={!h.archived}
                            onCheckedChange={(active) => {
                              if (active === !h.archived) return;
                              startTransition(async () => {
                                await trySave(() =>
                                  archiveHabit(h.id, !active),
                                );
                              });
                            }}
                            aria-label={
                              h.archived ? "Enable habit" : "Disable habit"
                            }
                          />
                          <span className="font-mono text-[9px] text-faint">
                            {h.archived ? "off" : "on"}
                          </span>
                          <DeleteButton
                            onClick={() => handleDelete(h, set.size)}
                            label={`Delete habit ${h.name}`}
                            className="mt-0.5"
                          />
                        </div>
                      </div>
                    </div>

                    <HabitHeatStrip
                      habit={h}
                      entries={set}
                      visibility={habitVisibility}
                      weekStart={weekStart}
                      onToggleCell={(cell) =>
                        togglePeriod(h.id, {
                          start: cell.periodStart,
                          end: cell.periodEnd,
                          markDate: cell.toggleDate,
                        })
                      }
                      className="min-h-[52px] flex-1 content-start max-lg:min-h-0"
                    />

                    <div className="flex items-center gap-5 border-t border-border2 pt-2.5 max-lg:gap-3 max-lg:pt-1.5 max-lg:[&>div]:flex max-lg:[&>div]:items-center max-lg:[&>div]:gap-1 max-lg:[&_.text-lg]:text-sm">
                      <div className="text-center">
                        <div className="text-lg font-extrabold text-habits">
                          {habitStreak(
                            frequency,
                            set,
                            weekStart,
                            td,
                            h.frequency,
                          )}
                        </div>
                        <div className="font-mono text-[9px] text-faint">
                          STREAK
                        </div>
                      </div>
                      <div className="text-center">
                        <div className="text-lg font-extrabold">
                          {habitBestStreak(
                            frequency,
                            set,
                            weekStart,
                            h.frequency,
                          )}
                        </div>
                        <div className="font-mono text-[9px] text-faint">
                          BEST
                        </div>
                      </div>
                      <span className="ml-auto font-mono text-[9px] uppercase tracking-wide text-faint">
                        {habitFrequencyLabel(frequency)}
                      </span>
                    </div>
                  </SortableHabitCard>
                );
              })}
            </div>
          </SortableContext>
        </DndContext>
      </div>
    </>
  );
}

/** Habit title that edits in place: click to focus, Enter/blur to save. */
function HabitName({ id, name }: { id: string; name: string }) {
  const [draft, setDraft, flush, cancel] = useAutosaveDraft(
    name,
    id,
    useCallback(
      (habitId: string, next: string) => renameHabit(habitId, next),
      [],
    ),
    { delay: null, required: true },
  );

  return (
    <EditableTitle
      value={draft}
      onChange={setDraft}
      onCommit={flush}
      onCancel={cancel}
      maxLength={200}
      ariaLabel="Habit name"
      wrapperClassName="min-w-0 flex-1 max-lg:flex-none max-lg:min-h-9"
      className="py-0.5 text-[14.5px] font-semibold text-ink"
      iconClassName="h-3 w-3"
    />
  );
}

/**
 * A habit card you can pick up.
 *
 * The card's inert surface is the handle rather than a grip in a corner —
 * there is plenty of it, and `cursor-grab` says so. What the surface must not
 * swallow is the card's own controls: unlike a goal card, a habit card is a
 * live editor, and a drag started inside the rename field would take the card
 * with it instead of selecting text. So the drag listeners ignore any event
 * that begins on something interactive.
 *
 * Touch uses a hold delay rather than `touch-action: none`, so a finger
 * dragged across a card still scrolls the page — these cards are tall enough
 * that there would be nowhere else to put the finger.
 */
const INTERACTIVE =
  "input, textarea, select, button, a, label, [contenteditable='true']";
function SortableHabitCard({
  id,
  className,
  children,
}: {
  id: string;
  className?: string;
  children: React.ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const dragListeners = Object.fromEntries(
    Object.entries(listeners ?? {}).map(([name, handler]) => [
      name,
      (event: React.SyntheticEvent) => {
        const target = event.target as HTMLElement | null;
        const control = target?.closest?.(INTERACTIVE);
        if (control && control !== event.currentTarget) return;
        (handler as (e: React.SyntheticEvent) => void)(event);
      },
    ]),
  );

  // `role="group"` overrides dnd-kit's default `role="button"`: the card holds
  // a text field, a select and a row of toggles, and a button cannot contain
  // those.
  return (
    <div
      ref={setNodeRef}
      id={`habit-${id}`}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        touchAction: "manipulation",
      }}
      className={cn(
        className,
        "cursor-grab active:cursor-grabbing",
        isDragging && "z-10 opacity-80 shadow-lg",
      )}
      {...attributes}
      role="group"
      {...dragListeners}
    >
      {children}
    </div>
  );
}
