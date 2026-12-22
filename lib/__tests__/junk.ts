// Calls to actions, and the same calls with every value in turn swapped for junk: what somebody can send by hand.

const JUNK = [
  undefined,
  null,
  1.5,
  "",
  "garbage",
  "2026-99-99",
  "red;position:fixed",
  {},
  [null],
];

export type Call = {
  name: string;
  run: (args: unknown[]) => Promise<unknown>;
  args: unknown[];
};

/** One action with the arguments the app gives it. */
export const call = <A extends unknown[]>(
  name: string,
  action: (...args: A) => Promise<unknown>,
  ...args: A
): Call => ({ name, run: (sent) => action(...(sent as A)), args });

/** Every place in a value, as a path to it. */
function* placesIn(value: unknown, path: string[] = []): Generator<string[]> {
  if (path.length) yield path;
  if (!value || typeof value !== "object") return;
  for (const [key, inner] of Object.entries(value)) {
    yield* placesIn(inner, [...path, key]);
  }
}

/** The same value with another one at a place in it. */
function swapped(value: unknown, [key, ...rest]: string[], to: unknown) {
  const copy = structuredClone(value) as Record<string, unknown>;
  copy[key] = rest.length ? swapped(copy[key], rest, to) : to;
  return copy;
}

/** The arguments with each value swapped for each piece of junk, and with an account and an id nobody asked for. */
export function* junkIn(args: unknown[]): Generator<[string, unknown[]]> {
  for (const path of placesIn(args)) {
    for (const junk of JUNK) {
      const how = `${path.join(".")} = ${JSON.stringify(junk)}`;
      yield [how, swapped(args, path, junk) as unknown as unknown[]];
    }
    for (const forged of ["userId", "_id"]) {
      const at = path.reduce<unknown>((v, k) => (v as never)[k], args);
      if (!at || typeof at !== "object" || Array.isArray(at)) continue;
      const to = { ...at, [forged]: "somebody-else" };
      const how = `${path.join(".")} + ${forged}`;
      yield [how, swapped(args, path, to) as unknown as unknown[]];
    }
  }
}
