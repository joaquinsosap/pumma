import { describe, expect, it } from "vitest";
import {
  committedRequired,
  draftFrom,
  fromServer,
  landed,
  nameRefused,
  reverted,
  send,
  sendFailed,
  typed,
  type DraftState,
} from "@/lib/draft-state";

/** Sends what is waiting and returns the state after, failing the test if nothing was waiting. */
function sent(state: DraftState): DraftState {
  const out = send(state);
  if (!out) throw new Error("nothing to send");
  return out.state;
}

describe("text from the server", () => {
  it("shows in the box and is never sent back", () => {
    const state = fromServer(draftFrom("old"), "newer, from a chat");
    expect(state.shown).toBe("newer, from a chat");
    expect(send(state)).toBeNull();
  });

  it("is not sent even after many pages", () => {
    let state = draftFrom("one");
    for (const value of ["two", "three", "four"]) {
      state = fromServer(state, value);
      expect(send(state)).toBeNull();
    }
    expect(state.shown).toBe("four");
  });
});

describe("typing", () => {
  it("sends exactly what was typed, once", () => {
    const state = typed(draftFrom("old"), "mine");
    const out = send(state)!;
    expect(out.value).toBe("mine");
    expect(send(out.state)).toBeNull();
  });

  it("has nothing to send when typed back to what is stored", () => {
    const state = typed(typed(draftFrom("old"), "oldx"), "old");
    expect(state.shown).toBe("old");
    expect(send(state)).toBeNull();
  });

  it("compares with what was last sent, not with a page still on its way", () => {
    const afterSend = sent(typed(draftFrom("old"), "first"));
    // Typed back to the original while the first save is out: that has to go too.
    const back = typed(afterSend, "old");
    expect(send(back)?.value).toBe("old");
    // Typed back to what just went out: nothing new to say.
    expect(send(typed(typed(afterSend, "firstx"), "first"))).toBeNull();
  });
});

describe("a fresh value while typing", () => {
  it("keeps the words on screen", () => {
    const state = fromServer(typed(draftFrom("old"), "mine"), "theirs");
    expect(state.shown).toBe("mine");
    expect(state.unsaved).toBe(true);
    expect(send(state)?.value).toBe("mine");
  });

  it("has nothing left to save when both say the same", () => {
    const state = fromServer(typed(draftFrom("old"), "same"), "same");
    expect(state.shown).toBe("same");
    expect(send(state)).toBeNull();
  });
});

describe("our own page coming back", () => {
  it("doesn't move the box, even while more is being typed", () => {
    const out = sent(typed(draftFrom("old"), "abc"));
    const more = typed(out, "abcd");
    const state = fromServer(more, "abc");
    expect(state.shown).toBe("abcd");
    expect(send(state)?.value).toBe("abcd");
  });

  it("can't take the box back when an older one lands after a newer save", () => {
    const first = sent(typed(draftFrom("old"), "abc"));
    const second = sent(typed(first, "abcd"));
    const older = fromServer(second, "abc");
    expect(older.shown).toBe("abcd");
    expect(send(older)).toBeNull();
    const newer = fromServer(older, "abcd");
    expect(newer.shown).toBe("abcd");
    expect(newer.sent).toEqual([]);
  });

  it("doesn't eat a trailing space when the server trims it", () => {
    const out = sent(typed(draftFrom("old"), "my note "));
    const state = fromServer(out, "my note");
    expect(state.shown).toBe("my note ");
    expect(send(state)).toBeNull();
  });

  it("knows its own text exactly, spaces included, so an older page still can't move the box", () => {
    const first = sent(typed(draftFrom("old"), "  padded  "));
    const second = sent(typed(first, "newer"));
    const state = fromServer(second, "  padded  ");
    expect(state.shown).toBe("newer");
    expect(state.sent).toEqual(["newer"]);
  });

  it("doesn't take a chat's text for its own when only the outer spaces differ", () => {
    const out = sent(typed(draftFrom("old"), "abc"));
    expect(fromServer(out, " abc ").shown).toBe(" abc ");
  });

  it("lets go of everything up to the newest copy of a value sent twice", () => {
    const one = sent(typed(draftFrom("old"), "a"));
    const two = sent(typed(one, "b"));
    const three = sent(typed(two, "a"));
    const page = fromServer(three, "a");
    expect(page.sent).toEqual([]);
    // "b" is a chat's text now, not an old page of ours.
    expect(fromServer(page, "b").shown).toBe("b");
  });

  it("keeps the newer saves in mind while pages come back one at a time", () => {
    const one = sent(typed(draftFrom("old"), "a"));
    const two = sent(typed(one, "b"));
    const three = sent(typed(two, "c"));
    const first = fromServer(three, "a");
    expect(first.sent).toEqual(["b", "c"]);
    const second = fromServer(first, "b");
    expect(second.shown).toBe("c");
    expect(second.sent).toEqual(["c"]);
  });

  it("remembers what the server said in its own page, for when a later save fails", () => {
    const first = sent(typed(draftFrom("old"), "abc"));
    const page = fromServer(first, "abc");
    const second = send(typed(page, "abcd"))!;
    expect(reverted(sendFailed(second.state, second.value)).shown).toBe("abc");
  });

  it("forgets what it sent once a newer value came from elsewhere", () => {
    const out = sent(typed(draftFrom("old"), "abc"));
    const theirs = fromServer(out, "theirs");
    expect(theirs.shown).toBe("theirs");
    // Our save landed after theirs, so this page is the truth and it shows.
    expect(fromServer(theirs, "abc").shown).toBe("abc");
  });
});

