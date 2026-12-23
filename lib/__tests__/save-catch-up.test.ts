// A real Response and a stand-in window: the watcher only touches fetch, history, popstate and the address.
import { ACTION_HEADER } from "next/dist/client/components/app-router-headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Module = typeof import("@/lib/save-catch-up");

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A response whose body stays open until `end`, because the page comes in the body. */
function openResponse(status = 200) {
  let end = () => {};
  let fail = () => {};
  const body = new ReadableStream({
    start(controller) {
      end = () => controller.close();
      fail = () => controller.error(new Error("connection dropped"));
    },
  });
  return { res: new Response(body, { status }), end: () => end(), fail: () => fail() };
}

describe("the save watcher", () => {
  let mod: Module;
  let refresh: ReturnType<typeof vi.fn<() => void>>;
  let answers: Array<(res: Response) => void>;
  let losses: Array<(err: Error) => void>;
  let fetchSpy: ReturnType<typeof vi.fn>;
  let realPush: ReturnType<typeof vi.fn>;
  let realReplace: ReturnType<typeof vi.fn>;
  let onPopState: () => void;
  let win: {
    fetch: typeof fetch;
    history: Pick<History, "pushState" | "replaceState">;
    addEventListener: (type: string, fn: () => void) => void;
    location: { href: string };
  };

  beforeEach(async () => {
    vi.resetModules();
    answers = [];
    losses = [];
    fetchSpy = vi.fn(
      () =>
        new Promise<Response>((resolve, reject) => {
          answers.push(resolve);
          losses.push(reject);
        }),
    );
    realPush = vi.fn();
    realReplace = vi.fn();
    win = {
      fetch: fetchSpy as unknown as typeof fetch,
      history: {
        pushState: realPush as unknown as History["pushState"],
        replaceState: realReplace as unknown as History["replaceState"],
      },
      addEventListener: (type, fn) => {
        if (type === "popstate") onPopState = fn;
      },
      location: { href: "http://x/tasks" },
    };
    vi.stubGlobal("window", win);
    mod = await import("@/lib/save-catch-up");
    refresh = vi.fn<() => void>();
    mod.watchSaves(refresh);
  });

  afterEach(() => vi.unstubAllGlobals());

  const save = () =>
    win.fetch("/tasks", { method: "POST", headers: { [ACTION_HEADER]: "abc" } });
  const moveAddress = (url = "/tasks?task=1") =>
    win.history.replaceState(null, "", url);

  async function answerLast(status = 200) {
    const open = openResponse(status);
    answers[answers.length - 1](open.res);
    await tick();
    return open;
  }

  it("asks for the page when the address is written during a save, once the body is in", async () => {
    void save();
    moveAddress();
    const { end } = await answerLast();
    expect(refresh).not.toHaveBeenCalled();
    end();
    await tick();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("catches an address write while the page is still coming", async () => {
    void save();
    const { end } = await answerLast();
    moveAddress();
    end();
    await tick();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("asks for nothing when the address stayed put", async () => {
    void save();
    const { end } = await answerLast();
    end();
    await tick();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("asks for nothing when the address moved with no save out", async () => {
    moveAddress();
    void save();
    const { end } = await answerLast();
    end();
    await tick();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("catches an address that came back to where it started", async () => {
    void save();
    moveAddress("/tasks?task=1");
    moveAddress("/tasks");
    const { end } = await answerLast();
    end();
    await tick();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("ignores Next's own history calls, which throw nothing away", async () => {
    void save();
    win.history.replaceState({ __NA: true }, "", "/tasks");
    win.history.pushState({ _N: true }, "", "/tasks");
    win.history.replaceState(null, "");
    const { end } = await answerLast();
    end();
    await tick();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("counts back and forward", async () => {
    void save();
    onPopState();
    const { end } = await answerLast();
    end();
    await tick();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("counts a pushed address as well as a replaced one", async () => {
    void save();
    win.history.pushState(null, "", "/notes");
    const { end } = await answerLast();
    end();
    await tick();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("still makes the real write, whoever asked", () => {
    moveAddress("/tasks?task=9");
    expect(realReplace).toHaveBeenCalledExactlyOnceWith(null, "", "/tasks?task=9");
    win.history.pushState({ __NA: true }, "", "/notes");
    expect(realPush).toHaveBeenCalledExactlyOnceWith({ __NA: true }, "", "/notes");
  });

  it("waits for the last of two saves", async () => {
    void save();
    void save();
    moveAddress();
    const first = openResponse();
    answers[0](first.res);
    await tick();
    first.end();
    await tick();
    expect(refresh).not.toHaveBeenCalled();
    const second = openResponse();
    answers[1](second.res);
    await tick();
    second.end();
    await tick();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("asks for nothing after a lost save, since a refresh with no connection leaves the page", async () => {
    const lost = save();
    moveAddress();
    losses[0](new TypeError("Failed to fetch"));
    await expect(lost).rejects.toThrow("Failed to fetch");
    expect(refresh).not.toHaveBeenCalled();

    void save();
    const { end } = await answerLast();
    end();
    await tick();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("asks for nothing after a server error, which a refresh would turn into a full reload", async () => {
    void save();
    moveAddress();
    const { end } = await answerLast(500);
    end();
    await tick();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("asks for nothing when the body breaks off", async () => {
    void save();
    moveAddress();
    const { fail } = await answerLast();
    fail();
    await tick();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("hands back the response with its body unread, for Next", async () => {
    const out = save();
    const open = openResponse();
    answers[0](open.res);
    const res = await out;
    open.end();
    await tick();
    expect(res.bodyUsed).toBe(false);
    await expect(res.text()).resolves.toBe("");
  });

  it("leaves every other request alone", async () => {
    moveAddress();
    void win.fetch("/x");
    void win.fetch("/x", { method: "POST" });
    void win.fetch("/x", { headers: { [ACTION_HEADER]: "abc" } });
    moveAddress();
    answers.forEach((answer) => answer(new Response("")));
    await tick();
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("asks once when the save got there first", async () => {
    void save();
    moveAddress();
    const { end } = await answerLast();
    mod.catchUpNow();
    expect(refresh).toHaveBeenCalledOnce();
    end();
    await tick();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("asks again for a later save that also lost its page", async () => {
    void save();
    moveAddress();
    const first = await answerLast();
    first.end();
    await tick();

    void save();
    moveAddress("/tasks?task=2");
    const second = await answerLast();
    second.end();
    await tick();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("goes on only once however often it is called", () => {
    const patched = win.history.replaceState;
    mod.watchSaves(refresh);
    expect(win.history.replaceState).toBe(patched);
  });

  it("uses the latest handler it was given", async () => {
    const later = vi.fn<() => void>();
    mod.watchSaves(later);
    void save();
    moveAddress();
    const { end } = await answerLast();
    end();
    await tick();
    expect(later).toHaveBeenCalledOnce();
    expect(refresh).not.toHaveBeenCalled();
  });

  describe("the mark", () => {
    it("changes on a write, even back to the same address", () => {
      const before = mod.urlMark();
      moveAddress("/tasks");
      expect(mod.urlMark()).not.toBe(before);
    });

    it("changes on a navigation, which writes nothing through us", () => {
      const before = mod.urlMark();
      win.location.href = "http://x/notes";
      expect(mod.urlMark()).not.toBe(before);
    });

    it("stays put otherwise", () => {
      const before = mod.urlMark();
      win.history.replaceState({ __NA: true }, "", "/tasks");
      expect(mod.urlMark()).toBe(before);
    });
  });
});

describe("a page asked for with no connection", () => {
  let asked: Array<{
    answer: (res: Response) => void;
    lose: (err: Error) => void;
  }>;
  let fetchSpy: ReturnType<typeof vi.fn>;
  let serverIsBack: () => void;
  /** What the health check says right now. */
  let up: boolean;
  let win: { fetch: typeof fetch } & Record<string, unknown>;

  beforeEach(async () => {
    vi.resetModules();
    asked = [];
    up = false;
    fetchSpy = vi.fn(
      () =>
        new Promise<Response>((answer, lose) => {
          asked.push({ answer, lose });
        }),
    );
    win = {
      fetch: fetchSpy as unknown as typeof fetch,
      history: { pushState: vi.fn(), replaceState: vi.fn() },
      addEventListener: () => {},
      location: { href: "http://x/tasks" },
    };
    vi.stubGlobal("window", win);
    // The wait itself is lost-connection's, tested there: here it ends when the test says.
    vi.doMock("@/lib/lost-connection", async (original) => ({
      ...(await original<typeof import("@/lib/lost-connection")>()),
      serverAnswers: async () => up,
      whenServerAnswers: () =>
        new Promise<void>((resolve) => {
          serverIsBack = resolve;
        }),
    }));
    const mod = await import("@/lib/save-catch-up");
    mod.watchSaves(() => {});
  });

  afterEach(() => {
    vi.doUnmock("@/lib/lost-connection");
    vi.unstubAllGlobals();
  });

  const page = (headers: Record<string, string> = {}) =>
    win.fetch("/notes?_rsc=1", { headers: { RSC: "1", ...headers } });
  const lost = () => new TypeError("Failed to fetch");

  it("waits for the server and asks again, where Next would leave for the browser's error screen", async () => {
    const out = page();
    asked[0].lose(lost());
    await tick();
    expect(fetchSpy).toHaveBeenCalledOnce();

    serverIsBack();
    await tick();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    asked[1].answer(new Response("the page"));
    await expect((await out).text()).resolves.toBe("the page");
  });

  it("keeps waiting when the server goes again before the page comes", async () => {
    const out = page();
    asked[0].lose(lost());
    await tick();
    serverIsBack();
    await tick();
    asked[1].lose(lost());
    await tick();
    serverIsBack();
    await tick();
    asked[2].answer(new Response("the page"));
    expect((await out).ok).toBe(true);
  });

  it("waits out a deploy, when a proxy answers for the app", async () => {
    const out = page();
    asked[0].answer(new Response("Bad Gateway", { status: 502 }));
    await tick();
    serverIsBack();
    await tick();
    asked[1].answer(new Response("the page"));
    expect((await out).status).toBe(200);
  });

  it("asks once more after a blip, when the server answers straight away", async () => {
    up = true;
    const out = page();
    asked[0].lose(lost());
    await tick();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    asked[1].answer(new Response("the page"));
    await expect((await out).text()).resolves.toBe("the page");
  });

  it("hands Next a page that fails while the server answers: a redirect to another site fails the same way", async () => {
    up = true;
    const out = page();
    asked[0].lose(lost());
    await tick();
    asked[1].lose(lost());
    await expect(out).rejects.toThrow("Failed to fetch");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("hands Next a proxy's answer once the server itself answers and the page still does not", async () => {
    up = true;
    const out = page();
    asked[0].answer(new Response("Bad Gateway", { status: 502 }));
    await tick();
    asked[1].answer(new Response("Bad Gateway", { status: 502 }));
    expect((await out).status).toBe(502);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  describe("and left before it came", () => {
    const TREE = { "Next-Router-State-Tree": encodeURIComponent('["",{},null,"refetch"]') };
    const goTo = (path: string) => {
      (win.location as { href: string }).href = "http://x" + path;
      (win.history as History).pushState(null, "", path);
    };

    it("is asked for again on the way back, and the late answer never reaches the screen", async () => {
      goTo("/notes");
      const out = page(TREE);
      let came = false;
      void out.then(() => (came = true));
      goTo("/projects");
      asked[0].answer(new Response("late"));
      await tick();
      expect(came).toBe(false);
      expect(fetchSpy).toHaveBeenCalledOnce();

      goTo("/notes");
      await tick();
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      asked[1].answer(new Response("fresh"));
      await expect((await out).text()).resolves.toBe("fresh");
    });

    it("is still held when the server was away in between", async () => {
      goTo("/notes");
      const out = page(TREE);
      let came = false;
      void out.then(() => (came = true));
      asked[0].lose(lost());
      await tick();
      goTo("/projects");
      serverIsBack();
      await tick();
      asked[1].answer(new Response("late"));
      await tick();
      expect(came).toBe(false);
    });

    it("goes to Next when a click asked for it: Next drops that one itself", async () => {
      goTo("/tasks");
      const out = page();
      goTo("/projects");
      asked[0].answer(new Response("the page"));
      await expect((await out).text()).resolves.toBe("the page");
    });
  });

  it("holds again after an outage ends and the page is lost once more", async () => {
    const out = page();
    asked[0].lose(lost());
    await tick();
    up = true;
    serverIsBack();
    await tick();
    asked[1].lose(lost());
    await tick();
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    asked[2].answer(new Response("the page"));
    expect((await out).ok).toBe(true);
  });

  it("hands Next the app's own answer, whatever it says", async () => {
    const out = page();
    asked[0].answer(new Response("not found", { status: 404 }));
    expect((await out).status).toBe(404);
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("lets a prefetch fail: it was a guess", async () => {
    const out = page({ "Next-Router-Prefetch": "1" });
    asked[0].lose(lost());
    await expect(out).rejects.toThrow("Failed to fetch");
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("hands Next anything that isn't the connection", async () => {
    const out = page();
    asked[0].lose(new DOMException("The user aborted a request.", "AbortError"));
    await expect(out).rejects.toThrow("aborted");
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("fails a save a proxy answered for like one with no answer, and never sends it twice", async () => {
    const out = win.fetch("/tasks", {
      method: "POST",
      headers: { [ACTION_HEADER]: "abc" },
    });
    asked[0].answer(new Response("Bad Gateway", { status: 502 }));
    await expect(out).rejects.toThrow("Failed to fetch");
    await tick();
    expect(fetchSpy).toHaveBeenCalledOnce();
  });
});
