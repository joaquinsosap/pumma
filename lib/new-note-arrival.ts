// A note the capture bar just made, handed to Notes when it is the page on screen, which opens it if nothing else is open.

const listeners = new Set<(id: string) => void>();

export function announceNewNote(id: string): void {
  for (const hear of listeners) hear(id);
}

export function onNewNote(hear: (id: string) => void): () => void {
  listeners.add(hear);
  return () => {
    listeners.delete(hear);
  };
}
