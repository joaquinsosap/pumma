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
      "Point at a task",
      "Everything it waits for and everything that waits for it lights up.",
    ],
    [
      "Drag a task",
      "To other days, or to another tag. What comes after it moves along. At the bottom it has no days at all.",
    ],
    ["Drag its ends", "It starts or ends on another day."],
    [
      "Drag its flag",
      "The day it is due. The bar stays, and moving the bar leaves the flag. Red stripes are the days past it.",
    ],
    [
      "A dashed bar",
      "It has a due date and no days to work on it yet. Drag it to give it some.",
    ],
    [
      "Drag its round dot",
      "Onto another task: that one comes after it. Click an arrow to cut it.",
    ],
    ["Drag a tag's name", "The whole tag moves to other days."],
    [
      "Drag an empty spot",
      "To see other days. With ⇧ you draw around several tasks.",
    ],
    [
      "Arrow keys",
      "Walk from task to task. ⌥ with an arrow moves it a day, and with ⇧ too it gets longer or shorter.",
    ],
    [
      "⌘ and scroll",
      "Closer or farther. The strip at the bottom shows how busy each day is.",
    ],
    ["⌘Z", "Takes the last move back."],
  ],
  venn: [
    [
      "Drag a tag",
      "Into another category, or where two circles cross: then both have it.",
    ],
    [
      "Between two circles",
      "Hold a tag there and they open up a place they share.",
    ],
    ["Drag a circle", "Its tags come along and the others make room."],
    ["Drag a dot", "A dot is a task. Drop it in another tag, or on a day."],
    ["Point at a tag", "Lines show the tags it has tasks in common with."],
    ["Click a circle's name", "Another name, another color, or remove it."],
    ["Double click a tag", "Its cards, on the map."],
    [
      "Arrow keys",
      "Walk from task to task. ⌥ with an arrow moves it to the next tag.",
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