describe("a fresh value while typing, afterwards", () => {
  it("treats our own late page as the newest value once a chat's text came between", () => {
    const out = sent(typed(draftFrom("old"), "abc"));
    const typing = typed(out, "abcd");
    const theirs = fromServer(typing, "theirs");
    const ours = fromServer(theirs, "abc");
    expect(ours.shown).toBe("abcd");
    expect(reverted(ours).shown).toBe("abc");
  });

  it("falls back to the chat's text when the words on screen fail to save", () => {
    const state = fromServer(typed(draftFrom("old"), "mine"), "theirs");
    const out = send(state)!;
    expect(reverted(sendFailed(out.state, out.value)).shown).toBe("theirs");
  });
});

describe("what typing was written over", () => {
  it("is the text it started from", () => {
    expect(send(typed(draftFrom("old"), "mine"))!.over).toEqual(["old"]);
  });

  it("is only the last save once that was answered", () => {
    const first = send(typed(draftFrom("old"), "abc"))!;
    const answered = landed(first.state, first.value);
    expect(send(typed(answered, "abcd"))!.over).toEqual(["abc"]);
  });

  it("holds every save nobody answered, since any of them may have landed", () => {
    const first = send(typed(draftFrom("old"), "a"))!;
    const lost = sendFailed(first.state, first.value);
    const second = send(typed(lost, "ab"))!;
    expect(second.over).toEqual(["old", "a"]);
    const third = send(typed(second.state, "abc"))!;
    expect(third.over).toEqual(["old", "a", "ab"]);
  });

  it("is never somebody else's text that came in under the typing", () => {
    const state = fromServer(typed(draftFrom("old"), "mine"), "theirs");
    expect(send(state)!.over).toEqual(["old"]);
    const more = typed(fromServer(state, "theirs, longer"), "mine too");
    expect(send(more)!.over).toEqual(["old"]);
  });

  it("is somebody else's text once the box shows it", () => {
    const shown = fromServer(draftFrom("old"), "theirs");
    expect(send(typed(shown, "theirs and mine"))!.over).toEqual(["theirs"]);
    const gaveUp = reverted(fromServer(typed(draftFrom("old"), "x"), "theirs"));
    expect(send(typed(gaveUp, "theirs!"))!.over.at(-1)).toBe("theirs");
  });

  it("drops what is older than our own page", () => {
    const one = sent(typed(draftFrom("old"), "a"));
    const two = sent(typed(one, "b"));
    const page = fromServer(two, "a");
    expect(send(typed(page, "bc"))!.over).toEqual(["a", "b"]);
  });

  it("stays short when nothing is ever answered", () => {
    let state = draftFrom("0");
    for (let i = 1; i < 40; i++) state = sent(typed(state, String(i)));
    expect(send(typed(state, "last"))!.over.length).toBeLessThan(10);
  });
});

