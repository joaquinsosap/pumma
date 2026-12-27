import { describe, expect, it } from "vitest";
import { newLinkToken } from "@/lib/link-token";
import { phoneName, tokenIn } from "@/lib/share/keys";

describe("a phone's code", () => {
  it("holds its key after the #, spaces from a paste and all", () => {
    const token = newLinkToken();
    expect(tokenIn(`https://pumma.test#${token}`)).toBe(token);
    expect(tokenIn(` https://pumma.test#${token}\n`)).toBe(token);
  });

  it("is nothing when it was cut, left empty or is something else", () => {
    const token = newLinkToken();
    for (const code of ["", "https://pumma.test#", token.slice(1), `x#${token}y`, null, 4, "a".repeat(600)]) {
      expect(tokenIn(code)).toBeNull();
    }
  });
});

describe("a phone's name", () => {
  it("comes from its browser, numbered when there is one already", () => {
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)";
    expect(phoneName(iphone, [])).toBe("iPhone");
    expect(phoneName(iphone, ["iPhone", "iPhone 2"])).toBe("iPhone 3");
    expect(phoneName("Mozilla/5.0 (iPad; CPU OS 26_1)", [])).toBe("iPad");
    expect(phoneName("Mozilla/5.0 (Macintosh)", [])).toBe("Phone");
  });
});
