// One thing a helper offers to build next, and what the person said to it.
import { z } from "zod";

export const IMPROVEMENT_STATES = [
  "waiting",
  "picked",
  "building",
  "built",
  "refused",
] as const;

/** How it is now, each option, and how it came out. */
export const PICTURE_SLOTS = ["now", "a", "b", "c", "d", "after"] as const;
export const PICTURE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
] as const;
export const MAX_OPTIONS = 4;

/** A picture's place and size. Its bytes are stored on their own. */
export const improvementPictureSchema = z.object({
  id: z.string(),
  slot: z.enum(PICTURE_SLOTS),
  /** The still of a moving one, for whoever asked for less motion. */
  still: z.boolean().default(false),
  w: z.number().int().min(1),
  h: z.number().int().min(1),
  bytes: z.number().int().min(1),
});

export const improvementSchema = z.object({
  /** Made from the account and the helper's key, so a retry can't make two. */
  _id: z.string(),
  userId: z.string(),
  /** The helper's own id for it. It says nothing. */
  key: z.string(),
  /** One more with every write. A write holds only over the version it read. */
  rev: z.number().int().default(0),

  title: z.string(),
  /** What the person will see change, in a sentence or two. */
  what: z.string().default(""),
  /** The part of the app it is about. */
  where: z.string().default(""),
  size: z.enum(["small", "medium", "big"]).nullable().default(null),
  /** A page that shows more of it. */
  link: z.string().default(""),
  /** The ways to do it. None when there is only one. */
  options: z
    .array(z.object({ name: z.string(), line: z.string().default("") }))
    .max(MAX_OPTIONS)
    .default([]),
  /** The option the helper would take, and why. */
  suggested: z.number().int().nullable().default(null),
  why: z.string().default(""),
  /** The task it comes from. */
  taskId: z.string().nullable().default(null),
  pictures: z.array(improvementPictureSchema).default([]),
  /** False for something fixed without asking: it is only shown. */
  asked: z.boolean().default(true),

  state: z.enum(IMPROVEMENT_STATES).default("waiting"),
  /** What the helper has to know before it can go on. */
  question: z.string().default(""),
  /** The option they picked, counted from 0, which is also the yes to one without options. Null with words alone. */
  pick: z.number().int().min(0).nullable().default(null),
  /** What they said about it themselves. */
  words: z.string().default(""),
  saidIn: z.enum(["page", "chat"]).nullable().default(null),
  /** When they answered. The helper names it back, so it never builds an answer they changed since. */
  pickedAt: z.string().nullable().default(null),
  /** It was built and they want something about it changed. */
  again: z.boolean().default(false),
  /** Why it was not built yet. */
  note: z.string().default(""),
  startedAt: z.string().nullable().default(null),
  /** What was built, in a line. */
  result: z.string().default(""),
  builtAt: z.string().nullable().default(null),
  /** For a change to PUMMA itself: when its code went up. Tells a copy that has it from one that waits for a release. */
  pushedAt: z.string().nullable().default(null),
  /** When they said it looks good. */
  seenAt: z.string().nullable().default(null),
  refusedAt: z.string().nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** The bytes of one picture. They change by being replaced, under another id. */
export type ImprovementPictureDoc = {
  _id: string;
  userId: string;
  improvementId: string;
  type: PictureType;
  size: number;
  bytes: Uint8Array;
  createdAt: string;
};

export type PictureSlot = (typeof PICTURE_SLOTS)[number];
export type PictureType = (typeof PICTURE_TYPES)[number];
export type ImprovementPicture = z.infer<typeof improvementPictureSchema>;
export type ImprovementDoc = z.infer<typeof improvementSchema>;
export type Improvement = Omit<ImprovementDoc, "_id"> & { id: string };