describe("a save that was answered", () => {
  it("counts a page that kept the text exactly as sent, padding and all", () => {
    const first = send(typed(draftFrom("Note "), "Other"))!;
    const back = send(typed(first.state, "Note "))!;
    expect(landed(back.state, back.value).sent).toEqual([]);
  });

  it("forgets the old text once the last save lands on the value the page already has", () => {
    // Typed away and back: the page never changes, so no page comes for either save.
    const away = sent(typed(draftFrom("A"), "B"));
    const back = send(typed(away, "A"))!;
    const state = landed(back.state, back.value);
    expect(state.sent).toEqual([]);
    expect(fromServer(state, "B").shown).toBe("B");
  });

  it("counts a page the server trimmed as the same value", () => {
    const out = send(typed(draftFrom("abc"), "abc "))!;
    expect(landed(out.state, out.value).sent).toEqual([]);
  });

  it("waits when a newer save is out", () => {
    const first = send(typed(draftFrom("old"), "abc"))!;
    const second = sent(typed(first.state, "abcd"));
    const state = landed(fromServer(second, "abc"), first.value);
    expect(state.sent).toEqual(["abcd"]);
  });

  it("waits when its page hasn't come, so that page still reads as ours", () => {
    const out = send(typed(draftFrom("old"), "abc"))!;
    const answered = landed(out.state, out.value);
    expect(answered.sent).toEqual(["abc"]);
    const typing = typed(answered, "abcd");
    expect(fromServer(typing, "abc").shown).toBe("abcd");
  });
});

describe("a name the server refuses", () => {
  it("stays in the box to be fixed, and isn't sent again as it is", () => {
    const out = send(typed(draftFrom("finance"), "personal"))!;
    const state = nameRefused(out.state, out.value);
    expect(state.shown).toBe("personal");
    expect(send(state)).toBeNull();
    expect(send(committedRequired(state))).toBeNull();
  });

  it("goes once it is changed", () => {
    const out = send(typed(draftFrom("Short"), "A title far too long"))!;
    const fixed = typed(nameRefused(out.state, out.value), "A title");
    expect(send(fixed)?.value).toBe("A title");
  });

  it("goes back to the old name on Escape", () => {
    const out = send(typed(draftFrom("finance"), "personal"))!;
    expect(reverted(nameRefused(out.state, out.value)).shown).toBe("finance");
  });

  it("gives way to a name that arrives from the server", () => {
    const out = send(typed(draftFrom("finance"), "personal"))!;
    const state = fromServer(nameRefused(out.state, out.value), "money");
    expect(state.shown).toBe("money");
    expect(send(state)).toBeNull();
  });

  it("keeps what was typed since, and that goes next", () => {
    const out = send(typed(draftFrom("finance"), "personal"))!;
    const state = nameRefused(typed(out.state, "personal2"), out.value);
    expect(state.shown).toBe("personal2");
    expect(send(state)?.value).toBe("personal2");
  });

  it("leaves a newer name that already went out", () => {
    const first = send(typed(draftFrom("x"), "a"))!;
    const second = send(typed(first.state, "ab"))!;
    const state = nameRefused(second.state, first.value);
    expect(state.shown).toBe("ab");
    expect(state.sent).toEqual(["ab"]);
  });

  it("clears what it was waiting on", () => {
    const out = send(typed(draftFrom("finance"), "personal"))!;
    expect(nameRefused(out.state, out.value).sent).toEqual([]);
  });
});

describe("a failed save", () => {
  it("keeps the words and sends them again next time", () => {
    const out = send(typed(draftFrom("old"), "mine"))!;
    const state = sendFailed(out.state, out.value);
    expect(state.shown).toBe("mine");
    expect(state.sent).toEqual([]);
    expect(send(state)?.value).toBe("mine");
  });

  it("doesn't resend when something newer already went out", () => {
    const first = send(typed(draftFrom("old"), "abc"))!;
    const second = sent(typed(first.state, "abcd"));
    const state = sendFailed(second, first.value);
    expect(state.sent).toEqual(["abcd"]);
    expect(send(state)).toBeNull();
  });

  it("keeps newer typing and sends that", () => {
    const first = send(typed(draftFrom("old"), "abc"))!;
    const state = sendFailed(typed(first.state, "abcd"), first.value);
    expect(state.shown).toBe("abcd");
    expect(send(state)?.value).toBe("abcd");
  });

  it("doesn't bring old words back over someone else's text", () => {
    const first = send(typed(draftFrom("old"), "abc"))!;
    const theirs = fromServer(first.state, "theirs");
    const state = sendFailed(theirs, first.value);
    expect(state.shown).toBe("theirs");
    expect(send(state)).toBeNull();
  });

  it("still sends after the box is typed back to the old text, since nobody knows what is stored", () => {
    const first = send(typed(draftFrom("old"), "abc"))!;
    const state = typed(sendFailed(first.state, first.value), "old");
    expect(send(state)?.value).toBe("old");
  });
});

