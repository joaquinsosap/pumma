import { describe, expect, it } from "vitest";
import { GET } from "@/app/billing/route";

// A save by somebody whose access ended sends them to /billing, and Next asks
// the app for that page before the browser does.
describe("/billing, asked inside the app", () => {
  it("answers with something Next cannot draw, so the browser goes there itself", () => {
    const answer = GET();
    expect(answer.headers.get("content-type")).toMatch(/^text\/plain/);
    expect(answer.redirected).toBe(false);
    expect(answer.headers.get("location")).toBeNull();
  });
});
