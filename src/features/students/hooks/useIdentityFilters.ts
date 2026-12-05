import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import { IdentityFieldSchema, type IdentityField, type Id } from "@/shared/schemas";

export type IdentityAlertFilter = "expired" | "expiring" | "any";

export type IdentityFilters = {
  q: string;
  stageId: Id | null;
  gradeId: Id | null;
  sectionId: Id | null;
  missing: IdentityField | null;
  alerts: IdentityAlertFilter | null;
  page: number;
  pageSize: number;
};

const PAGE_SIZES = [10, 20, 50, 100];
const ALERTS: readonly IdentityAlertFilter[] = ["expired", "expiring", "any"];

const positive = (v: string | null, fallback: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

/** The completeness report's filters, kept in the URL like the students list. */
export function useIdentityFilters() {
  const [params, setParams] = useSearchParams();

  const filters = useMemo<IdentityFilters>(() => {
    const size = positive(params.get("size"), 20);
    const alerts = params.get("alerts");
    return {
      q: params.get("q") ?? "",
      stageId: params.get("stage"),
      gradeId: params.get("grade"),
      sectionId: params.get("section"),
      missing: IdentityFieldSchema.safeParse(params.get("missing")).data ?? null,
      alerts: ALERTS.find((a) => a === alerts) ?? null,
      page: positive(params.get("page"), 1),
      pageSize: PAGE_SIZES.includes(size) ? size : 20,
    };
  }, [params]);

  const update = useCallback(
    (patch: Partial<IdentityFilters>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const keys: Record<keyof IdentityFilters, string> = {
            q: "q",
            stageId: "stage",
            gradeId: "grade",
            sectionId: "section",
            missing: "missing",
            alerts: "alerts",
            page: "page",
            pageSize: "size",
          };
          for (const k of Object.keys(patch) as (keyof IdentityFilters)[]) {
            const v = patch[k];
            if (v === null || v === undefined || v === "") next.delete(keys[k]);
            else next.set(keys[k], String(v));
          }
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
          const next = new URLSearchParams();
          const size = prev.get("size");
          if (size) next.set("size", size);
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
    filters.missing,
    filters.alerts,
  ].filter(Boolean).length;

  return {
    filters,
    update,
    clear,
    activeCount,
    isFiltered: activeCount > 0 || filters.q.trim() !== "",
  };
}
