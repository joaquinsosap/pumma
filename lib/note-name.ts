/** What a new note is called until it gets a name: "New note 4", one past every note there is and every number in use. */
export function nextNoteName(notes: { title: string }[]): string {
  const numbers = notes.map((n) =>
    Number(/^new note (\d{1,6})$/i.exec(n.title.trim())?.[1] ?? 0),
  );
  return `New note ${Math.max(notes.length, ...numbers) + 1}`;
}
