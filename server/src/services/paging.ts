/**
 * Pagination and sorting for lists (docs/server/02-api.md §5): the response is
 * `Paginated<T>`, `sortBy` is a whitelist of fixed SQL columns (never built
 * from the request), and a secondary sort by id keeps pages stable.
 */
import { sql, type SelectQueryBuilder } from "kysely";
import { AppError } from "@/shared/errors";
import { ListParams, type Paginated } from "@/shared/schemas";

export type SortMap = Record<string, string>;

export type PageSpec = {
  /** `sortBy` value → qualified SQL column, e.g. { fullName: "users.full_name" }. */
  sorts: SortMap;
  /** Used when the request names none. */
  defaultSort: string;
  /** Column for the stable tie-break, e.g. "users.id". */
  idColumn: string;
};

/** Validated paging parameters, with sortBy checked against the whitelist. */
export function readPage(raw: unknown, spec: PageSpec) {
  const p = ListParams.parse(raw ?? {});
  const sortBy = p.sortBy ?? spec.defaultSort;
  // Own keys only: "constructor" and "__proto__" are not columns.
  const column = Object.hasOwn(spec.sorts, sortBy) ? spec.sorts[sortBy] : undefined;
  if (!column) throw new AppError("validation", "ترتيب غير مدعوم لهذه القائمة");
  return { ...p, sortBy, column };
}

/** Runs `count` and the page query over the same filtered builder. */
export async function paginate<DB, TB extends keyof DB, O>(
  query: SelectQueryBuilder<DB, TB, O>,
  raw: unknown,
  spec: PageSpec,
): Promise<Paginated<O>> {
  const p = readPage(raw, spec);
  const totalRow = await query
    .clearSelect()
    .select(sql<string>`count(*)`.as("n"))
    .executeTakeFirstOrThrow();
  const dir = p.sortDir === "desc" ? sql`desc` : sql`asc`;
  const items = await query
    .orderBy(sql`${sql.ref(p.column)} ${dir}`)
    .orderBy(sql`${sql.ref(spec.idColumn)} asc`)
    .limit(p.pageSize)
    .offset((p.page - 1) * p.pageSize)
    .execute();
  return { items, total: Number((totalRow as { n: string }).n), page: p.page, pageSize: p.pageSize };
}
