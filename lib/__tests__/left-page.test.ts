import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("a page left while it loads", () => {
  let mod: typeof import("@/lib/left-page");
  const address = { href: "", origin: "http://x" };

  /** Back, forward, or a write by the app. */
  const goTo = (path: string) => {
    address.href = "http://x" + path;
    mod.addressTaken();
  };
  /** Next, once it drew the page a click asked for. */
  const drawn = (path: string) => {
    address.href = "http://x" + path;
    mod.pageDrawn();
  };
  /** True once the wait is over. */
  const isOver = async (wait: Promise<void> | null) => {
    let over = false;
    void wait?.then(() => (over = true));
    await Promise.resolve();
    await Promise.resolve();
    return over;
  };

  beforeEach(async () => {
    vi.resetModules();
    vi.stubGlobal("window", { location: address });
    mod = await import("@/lib/left-page");
    goTo("/tasks?life=both");
  });

  afterEach(() => vi.unstubAllGlobals());

  it("keeps the answer when nobody moved", () => {
    expect(mod.watchLeaving("http://x/tasks?_rsc=1")()).toBeNull();
  });

  it("holds the answer of a page that was left, until somebody is back on it", async () => {
    const left = mod.watchLeaving("http://x/tasks?_rsc=1");
    goTo("/projects");
    const wait = left();
    expect(wait).not.toBeNull();
    expect(await isOver(wait)).toBe(false);
    goTo("/goals");
    expect(await isOver(wait)).toBe(false);
    goTo("/tasks?life=both");
    expect(await isOver(wait)).toBe(true);
  });

  it("keeps the answer a click waits for, before and after its address is written", () => {
    mod.headedTo("/projects");
    const left = mod.watchLeaving("/projects?_rsc=1");
    expect(left()).toBeNull();
    drawn("/projects");
    expect(left()).toBeNull();
  });

  it("holds the answer of a click that back took over", () => {
    mod.headedTo("/projects");
    const left = mod.watchLeaving("/projects?_rsc=1");
    goTo("/goals");
    expect(left()).not.toBeNull();
  });

  it("holds the answer of the page a click leaves, though the address has not moved yet", async () => {
    const left = mod.watchLeaving("/tasks?_rsc=1");
    mod.headedTo("/goals?life=both");
    const wait = left();
    expect(wait).not.toBeNull();
    drawn("/goals?life=both");
    expect(await isOver(wait)).toBe(false);
  });

  it("keeps the answer of the last click when the one before it is drawn late", () => {
    mod.headedTo("/projects");
    mod.headedTo("/goals");
    const left = mod.watchLeaving("/goals?_rsc=1");
    drawn("/projects");
    expect(left()).toBeNull();
  });

  it("does not take a link to another site or a mail link for leaving", () => {
    const left = mod.watchLeaving("/tasks?_rsc=1");
    mod.headedTo("https://elsewhere.example/notes");
    mod.headedTo("mailto:someone@example.com");
    expect(left()).toBeNull();
  });

  it("keeps the answer when somebody left and is back already", () => {
    const left = mod.watchLeaving("/tasks?_rsc=1");
    goTo("/projects");
    goTo("/tasks");
    expect(left()).toBeNull();
  });

  it("takes a filter or an open task in the address for the same page", () => {
    const left = mod.watchLeaving("/tasks?life=both&_rsc=1");
    goTo("/tasks?life=both&task=1");
    expect(left()).toBeNull();
  });

  it("ends the wait on a click back to the page, before its address moves", async () => {
    const left = mod.watchLeaving("/tasks?_rsc=1");
    goTo("/projects");
    const wait = left();
    mod.headedTo("/notes");
    expect(await isOver(wait)).toBe(false);
    mod.headedTo("/tasks?life=both");
    expect(await isOver(wait)).toBe(true);
  });

  it("ends every wait for that page, and leaves the others", async () => {
    const tasks = [mod.watchLeaving("/tasks"), mod.watchLeaving("/tasks?tab=all")];
    const notes = mod.watchLeaving("/notes");
    goTo("/projects");
    const waits = tasks.map((left) => left());
    const other = notes();
    goTo("/tasks");
    expect(await isOver(waits[0])).toBe(true);
    expect(await isOver(waits[1])).toBe(true);
    expect(await isOver(other)).toBe(false);
  });
});
