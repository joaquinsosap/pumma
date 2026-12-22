// What a row is changed to is checked before it is stored, not only on the
// next read.
//
// Every list parses the rows it reads, so one that does not read back stops
// each page that draws it, and in a shared project those are other people's
// pages too. Checked here, a bad value costs the request that brought it.
import type { z } from "zod";

/**
 * The check on a change to rows of one kind. It hands back the row's own fields
 * in their shape. Whose row it is never changes this way, and a field that came
 * as undefined is left alone: the database would store it as null.
 */
export function changesTo<T extends object>(schema: z.AnyZodObject) {
  const change = schema.omit({ _id: true, userId: true }).partial();
  return (patch: Partial<T>): Partial<T> =>
    Object.fromEntries(
      Object.entries(change.parse(patch)).filter(([, v]) => v !== undefined),
    ) as Partial<T>;
}
