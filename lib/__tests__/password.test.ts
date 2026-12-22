// What can be a password. The sign-in library is given the same two numbers.
import { describe, expect, it } from "vitest";
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  passwordRefusal,
} from "@/lib/auth/password";

describe("passwordRefusal", () => {
  it("takes the shortest and the longest it allows", () => {
    expect(passwordRefusal("x".repeat(PASSWORD_MIN))).toBeNull();
    expect(passwordRefusal("x".repeat(PASSWORD_MAX))).toBeNull();
  });

  it("says the limit when a password is past it", () => {
    expect(passwordRefusal("x".repeat(PASSWORD_MIN - 1))).toContain("10");
    expect(passwordRefusal("x".repeat(PASSWORD_MAX + 1))).toContain("128");
    expect(passwordRefusal("")).toContain("10");
  });
});
