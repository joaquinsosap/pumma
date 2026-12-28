import type { CaptureButtonKind } from "@/lib/capture-context";

type Recipe = {
  /** The section colour of what the button makes. */
  color: string;
  /** What the words are made of while the button is pale. */
  ink: string;
  /** How much of each is kept, in percent. The rest is the look's ink: deeper on a light look, paler on a dark one. */
  fillKeep: number;
  inkKeep: number;
};

/** One recipe a kind for every look. `create-key.test.ts` fails when the words stop being readable on one. */
export const CREATE_RECIPES: Record<CaptureButtonKind, Recipe> = {
  task: { color: "--tasks", ink: "--task-ink", fillKeep: 80, inkKeep: 70 },
  habit: { color: "--habits", ink: "--habit-ink", fillKeep: 80, inkKeep: 80 },
  goal: { color: "--goals", ink: "--goal-ink", fillKeep: 80, inkKeep: 80 },
  // Amber is the palest, and has no ink of its own.
  note: { color: "--notes", ink: "--notes", fillKeep: 62, inkKeep: 45 },
  project: {
    color: "--projects",
    ink: "--project-ink",
    fillKeep: 80,
    inkKeep: 80,
  },
};

/** How much of the section colour the pale button and its tile carry, in percent. */
export const PALE = { button: 14, tile: 16 };
/** How much of the words' colour the tile carries on the solid button, in percent. */
export const SOLID_TILE = 22;

const mix = (token: string, keep: number, rest: string) =>
  `color-mix(in oklab, var(${token}) ${keep}%, ${rest})`;

/** The colours of the button that saves a capture: pale while nothing is written, solid once a press creates something. */
export function createColors(kind: CaptureButtonKind, ready: boolean) {
  const { color, ink, fillKeep, inkKeep } = CREATE_RECIPES[kind];
  return ready
    ? {
        background: mix(color, fillKeep, "var(--ink)"),
        words: "var(--floating)",
        tile: mix("--floating", SOLID_TILE, "transparent"),
      }
    : {
        background: mix(color, PALE.button, "transparent"),
        words: mix(ink, inkKeep, "var(--ink)"),
        tile: mix(color, PALE.tile, "transparent"),
      };
}
