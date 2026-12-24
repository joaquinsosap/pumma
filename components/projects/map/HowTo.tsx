"use client";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

const HOW = [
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
] as const;

export function HowTo() {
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
          {HOW.map(([what, how]) => (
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
