// A sign-in link must never end somewhere its sender picked.
import { describe, expect, it } from "vitest";
import { nextPath } from "@/lib/auth/next-path";

describe("nextPath", () => {
  it("goes back to the page an invite opens", () => {
    expect(nextPath("/join")).toBe("/join");
  });

  it.each([
    "https://evil.example/join",
    "//evil.example/join",
    "/\\evil.example",
    "/join/../settings",
    "/join?x=1",
    "/settings",
    "javascript:alert(1)",
    "",
    null,
    undefined,
    ["/join"],
  ])("goes nowhere else: %s", (asked) => {
    expect(nextPath(asked)).toBeNull();
  });
});