describe("cancelling", () => {
  it("goes back to what is stored and sends nothing", () => {
    const state = reverted(typed(draftFrom("old"), "typed"));
    expect(state.shown).toBe("old");
    expect(send(state)).toBeNull();
  });

  it("goes back to the newest stored value", () => {
    const state = reverted(fromServer(typed(draftFrom("old"), "typed"), "theirs"));
    expect(state.shown).toBe("theirs");
    expect(send(state)).toBeNull();
  });

  it("goes back to what the server last said after a failed save, and doesn't send it", () => {
    const first = send(typed(draftFrom("old"), "abc"))!;
    const state = reverted(sendFailed(first.state, first.value));
    expect(state.shown).toBe("old");
    expect(send(state)).toBeNull();
  });

  it("goes back to the words on their way, not to the older page, and sends nothing", () => {
    const out = sent(typed(draftFrom("old"), "abc"));
    const state = reverted(typed(out, "abcd"));
    expect(state.shown).toBe("abc");
    expect(send(state)).toBeNull();
  });
});

describe("leaving a box that can't be blank, after the timer sent it", () => {
  it("trims the box with no second write", () => {
    const out = send(typed(draftFrom("Old"), "New "))!;
    const state = committedRequired(out.state);
    expect(state.shown).toBe("New");
    expect(send(state)).toBeNull();
  });

  it("trims it when the server's trimmed page came first", () => {
    const out = send(typed(draftFrom("Old"), "New "))!;
    const state = committedRequired(fromServer(out.state, "New"));
    expect(state.shown).toBe("New");
    expect(send(state)).toBeNull();
  });

  it("takes the trimmed page for its own after trimming", () => {
    const out = send(typed(draftFrom("Old"), "New "))!;
    const state = fromServer(committedRequired(out.state), "New");
    expect(state.shown).toBe("New");
    expect(state.sent).toEqual([]);
  });

  it("still sends the words again if that save failed", () => {
    const out = send(typed(draftFrom("Old"), "New "))!;
    const state = sendFailed(committedRequired(out.state), out.value);
    expect(send(state)?.value).toBe("New");
  });
});

describe("leaving a box that can't be blank", () => {
  it("leaves untouched text alone", () => {
    const state = draftFrom("Title");
    expect(committedRequired(state)).toBe(state);
  });

  it("goes back to what is stored when blank, and sends nothing", () => {
    for (const blank of ["", "   "]) {
      const state = committedRequired(typed(draftFrom("Title"), blank));
      expect(state.shown).toBe("Title");
      expect(send(state)).toBeNull();
    }
  });

  it("sends the trimmed text", () => {
    const state = committedRequired(typed(draftFrom("Title"), "  New  "));
    expect(state.shown).toBe("New");
    expect(send(state)?.value).toBe("New");
  });

  it("has nothing to send when only spaces were added", () => {
    const state = committedRequired(typed(draftFrom("Title"), " Title "));
    expect(state.shown).toBe("Title");
    expect(send(state)).toBeNull();
  });

  it("goes back to what the server last said when a save failed and the box is blank, and doesn't send it", () => {
    const first = send(typed(draftFrom("Title"), "New"))!;
    const failed = sendFailed(first.state, first.value);
    const state = committedRequired(typed(failed, ""));
    expect(state.shown).toBe("Title");
    expect(send(state)).toBeNull();
  });

  it("goes back to the words on their way when blank, not to the older page", () => {
    const out = sent(typed(draftFrom("Title"), "New"));
    const state = committedRequired(typed(out, "  "));
    expect(state.shown).toBe("New");
    expect(send(state)).toBeNull();
  });

  it("leaves a stored title with outer spaces alone: nobody typed it", () => {
    const state = draftFrom("  Buy milk  ");
    expect(committedRequired(state)).toBe(state);
    expect(send(committedRequired(state))).toBeNull();
  });

  it("leaves a chat's padded title alone too", () => {
    const state = fromServer(draftFrom("Title"), " From a chat ");
    expect(committedRequired(state).shown).toBe(" From a chat ");
    expect(send(committedRequired(state))).toBeNull();
  });

  it("still trims typing that keeps a stored title's spaces out", () => {
    const state = committedRequired(typed(draftFrom("  Buy milk  "), " Buy eggs "));
    expect(send(state)?.value).toBe("Buy eggs");
  });

  it("sends nothing more after a trailing space went out and came back trimmed", () => {
    const out = sent(typed(draftFrom("Title"), "New "));
    const state = committedRequired(fromServer(out, "New"));
    expect(send(state)).toBeNull();
  });
});
