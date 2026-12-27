"use client";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { ViewName } from "./engine/types";

const HOW: Record<ViewName, [what: string, how: string][]> = {
  map: [
    [
      "Drag a card",
      "To another tag, up or down, or onto a day. Throw it and it lands where it was heading.",
    ],
    [
      "Draw around some",
      "Start on an empty spot. Then drag any of them and the rest follow.",
    ],
    [
      "Drag a tag's name",
      "To move the whole tag. Hold it over another name to join the two.",
    ],
    [
      "Double click a name",
      "Only that tag, on the whole page. Esc brings the rest back.",
    ],
    ["Click a day", "The cards of that day light up where they are."],
    [
      "Arrow keys",
      "Walk from card to card. Then T is today, M tomorrow, D starts it, Space finishes it, and ⌥ with an arrow moves it.",
    ],
    ["⌘ and scroll", "Bigger or smaller cards."],
    ["⌘Z", "Takes the last move back."],
  ],
  timeline: [
    [
      "Click a task",
      "Says what it is and what it hangs on, with buttons to open it, move it or mark it done.",
    ],
    [
      "Drag a bar",
      "To other days. What comes after it moves along. Drag its ends to make it longer or shorter.",
    ],
    ["Drag a name", "To another lane, and it gets that tag."],
    [
      "Drag a lane's name",
      "Up or down past the others. Click it to fold the lane.",
    ],
    [
      "The main tags",
      "The buttons beside the project's name. Each one shows only its tasks. The dots after them pick others.",
    ],
    [
      "Link two tasks",
      "Point at a bar and drag one of its round dots onto the line of another task. Click a link to flip it or cut it.",
    ],
    [
      "Pick several",
      "⌘ click their names, or hold ⇧ and draw around them. Then Link in a row, or drag them together.",
    ],
    [
      "A diamond",
      "It has a due date and no days to work on it. Pull its left side to give it some.",
    ],
    [
      "A flag",
      "The day it is due. The bar stays when you drag it. Red stripes are the days past it.",
    ],
    ["No days", "The list of what has no day yet. Drag from it onto one."],
    [
      "Other days",
      "The buttons over the names, an empty spot dragged sideways, or the strip at the bottom. ⌘ and scroll is closer or farther.",
    ],
    [
      "Arrow keys",
      "Walk from task to task. ⌥ with an arrow moves it a day, and with ⇧ too it gets longer or shorter.",
    ],
    ["⌘Z", "Takes the last move back."],
  ],
  venn: [
    [
      "A circle is a tag",
      "Where two cross are the tasks with both. Click a circle's name to pick others.",
    ],
    ["A dot is a task", "Point at it for its title, click it for more."],
    ["Click a part", "The list beside it says every title in it."],
    [
      "Drag a dot",
      "To another part, and it gets the tags of that part. A line of the list works too.",
    ],
    ["⌘Z", "Takes the last move back."],
  ],
};

export function HowTo({ view }: { view: ViewName }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="tool wide-only"
          aria-label="How to move things"
          title="How to move things"
        >
          ?
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[380px] p-4 text-[13px] leading-snug"
      >
        <h2 className="mb-2.5 text-[15px] font-bold">How to move things</h2>
        <dl className="grid grid-cols-[128px_1fr] gap-x-3 gap-y-2">
          {HOW[view].map(([what, how]) => (
            <div key={what} className="contents">
              <dt className="font-semibold">{what}</dt>
              <dd className="m-0 text-muted">{how}</dd>
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  );
}
