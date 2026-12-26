import type { Offer } from "@/lib/improvements/rules";
import type { Improvement } from "@/lib/schemas/improvement";

export const NOW = "2026-12-26T15:00:00.000Z";
export const HOUR = 3600_000;
/** So many hours before NOW, or after it with a minus. */
export const ago = (hours: number) =>
  new Date(Date.parse(NOW) - hours * HOUR).toISOString();

export const offer = (over: Partial<Offer> = {}): Offer => ({
  key: "0a0a0a01",
  title: "Water the plants by itself",
  what: "A plant that dries out gets water without a tap.",
  where: "Garden",
  size: "small",
  link: "https://example.com/plan#water",
  options: [
    { name: "Every morning", line: "At seven, all of them." },
    { name: "When dry", line: "Only the ones that need it." },
  ],
  suggested: 1,
  why: "It wastes no water.",
  taskId: null,
  built: null,
  ...over,
});

export const improvement = (over: Partial<Improvement> = {}): Improvement => ({
  id: "aaaaaaaaaaaaaaaaaaaaaaaa",
  userId: "ana",
  key: "0a0a0a01",
  rev: 1,
  title: "Water the plants by itself",
  what: "A plant that dries out gets water without a tap.",
  where: "Garden",
  size: "small",
  link: "https://example.com/plan#water",
  options: [
    { name: "Every morning", line: "At seven, all of them." },
    { name: "When dry", line: "Only the ones that need it." },
  ],
  suggested: 1,
  why: "It wastes no water.",
  taskId: null,
  pictures: [],
  asked: true,
  state: "waiting",
  question: "",
  pick: null,
  words: "",
  saidIn: null,
  pickedAt: null,
  again: false,
  note: "",
  startedAt: null,
  result: "",
  builtAt: null,
  pushedAt: null,
  seenAt: null,
  refusedAt: null,
  createdAt: ago(12),
  updatedAt: ago(12),
  ...over,
});
