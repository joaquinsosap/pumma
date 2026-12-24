// What a project's tags are sorted into. A tag can be in several categories or in none.

import type { ProjectCategory } from "@/lib/schemas";
import { TAG_PALETTE } from "@/lib/types";

export const CATEGORY_NAME_MAX = 40;
/** More circles than anybody could tell apart on one page. */
export const CATEGORIES_MAX = 30;
export const NOT_YOURS_TO_SORT =
  "Only the project's owner sorts its tags into categories.";

/** The categories a tag is in. */
export const categoriesOf = (categories: ProjectCategory[], tagId: string) =>
  categories.filter((c) => c.tagIds.includes(tagId)).map((c) => c.id);

/** The same categories with this tag in exactly these. The ones that do not change stay the same objects. */
export function sortedInto(
  categories: ProjectCategory[],
  tagId: string,
  ids: Iterable<string>,
): ProjectCategory[] {
  const into = new Set(ids);
  return categories.map((category) => {
    const { id, tagIds } = category;
    if (into.has(id) === tagIds.includes(tagId)) return category;
    const rest = tagIds.filter((other) => other !== tagId);
    return { ...category, tagIds: into.has(id) ? [...rest, tagId] : rest };
  });
}

/** Whether another category already goes by this name. */
export function nameIsTaken(
  categories: ProjectCategory[],
  name: string,
  except?: string,
): boolean {
  const same = (other: string) =>
    other.trim().toLowerCase() === name.trim().toLowerCase();
  return categories.some((c) => c.id !== except && same(c.name));
}

/** The first colour no category has, and once they are all used, the least used one. */
export function nextColor(categories: ProjectCategory[]): string {
  const uses = (color: string) =>
    categories.filter((c) => c.color === color).length;
  const least = Math.min(...TAG_PALETTE.map(uses));
  return TAG_PALETTE.find((color) => uses(color) === least)!;
}
