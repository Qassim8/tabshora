import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import type { Id } from "@/shared/schemas";

/** "todo" = everything not yet entered (pending + needs fix). */
export type EntryStatusFilter =
  | "todo"
  | "pending"
  | "needs_fix"
  | "entered"
  | "all";

const STATUSES: readonly EntryStatusFilter[] = [
  "todo",
  "pending",
  "needs_fix",
  "entered",
  "all",
];

export type PlatformEntryParams = {
  platformId: Id | null;
  stageId: Id | null;
  gradeId: Id | null;
  sectionId: Id | null;
  status: EntryStatusFilter;
  mine: boolean;
  /** The student being keyed in (one-student mode). */
  studentId: Id | null;
};

/** The assistant's choices live in the URL so a colleague can open the same view. */
export function usePlatformEntryParams() {
  const [params, setParams] = useSearchParams();

  const value = useMemo<PlatformEntryParams>(() => {
    const status = params.get("status");
    return {
      platformId: params.get("platform"),
      stageId: params.get("stage"),
      gradeId: params.get("grade"),
      sectionId: params.get("section"),
      status: STATUSES.find((s) => s === status) ?? "todo",
      mine: params.get("mine") === "1",
      studentId: params.get("student"),
    };
  }, [params]);

  const update = useCallback(
    (patch: Partial<PlatformEntryParams>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const keys: Record<keyof PlatformEntryParams, string> = {
            platformId: "platform",
            stageId: "stage",
            gradeId: "grade",
            sectionId: "section",
            status: "status",
            mine: "mine",
            studentId: "student",
          };
          for (const k of Object.keys(patch) as (keyof PlatformEntryParams)[]) {
            const v = patch[k];
            if (v === null || v === undefined || v === false || v === "todo")
              next.delete(keys[k]);
            else next.set(keys[k], v === true ? "1" : String(v));
          }
          if ("stageId" in patch) {
            next.delete("grade");
            next.delete("section");
          }
          if ("gradeId" in patch) next.delete("section");
          if ("platformId" in patch) next.delete("student");
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  return { params: value, update };
}
