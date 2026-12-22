// What a text box holds against what the server holds. Only typing makes text unsaved, so text that came from the server can never be saved back.

export type DraftState = {
  shown: string;
  unsaved: boolean;
  /** What the server holds once everything sent has landed. Null after a failed save, when nobody knows. */
  stored: string | null;
  /** The last value the server sent. */
  server: string;
  /** Text sent whose page can still come back, oldest first. */
  sent: string[];
  /** What the server may hold that these words were written over: the text typing started from, then each one sent since, newest last. Somebody else's text is never in it. */
  over: string[];
};

/** Enough for a run of saves nobody answered. */
const MAX_OVER = 5;

export function draftFrom(server: string): DraftState {
  return {
    shown: server,
    unsaved: false,
    stored: server,
    server,
    sent: [],
    over: [server],
  };
}

/** `over` once the server is known to hold this one: nothing older matters. */
function overFrom(state: DraftState, value: string): string[] {
  const at = state.over.lastIndexOf(value);
  return at < 0 ? state.over : state.over.slice(at);
}

export function typed(state: DraftState, value: string): DraftState {
  return { ...state, shown: value, unsaved: value !== state.stored };
}

/** The text to send, what it was written over, and the state once it has gone. Null when nothing typed is waiting. */
export function send(
  state: DraftState,
): { value: string; over: string[]; state: DraftState } | null {
  if (!state.unsaved) return null;
  const value = state.shown;
  return {
    value,
    over: state.over,
    state: {
      ...state,
      unsaved: false,
      stored: value,
      sent: [...state.sent, value],
      over: [...state.over, value].slice(-MAX_OVER),
    },
  };
}

/** A page arrived carrying a different value. */
export function fromServer(state: DraftState, value: string): DraftState {
  // Our own page, maybe trimmed by the server. An older one can't move the box: newer text has gone since.
  for (let i = state.sent.length - 1; i >= 0; i--) {
    if (state.sent[i] === value || state.sent[i].trim() === value) {
      return {
        ...state,
        server: value,
        sent: state.sent.slice(i + 1),
        over: overFrom(state, state.sent[i]),
      };
    }
  }
  if (!state.unsaved || state.shown === value) return draftFrom(value);
  // The words in the box were not written over this text, so `over` stays as it is.
  return { ...state, server: value, stored: value, sent: [] };
}

/** A save failed: the words stay, and go again the next time the box saves. */
export function sendFailed(state: DraftState, value: string): DraftState {
  const at = state.sent.lastIndexOf(value);
  const sent = state.sent.filter((_, i) => i !== at);
  // Something newer went out or came in, and that is what counts now.
  if (state.stored !== value) return { ...state, sent };
  return { ...state, sent, stored: null, unsaved: true };
}

/** A save was answered. When it is the newest and the page already says the same, no page is coming for it, so nothing is out. */
export function landed(state: DraftState, value: string): DraftState {
  const says = state.server === value || state.server === value.trim();
  return {
    ...state,
    over: overFrom(state, value),
    sent: says && state.sent.at(-1) === value ? [] : state.sent,
  };
}

/** Back to what is stored, dropping anything typed. After a failed save that is the server's last word, and it never goes back to the server. */
export function reverted(state: DraftState): DraftState {
  const value = state.stored ?? state.server;
  return {
    ...state,
    shown: value,
    stored: value,
    unsaved: false,
    over: [...state.over.filter((text) => text !== value), value],
  };
}

/** The server said no to a name and would say it again, so the name isn't sent again as it is. It stays in the box to be fixed: going back to the old one would throw away a long title for being a little too long. */
export function nameRefused(state: DraftState, value: string): DraftState {
  const failed = sendFailed(state, value);
  return failed.stored === null && state.shown === value
    ? { ...failed, unsaved: false }
    : failed;
}

/** Leaving a box that can't be blank: trims what was typed, and blank goes back to what is stored. Text nobody typed stays as the server has it. */
export function committedRequired(state: DraftState): DraftState {
  const trimmed = state.shown.trim();
  if (!state.unsaved) {
    // The timer already sent it, and the server trims. Stored stays the sent text, so a failed save still goes again.
    const wentOut = state.sent.length > 0 || state.shown !== state.server;
    return wentOut && trimmed && trimmed !== state.shown
      ? { ...state, shown: trimmed }
      : state;
  }
  if (!trimmed) return reverted(state);
  return trimmed === state.shown ? state : typed(state, trimmed);
}
