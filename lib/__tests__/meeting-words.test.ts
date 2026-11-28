import { describe, it, expect } from "vitest";
import {
  MAX_MEETING_WORDS,
  MAX_MEETING_WORD_LENGTH,
  meetingHidden,
  normalizeMeetingWords,
} from "@/lib/meeting-words";

describe("meetingHidden", () => {
  it("hides a meeting whose title contains a word, whatever its case", () => {
    expect(meetingHidden("Team LUNCH", ["lunch"])).toBe(true);
    expect(meetingHidden("Focus time (blocked)", ["Focus time"])).toBe(true);
  });

  it("ignores accents and extra spaces on both sides", () => {
    expect(meetingHidden("Reunión  de equipo", ["reunion de"])).toBe(true);
    expect(meetingHidden("Reunion de equipo", ["Reunión"])).toBe(true);
  });

  it("keeps a meeting none of the words appear in", () => {
    expect(meetingHidden("Sprint review", ["lunch", "OOO"])).toBe(false);
  });

  it("keeps everything when there are no words, or only blank ones", () => {
    expect(meetingHidden("Lunch", [])).toBe(false);
    expect(meetingHidden("Lunch", ["", "   "])).toBe(false);
  });
});

describe("normalizeMeetingWords", () => {
  it("trims, single-spaces and keeps each word once whatever its case", () => {
    expect(
      normalizeMeetingWords(["  Lunch ", "lunch", "Focus   time", "LUNCH", ""]),
    ).toEqual(["Lunch", "Focus time"]);
  });

  it("treats a word with and without accents as the same word", () => {
    expect(normalizeMeetingWords(["Reunión", "reunion"])).toEqual(["Reunión"]);
  });

  it("caps how many words and how long each one is", () => {
    const many = Array.from({ length: MAX_MEETING_WORDS + 5 }, (_, i) => `w${i}`);
    expect(normalizeMeetingWords(many)).toHaveLength(MAX_MEETING_WORDS);
    const long = "x".repeat(MAX_MEETING_WORD_LENGTH + 20);
    expect(normalizeMeetingWords([long])[0]).toHaveLength(MAX_MEETING_WORD_LENGTH);
  });

  it("reads anything that is not a list of strings as empty", () => {
    expect(normalizeMeetingWords(null)).toEqual([]);
    expect(normalizeMeetingWords("lunch")).toEqual([]);
    expect(normalizeMeetingWords([1, { w: "x" }, "OOO"])).toEqual(["OOO"]);
  });
});
