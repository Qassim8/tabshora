/**
 * Saving only what changed (DEC-046): the form sends the fields the user
 * changed, and the service puts them over the row as it is now. An old copy of
 * a form then never undoes what someone else saved meanwhile.
 */
import type { z } from "zod";

/** The fields of `now` that differ from what the form was opened with. */
export function changedFields<T extends object>(opened: T, now: T): Partial<T> {
  const out: Partial<T> = {};
  for (const key of Object.keys(now) as (keyof T)[])
    if (JSON.stringify(now[key]) !== JSON.stringify(opened[key]))
      out[key] = now[key];
  return out;
}

/**
 * The changed fields over the current row, checked as a whole. Without a
 * current row it is a new one, so every field is required.
 */
export function mergePatch<T>(
  whole: z.ZodType<T>,
  patch: z.ZodType<object>,
  current: object | undefined,
  raw: unknown,
) {
  const changes = patch.safeParse(raw);
  if (!changes.success) return changes;
  return whole.safeParse({ ...current, ...changes.data });
}
