"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Trash2 } from "@/components/icons";
import { buildMonthCells, MonthCells } from "@/components/shell/MonthCells";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { ColorSwatch } from "@/components/ui/color-swatch";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { isReservedTagName } from "@/lib/omni-reserved";
import { CATEGORY_NAME_MAX, nameIsTaken } from "@/lib/project-categories";
import type { ProjectCategory } from "@/lib/schemas";
import { TAG_PALETTE } from "@/lib/types";

/** A small window beside something the engine drew, which React has no element of. */
function Beside({
  rect,
  onClose,
  label,
  align,
  className,
  children,
}: {
  rect: DOMRect;
  onClose: () => void;
  label: string;
  align: "center" | "end";
  className?: string;
  children: ReactNode;
}) {
  const anchor = useMemo(
    () => ({ current: { getBoundingClientRect: () => rect } }),
    [rect],
  );
  return (
    <Popover open onOpenChange={(open) => !open && onClose()}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        align={align}
        collisionPadding={10}
        aria-label={label}
        className={className}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

const ARROW =
  "flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-hover hover:text-ink";

/** A month, to give a day to what was dropped on "Pick a day". */
export function PickDay({
  rect,
  value,
  today,
  onPick,
  onClose,
}: {
  rect: DOMRect;
  value: string | null;
  today: string;
  onPick: (day: string | null) => void;
  onClose: () => void;
}) {
  const timeZone = useTimezone();
  const [y, m] = (value ?? today).split("-").map(Number);
  const [shown, setShown] = useState({ year: y, month: m - 1 });
  const { monthLabel, cells } = buildMonthCells(
    shown.year,
    shown.month,
    timeZone,
  );
  const shift = (by: number) => {
    const d = new Date(shown.year, shown.month + by, 1);
    setShown({ year: d.getFullYear(), month: d.getMonth() });
  };
  const pick = (day: string | null) => {
    onPick(day);
    onClose();
  };
  return (
    <Beside
      rect={rect}
      onClose={onClose}
      label="Pick a day"
      align="center"
      className="w-[268px] p-0"
    >
      <div className="flex items-center gap-1 border-b border-border2 px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-[13px] font-bold">
          {monthLabel}
        </span>
        <button
          type="button"
          onClick={() => shift(-1)}
          aria-label="Previous month"
          className={ARROW}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => shift(1)}
          aria-label="Next month"
          className={ARROW}
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
      <MonthCells cells={cells} selected={value} today={today} onPick={pick} />
      <button
        type="button"
        onClick={() => pick(null)}
        className="w-full border-t border-border2 py-2 text-[12px] font-semibold text-muted hover:bg-hover hover:text-ink"
      >
        No day
      </button>
    </Beside>
  );
}

/** One name to type, and what is wrong with it. */
function NameForm({
  label,
  max,
  first = "",
  button,
  wrongWith,
  onName,
}: {
  label: string;
  max: number;
  first?: string;
  button: string;
  /** Why this can't be the name, or null. */
  wrongWith: (text: string) => string | null;
  onName: (text: string) => void;
}) {
  const [text, setText] = useState(first);
  const wrong = text.trim() ? wrongWith(text) : null;
  const ready = text.trim() !== "" && !wrong;
  return (
    <>
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onName(text);
        }}
      >
        <Input
          autoFocus
          value={text}
          maxLength={max}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setText(e.target.value)}
          placeholder={label}
          aria-label={label}
          className="h-9 w-[210px]"
        />
        <button
          type="submit"
          disabled={!ready}
          className="h-9 cursor-pointer rounded-lg bg-primary px-3.5 text-[12.5px] font-bold text-background disabled:cursor-not-allowed disabled:opacity-50"
        >
          {button}
        </button>
      </form>
      {wrong && (
        <p
          role="alert"
          className="mt-1.5 px-1 text-[12px] text-[var(--prio-high-ink)]"
        >
          {wrong}
        </p>
      )}
    </>
  );
}

const TAG_MAX = 40;
const asTag = (text: string) =>
  text.trim().toLowerCase().replace(/^#+/, "").replace(/\s+/g, "-");

/** The name of a tag being made, for the cards let go on the well. Null: thought better of it. */
export function NameTag({
  rect,
  onName,
}: {
  rect: DOMRect;
  onName: (name: string | null) => void;
}) {
  return (
    <Beside
      rect={rect}
      onClose={() => onName(null)}
      label="Name of the tag"
      align="end"
      className="p-2"
    >
      <NameForm
        label="Name of the tag"
        max={TAG_MAX}
        button="Make it"
        wrongWith={(text) => {
          const name = asTag(text);
          if (!name) return "A name needs a letter or a number";
          return isReservedTagName(name)
            ? `The bar already uses the word "${name}"`
            : null;
        }}
        onName={(text) => onName(asTag(text))}
      />
    </Beside>
  );
}

const TAKEN = "Another category has that name";

/** The name of a category being made. Null: thought better of it. */
export function NameCategory({
  rect,
  categories,
  onName,
}: {
  rect: DOMRect;
  categories: ProjectCategory[];
  onName: (name: string | null) => void;
}) {
  return (
    <Beside
      rect={rect}
      onClose={() => onName(null)}
      label="Name of the category"
      align="end"
      className="p-2"
    >
      <NameForm
        label="Name of the category"
        max={CATEGORY_NAME_MAX}
        button="Make it"
        wrongWith={(text) => (nameIsTaken(categories, text) ? TAKEN : null)}
        onName={(text) => onName(text.trim())}
      />
    </Beside>
  );
}

/** Another name or colour for a category, or no more of it. */
export function EditCategory({
  rect,
  category,
  categories,
  onChange,
  onRemove,
  onClose,
}: {
  rect: DOMRect;
  category: ProjectCategory;
  categories: ProjectCategory[];
  onChange: (some: Partial<Pick<ProjectCategory, "name" | "color">>) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const { id, name, color } = category;
  return (
    <Beside
      rect={rect}
      onClose={onClose}
      label={`Category ${name}`}
      align="center"
      className="p-2"
    >
      <NameForm
        label="Name of the category"
        max={CATEGORY_NAME_MAX}
        first={name}
        button="Save"
        wrongWith={(text) => (nameIsTaken(categories, text, id) ? TAKEN : null)}
        onName={(text) => {
          if (text.trim() !== name) onChange({ name: text.trim() });
          onClose();
        }}
      />
      <div className="mt-2.5 flex items-center gap-2 px-1 pb-0.5">
        {TAG_PALETTE.map((c, i) => (
          <ColorSwatch
            key={c}
            color={c}
            picked={c === color}
            title={`Color ${i + 1}`}
            onClick={() => c !== color && onChange({ color: c })}
            className="h-6 w-6"
          />
        ))}
        <button
          type="button"
          onClick={() => {
            onRemove();
            onClose();
          }}
          className="ml-auto flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[12px] font-semibold text-[var(--prio-high-ink)] hover:bg-hover"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Remove
        </button>
      </div>
    </Beside>
  );
}
