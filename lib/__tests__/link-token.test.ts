// The secret in a link that lets somebody in, and what is stored of it.
import { describe, expect, it } from "vitest";
import { fingerprint, isLinkToken, newLinkToken } from "@/lib/link-token";

describe("a link's token", () => {
  it("is never the same twice, and reads back as one", () => {
    const made = Array.from({ length: 50 }, newLinkToken);
    expect(new Set(made).size).toBe(50);
    expect(made.every(isLinkToken)).toBe(true);
  });

  it("is told from anything else before it is looked up", () => {
    const token = newLinkToken();
    for (const other of [
      "",
      token.slice(1),
      `${token}a`,
      `${token.slice(1)} `,
      `${token.slice(1)}/`,
      `${token}\n`,
    ]) {
      expect(isLinkToken(other), JSON.stringify(other)).toBe(false);
    }
  });

  it("can't be read back from what is stored of it", () => {
    const token = newLinkToken();
    expect(fingerprint(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprint(token)).toBe(fingerprint(token));
    expect(fingerprint(token)).not.toBe(fingerprint(newLinkToken()));
  });
});
