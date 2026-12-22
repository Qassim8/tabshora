/**
 * The identity completeness report (§13.3) and the filters of its export.
 * Pure: the mock and the server hand in the students of the caller's scope.
 */
import type {
  Id,
  IdentityReport,
  IdentityReportRow,
  IsoDate,
  SectionCompleteness,
  StudentIdentity,
} from "./schemas";
import { expiryState, identityCompleteness } from "./identity";
import { matchesNameSearch } from "./text";

/** One actively enrolled student of the year, with what the report reads. */
export type IdentityReportStudent = {
  studentId: Id;
  studentNumber: string;
  fullName: string;
  photoAttachmentId: Id | null;
  branchId: Id;
  sectionId: Id;
  sectionName: string | null;
  gradeName: string | null;
  gradeOrder: number;
  identity: StudentIdentity | null;
};

/** The row and where its grade sits, for ordering the sections. */
export type IdentityRow = IdentityReportRow & { gradeOrder: number };

/** `asOf`: today in the student's own branch, for the expiry of the document. */
export function identityReportRow(s: IdentityReportStudent, asOf: IsoDate): IdentityRow {
  const c = identityCompleteness(s.identity, s.photoAttachmentId !== null);
  const expiry = expiryState(s.identity?.expiryDate ?? null, asOf);
  return {
    studentId: s.studentId,
    studentNumber: s.studentNumber,
    fullName: s.fullName,
    photoAttachmentId: s.photoAttachmentId,
    branchId: s.branchId,
    sectionId: s.sectionId,
    sectionName: s.sectionName,
    gradeName: s.gradeName,
    gradeOrder: s.gradeOrder,
    fields: c.fields,
    filled: c.filled,
    total: c.total,
    expiryDate: s.identity?.expiryDate ?? null,
    expiry: expiry.state,
    daysLeft: expiry.daysLeft,
  };
}

const publicRow = (row: IdentityRow): IdentityReportRow => {
  const out: Partial<IdentityRow> = { ...row };
  delete out.gradeOrder;
  return out as IdentityReportRow;
};

/** Percentage of counted fields filled, per section, by grade order. */
export function sectionCompleteness(rows: readonly IdentityRow[]): SectionCompleteness[] {
  const bySection = new Map<Id, IdentityRow[]>();
  for (const r of rows) {
    if (!r.sectionId) continue;
    bySection.set(r.sectionId, [...(bySection.get(r.sectionId) ?? []), r]);
  }
  return [...bySection.entries()]
    .map(([sectionId, list]) => {
      const filled = list.reduce((n, r) => n + r.filled, 0);
      const total = list.reduce((n, r) => n + r.total, 0);
      return {
        order: list[0]?.gradeOrder ?? 0,
        value: {
          sectionId,
          sectionName: list[0]?.sectionName ?? "",
          gradeName: list[0]?.gradeName ?? "",
          branchId: list[0]?.branchId ?? "",
          students: list.length,
          filled,
          total,
          percent: total === 0 ? 0 : Math.round((filled / total) * 100),
        },
      };
    })
    .sort((a, b) => a.order - b.order || a.value.sectionName.localeCompare(b.value.sectionName, "ar"))
    .map((x) => x.value);
}

export type IdentityFilters = {
  missing?: keyof IdentityReportRow["fields"] | undefined;
  alerts?: "expired" | "expiring" | "any" | undefined;
};

/** The report's own filters: a missing field, an expiry alert. */
export function passesIdentityFilters(r: IdentityReportRow, params: IdentityFilters): boolean {
  if (params.missing && r.fields[params.missing]) return false;
  if (params.alerts === "expired" && r.expiry !== "expired") return false;
  if (params.alerts === "expiring" && r.expiry !== "expiring") return false;
  if (params.alerts === "any" && r.expiry !== "expired" && r.expiry !== "expiring") return false;
  return true;
}

export const byGradeThenName = (a: IdentityReportRow, b: IdentityReportRow) =>
  (a.gradeName ?? "").localeCompare(b.gradeName ?? "", "ar") ||
  (a.sectionName ?? "").localeCompare(b.sectionName ?? "", "ar") ||
  a.fullName.localeCompare(b.fullName, "ar");

export type IdentitySort = "fullName" | "studentNumber" | "grade" | "completeness";

const SORTERS: Record<IdentitySort, (a: IdentityReportRow, b: IdentityReportRow) => number> = {
  fullName: (a, b) => a.fullName.localeCompare(b.fullName, "ar"),
  studentNumber: (a, b) => a.studentNumber.localeCompare(b.studentNumber, "ar"),
  grade: byGradeThenName,
  completeness: (a, b) => a.filled - b.filled,
};

/**
 * The page of rows with the section percentages and the alert counts, over
 * the students of the caller's scope. Percentages and alerts ignore the
 * report's own filters and the search.
 */
export function buildIdentityReport(
  all: readonly IdentityRow[],
  params: IdentityFilters & {
    search?: string | undefined;
    page: number;
    pageSize: number;
    sortBy: IdentitySort;
    sortDir: "asc" | "desc";
  },
): IdentityReport {
  const search = params.search ?? "";
  const rows = all
    .filter((r) => passesIdentityFilters(r, params))
    .filter((r) => !search || matchesNameSearch(search, r.fullName, r.studentNumber))
    .sort(byGradeThenName);
  const sorter = SORTERS[params.sortBy];
  const ordered = [...rows].sort((a, b) => (params.sortDir === "desc" ? -sorter(a, b) : sorter(a, b)));
  const start = (params.page - 1) * params.pageSize;
  return {
    rows: {
      items: ordered.slice(start, start + params.pageSize).map(publicRow),
      total: rows.length,
      page: params.page,
      pageSize: params.pageSize,
    },
    sections: sectionCompleteness(all),
    alerts: {
      expired: all.filter((r) => r.expiry === "expired").length,
      expiring: all.filter((r) => r.expiry === "expiring").length,
    },
    incompleteIds: rows.filter((r) => r.filled < r.total).map((r) => r.studentId),
  };
}
