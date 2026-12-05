import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import {
  AccountStanding,
  Gender,
  StudentStatus,
  type Id,
} from "@/shared/schemas";

export type StudentSort = "fullName" | "studentNumber" | "grade";

export type StudentFilters = {
  q: string;
  stageId: Id | null;
  gradeId: Id | null;
  sectionId: Id | null;
  status: StudentStatus | null;
  gender: Gender | null;
  standing: AccountStanding | null;
  page: number;
  pageSize: number;
  sortBy: StudentSort;
  sortDir: "asc" | "desc";
};

const SORTS: readonly StudentSort[] = ["fullName", "studentNumber", "grade"];
const PAGE_SIZES = [10, 20, 50, 100];

const parsePositive = (v: string | null, fallback: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

/**
 * The list's filters live in the URL, so a filtered list can be reloaded,
 * shared and reached with the back button. stage → grade → section cascade:
 * choosing one clears the ones below it.
 */
export function useStudentFilters() {
  const [params, setParams] = useSearchParams();

  const filters = useMemo<StudentFilters>(() => {
    const sort = params.get("sort");
    const size = parsePositive(params.get("size"), 20);
    return {
      q: params.get("q") ?? "",
      stageId: params.get("stage"),
      gradeId: params.get("grade"),
      sectionId: params.get("section"),
      status: StudentStatus.safeParse(params.get("status")).data ?? null,
      gender: Gender.safeParse(params.get("gender")).data ?? null,
      standing: AccountStanding.safeParse(params.get("standing")).data ?? null,
      page: parsePositive(params.get("page"), 1),
      pageSize: PAGE_SIZES.includes(size) ? size : 20,
      sortBy: SORTS.find((s) => s === sort) ?? "fullName",
      sortDir: params.get("dir") === "desc" ? "desc" : "asc",
    };
  }, [params]);

  const update = useCallback(
    (patch: Partial<StudentFilters>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const set = (key: string, value: string | number | null) => {
            if (value === null || value === "" || value === undefined)
              next.delete(key);
            else next.set(key, String(value));
          };
          const keys: Record<keyof StudentFilters, string> = {
            q: "q",
            stageId: "stage",
            gradeId: "grade",
            sectionId: "section",
            status: "status",
            gender: "gender",
            standing: "standing",
            page: "page",
            pageSize: "size",
            sortBy: "sort",
            sortDir: "dir",
          };
          for (const k of Object.keys(patch) as (keyof StudentFilters)[])
            set(keys[k], patch[k] ?? null);
          // A new filter shows the first page; lower levels of the cascade reset.
          if (!("page" in patch)) next.delete("page");
          if ("stageId" in patch) {
            next.delete("grade");
            next.delete("section");
          }
          if ("gradeId" in patch) next.delete("section");
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const clear = useCallback(
    () =>
      setParams(
        (prev) => {
          // Keep the sort; drop everything that narrows the result.
          const next = new URLSearchParams();
          for (const k of ["sort", "dir", "size"]) {
            const v = prev.get(k);
            if (v) next.set(k, v);
          }
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  const activeCount = [
    filters.stageId,
    filters.gradeId,
    filters.sectionId,
    filters.status,
    filters.gender,
    filters.standing,
  ].filter(Boolean).length;

  return {
    filters,
    update,
    clear,
    /** Filters narrowing the list, not counting the search text. */
    activeCount,
    isFiltered: activeCount > 0 || filters.q.trim() !== "",
  };
}
