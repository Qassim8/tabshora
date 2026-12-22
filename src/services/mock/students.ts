import { RegisterFamilyInput } from "@/shared/schemas";
import { registerFamily } from "@/mocks/ops/registerFamily";
import type {
  ChildRef,
  Guardian,
  GuardianChild,
  GuardianDetail,
  GuardianListItem,
  GuardianLookup,
  Id,
  IdentityExportRow,
  IdentityReport,
  IdentityReportRow,
  RegisterStudentInput,
  StudentDetail,
  StudentListItem,
} from "@/shared/schemas";
import { isModuleEnabled } from "@/shared/modules";
import { AppError, forbidden, notFound, validation } from "@/shared/errors";
import {
  accessFilter,
  allows,
  can,
  type AccessFilter,
} from "@/shared/permissions";
import {
  looksLikePhone,
  normalizePhone,
  phoneMatchesQuery,
} from "@/shared/phone";
import {
  hasGuardianIdentityInput,
  withoutGuardianIdentity,
} from "@/shared/identity";
import { matchesNameSearch } from "@/shared/text";
import {
  countryCodeFor,
  findDuplicateStudents,
  guardiansWithPhone,
  linkGuardian,
  registerStudent,
  setPayer,
  unlinkGuardian,
  updateGuardian,
  updateStudent,
  updateStudentSensitive,
} from "@/mocks/ops/students";
import { uploadAttachment } from "@/mocks/ops/attachments";
import { importStudents, previewImport } from "@/mocks/ops/studentImport";
import {
  findDocumentDuplicates,
  identityReportRows,
  sectionCompleteness,
  updateStudentIdentity,
} from "@/mocks/ops/identity";
import { writeAudit } from "@/mocks/ops/audit";
import { setStudentFees } from "@/mocks/ops/family";
import { activeEnrollment, latestEnrollment } from "@/mocks/ops/queries";
import type { MockDb } from "@/mocks/types";
import type {
  AttachmentsRepository,
  GuardiansRepository,
  IdentityExportParams,
  StudentFilterParams,
  StudentsRepository,
} from "../contracts";
import { byNumber, byText, page, type Kernel } from "./kernel";
import { buildStudentExport } from "./studentExport";
import { standingsByStudent, studentListItems } from "./readModels";
import { familyByGuardian, familySummaries } from "@/mocks/ops/family";

/** Search by name/number/guardian text, or by phone when it looks like one. */
const textOrPhone = (
  query: string,
  phones: readonly (string | null)[],
  ...fields: (string | null | undefined)[]
) =>
  matchesNameSearch(query, ...fields) ||
  (looksLikePhone(query) &&
    phones.some((p) => p && phoneMatchesQuery(p, query)));

/** Helpers shared by the students and guardians repositories. */
function scopeHelpers(k: Kernel) {
  /** The student's branch for scope checks: current enrollment, else latest. */
  const placementOf = (db: MockDb, studentId: Id) => {
    const enr =
      activeEnrollment(db, studentId) ??
      [...db.enrollments]
        .filter((e) => e.studentId === studentId)
        .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
    return {
      branchId: enr?.branchId ?? null,
      sectionId: enr?.sectionId ?? null,
    };
  };

  /** A student is visible if any of their enrollments falls in the caller's scope. */
  const visible = (studentId: Id, f: AccessFilter) =>
    k
      .db()
      .enrollments.some(
        (e) =>
          e.studentId === studentId &&
          allows(f, { branchId: e.branchId, sectionId: e.sectionId }),
      );

  /** A guardian is reachable through a visible child (or school scope, if childless). */
  const guardianReachable = (guardianId: Id, f: AccessFilter) => {
    const links = k
      .db()
      .studentGuardians.filter((l) => l.guardianId === guardianId);
    return links.length === 0
      ? f.all
      : links.some((l) => visible(l.studentId, f));
  };

  const childrenOf = (guardianId: Id, f: AccessFilter): ChildRef[] => {
    const db = k.db();
    return db.studentGuardians
      .filter((l) => l.guardianId === guardianId && visible(l.studentId, f))
      .flatMap((l) => {
        const s = db.students.find((x) => x.id === l.studentId);
        return s
          ? [
              {
                id: s.id,
                studentNumber: s.studentNumber,
                fullName: s.fullName,
                status: s.status,
              },
            ]
          : [];
      });
  };

  /**
   * Guardian identity fields (nationality, document) go only to callers with
   * `student_identity:view` in the branch of the guardian's children. For
   * everyone else the keys are removed, not nulled.
   */
  const guardianIdentityAllowed = (
    guardianId: Id,
    action: "view" | "update",
    grants: Parameters<typeof can>[0],
  ) => {
    const db = k.db();
    // Identity switched off: its data is not sent at all.
    if (!isModuleEnabled(db.school.enabledModules, "identity")) return false;
    const link = db.studentGuardians.find((l) => l.guardianId === guardianId);
    const branchId = link ? placementOf(db, link.studentId).branchId : null;
    return can(grants, action, "student_identity", { branchId });
  };
  const shapeGuardian = <G extends Guardian>(g: G): G => {
    const { grants } = k.actor();
    return guardianIdentityAllowed(g.id, "view", grants)
      ? g
      : withoutGuardianIdentity(g);
  };
  /** New or edited guardian identity needs `student_identity:update`. */
  const requireGuardianIdentityWrite = (
    guardianId: Id | null,
    input: Parameters<typeof hasGuardianIdentityInput>[0],
    grants: Parameters<typeof can>[0],
    branchId: Id | null,
  ) => {
    if (!hasGuardianIdentityInput(input)) return;
    k.requireModule("identity");
    const ok = guardianId
      ? guardianIdentityAllowed(guardianId, "update", grants)
      : can(grants, "update", "student_identity", { branchId });
    if (!ok) throw forbidden("ليست لديك صلاحية تعديل بيانات الهوية");
  };

  return {
    placementOf,
    visible,
    guardianReachable,
    childrenOf,
    shapeGuardian,
    requireGuardianIdentityWrite,
  };
}

/** Branch, stage, grade, section and the caller's row scope. */
function inIdentityScope(
  db: MockDb,
  params: IdentityExportParams,
  f: AccessFilter,
) {
  const gradeIds = params.stageId
    ? new Set(
        db.grades.filter((g) => g.stageId === params.stageId).map((g) => g.id),
      )
    : null;
  return (r: IdentityReportRow) => {
    const section = db.sections.find((s) => s.id === r.sectionId);
    return (
      allows(f, { branchId: r.branchId, sectionId: r.sectionId }) &&
      (params.branchId === null || r.branchId === params.branchId) &&
      (!params.sectionId || r.sectionId === params.sectionId) &&
      (!params.gradeId || section?.gradeId === params.gradeId) &&
      (!gradeIds || (section ? gradeIds.has(section.gradeId) : false))
    );
  };
}

/** The report's own filters: a missing field, an expiry alert. */
function passesIdentityFilters(
  r: IdentityReportRow,
  params: IdentityExportParams,
): boolean {
  if (params.missing && r.fields[params.missing]) return false;
  if (params.alerts === "expired" && r.expiry !== "expired") return false;
  if (params.alerts === "expiring" && r.expiry !== "expiring") return false;
  if (
    params.alerts === "any" &&
    r.expiry !== "expired" &&
    r.expiry !== "expiring"
  )
    return false;
  return true;
}

/**
 * The students list's rows for its filters and search (all pages): the list
 * and the full export use the same rules, so "export what I see" is exact.
 * Standing is omitted (not just hidden) for branches without `fees:view`.
 */
export function filterStudentList(
  k: Kernel,
  f: AccessFilter,
  params: StudentFilterParams,
): StudentListItem[] {
  const { grants } = k.actor();
  const db = k.db();
  // Indexed once: the export runs this over every student of the school.
  const guardianById = new Map(db.guardians.map((g) => [g.id, g]));
  const guardiansOf = new Map<Id, Guardian[]>();
  for (const l of db.studentGuardians) {
    const g = guardianById.get(l.guardianId);
    if (g)
      guardiansOf.set(l.studentId, [
        ...(guardiansOf.get(l.studentId) ?? []),
        g,
      ]);
  }
  const sectionById = new Map(db.sections.map((x) => [x.id, x]));
  const gradeById = new Map(db.grades.map((g) => [g.id, g]));
  const search = params.search ?? "";

  const items = studentListItems(db, params.academicYearId, k.today(null));
  // Standing is financial: omitted (not just hidden) without fees:view.
  // A caller with no fees access at all: the standing filter is ignored.
  const anyFees = can(grants, "view", "fees");
  const canFees = (s: StudentListItem) =>
    can(grants, "view", "fees", { branchId: s.branchId });
  return items
    .filter((s) => {
      const section = s.sectionId ? sectionById.get(s.sectionId) : undefined;
      const grade = section ? gradeById.get(section.gradeId) : undefined;
      const guardians = guardiansOf.get(s.id) ?? [];
      return (
        allows(f, { branchId: s.branchId, sectionId: s.sectionId }) &&
        (params.branchId === null || s.branchId === params.branchId) &&
        (!params.sectionId || s.sectionId === params.sectionId) &&
        (!params.gradeId || grade?.id === params.gradeId) &&
        (!params.stageId || grade?.stageId === params.stageId) &&
        (!params.gender || s.gender === params.gender) &&
        (!params.status || s.status === params.status) &&
        (!params.standing ||
          !anyFees ||
          (canFees(s) && s.standing === params.standing)) &&
        (search.trim() === "" ||
          textOrPhone(
            search,
            guardians.flatMap((g) => [g.phone, g.altPhone]),
            s.fullName,
            s.studentNumber,
            ...guardians.map((g) => g.fullName),
          ))
      );
    })
    .map((s) =>
      canFees(s) ? s : { ...s, standing: null, familyAccountId: null },
    );
}

export function mockStudents(k: Kernel): StudentsRepository {
  const {
    placementOf,
    visible,
    guardianReachable,
    childrenOf,
    shapeGuardian,
    requireGuardianIdentityWrite,
  } = scopeHelpers(k);

  /**
   * Import needs to create students and enrollments in the branch; returns
   * whether identity columns may be written (module on + permission).
   */
  const importAccess = (branchId: Id): boolean => {
    k.require("create", "students", { branchId });
    k.require("create", "enrollments", { branchId });
    return (
      isModuleEnabled(k.db().school.enabledModules, "identity") &&
      can(k.actor().grants, "update", "student_identity", { branchId })
    );
  };

  /** Scope and rights of a registration, checked on the section's branch. */
  const checkRegister = (input: RegisterStudentInput) => {
    const db = k.db();
    const section = db.sections.find((s) => s.id === input.placement.sectionId);
    if (!section) throw notFound("الشعبة");
    const target = { branchId: section.branchId, sectionId: section.id };
    if (input.identity) k.requireModule("identity");
    // Scope is checked against the section's branch, whatever the UI shows.
    const a = k.require("create", "students", target);
    if (!can(a.grants, "create", "enrollments", target)) throw forbidden();
    if (
      input.guardians.some((g) => g.guardian.mode === "new") &&
      !can(a.grants, "create", "guardians", target)
    )
      throw forbidden("ليست لديك صلاحية إضافة أولياء أمور");
    for (const g of input.guardians) {
      if (g.guardian.mode === "new")
        requireGuardianIdentityWrite(
          null,
          g.guardian.data,
          a.grants,
          section.branchId,
        );
    }
    return {
      section,
      target,
      grants: a.grants,
      opts: {
        canWriteSensitive: can(a.grants, "update", "student_sensitive", target),
        canWriteIdentity: can(a.grants, "update", "student_identity", target),
      },
    };
  };

  return {
    list: (params) =>
      k.run(() => {
        const f = k.access("view", "students");
        const rows = filterStudentList(k, f, params);
        return page(
          rows,
          { sortBy: "fullName", ...params },
          {
            fullName: byText((s) => s.fullName),
            studentNumber: byText((s) => s.studentNumber),
            grade: byText((s) => s.gradeName),
            attendanceRate: byNumber((s) => s.attendanceRate),
          },
        );
      }),

    get: (id) =>
      k.run((): StudentDetail => {
        const f = k.access("view", "students");
        const db = k.db();
        const student = db.students.find((s) => s.id === id);
        if (!student) throw notFound("الطالب");
        if (!visible(id, f)) throw forbidden();
        const years = new Map(db.academicYears.map((y) => [y.id, y.name]));
        const links = db.studentGuardians.filter((g) => g.studentId === id);
        return {
          student,
          enrollments: db.enrollments
            .filter((e) => e.studentId === id)
            .sort((a, b) => b.startDate.localeCompare(a.startDate))
            .map((e) => {
              const section = db.sections.find((s) => s.id === e.sectionId);
              return {
                ...e,
                academicYearName: years.get(e.academicYearId) ?? "",
                branchName:
                  db.branches.find((b) => b.id === e.branchId)?.name ?? "",
                sectionName: section?.name ?? "",
                gradeName:
                  db.grades.find((g) => g.id === section?.gradeId)?.name ?? "",
              };
            }),
          guardians: links.flatMap((link) => {
            const guardian = db.guardians.find((g) => g.id === link.guardianId);
            return guardian
              ? [
                  {
                    link,
                    guardian: shapeGuardian(guardian),
                    otherChildren: childrenOf(guardian.id, f).filter(
                      (c) => c.id !== id,
                    ),
                  },
                ]
              : [];
          }),
        };
      }),

    getSensitive: (id) =>
      k.run(() => {
        const db = k.db();
        if (!db.students.some((s) => s.id === id)) throw notFound("الطالب");
        k.require("view", "student_sensitive", placementOf(db, id));
        return db.studentSensitive.find((r) => r.studentId === id) ?? null;
      }),

    updateSensitive: (id, input) =>
      k.run(() => {
        const db = k.db();
        if (!db.students.some((s) => s.id === id)) throw notFound("الطالب");
        const target = placementOf(db, id);
        k.require("update", "student_sensitive", target);
        return updateStudentSensitive(k.opContext(target.branchId), id, input);
      }),

    getIdentity: (id) =>
      k.run(() => {
        k.requireModule("identity");
        const db = k.db();
        if (!db.students.some((s) => s.id === id)) throw notFound("الطالب");
        k.require("view", "student_identity", placementOf(db, id));
        return db.studentIdentity.find((r) => r.studentId === id) ?? null;
      }),

    updateIdentity: (id, input) =>
      k.run(() => {
        k.requireModule("identity");
        const db = k.db();
        if (!db.students.some((s) => s.id === id)) throw notFound("الطالب");
        const target = placementOf(db, id);
        k.require("update", "student_identity", target);
        return updateStudentIdentity(k.opContext(target.branchId), id, input);
      }),

    checkDocumentDuplicate: ({ excludeStudentId, ...doc }) =>
      k.run(() => {
        k.requireModule("identity");
        // Only people who may edit identity data are told about other holders.
        const f = k.access("update", "student_identity");
        const sf = accessFilter(f.actor.grants, "view", "students");
        const db = k.db();
        const all = findDocumentDuplicates(db, doc, excludeStudentId);
        const shown = all.filter((r) => visible(r.studentId, sf));
        return {
          matches: shown.flatMap((r) => {
            const s = db.students.find((x) => x.id === r.studentId);
            if (!s) return [];
            const { branchId } = placementOf(db, s.id);
            return [
              {
                id: s.id,
                studentNumber: s.studentNumber,
                fullName: s.fullName,
                status: s.status,
                birthDate: s.birthDate,
                branchName:
                  db.branches.find((b) => b.id === branchId)?.name ?? null,
              },
            ];
          }),
          hiddenCount: all.length - shown.length,
        };
      }),

    identityReport: (params) =>
      k.run((): IdentityReport => {
        k.requireModule("identity");
        const f = k.access("view", "student_identity");
        const db = k.db();
        const scope = inIdentityScope(db, params, f);
        const all = identityReportRows(db, params.academicYearId, (b) =>
          k.today(b),
        ).filter(scope);
        const matching = all.filter((r) => passesIdentityFilters(r, params));
        const search = params.search ?? "";
        const rows = matching.filter(
          (r) =>
            !search || matchesNameSearch(search, r.fullName, r.studentNumber),
        );
        const byGrade = (a: (typeof rows)[number], b: (typeof rows)[number]) =>
          (a.gradeName ?? "").localeCompare(b.gradeName ?? "", "ar") ||
          (a.sectionName ?? "").localeCompare(b.sectionName ?? "", "ar") ||
          a.fullName.localeCompare(b.fullName, "ar");
        const sorted = [...rows].sort(byGrade);
        return {
          rows: page(
            sorted,
            { sortBy: "grade", ...params },
            {
              fullName: byText((r) => r.fullName),
              studentNumber: byText((r) => r.studentNumber),
              grade: byGrade,
              completeness: byNumber((r) => r.filled),
            },
          ),
          sections: sectionCompleteness(db, all),
          alerts: {
            expired: all.filter((r) => r.expiry === "expired").length,
            expiring: all.filter((r) => r.expiry === "expiring").length,
          },
          incompleteIds: sorted
            .filter((r) => r.filled < r.total)
            .map((r) => r.studentId),
        };
      }),

    exportAll: (params) => k.run(() => buildStudentExport(k, params)),

    importPreview: (input) =>
      k.run(() =>
        previewImport(k.db(), input, {
          identityAllowed: importAccess(input.branchId),
        }),
      ),

    importBatch: (input) =>
      k.run(() => {
        const identityAllowed = importAccess(input.branchId);
        return k.transaction(() =>
          importStudents(k.opContext(input.branchId), input, {
            identityAllowed,
          }),
        );
      }),

    exportIdentity: (params) =>
      k.run((): IdentityExportRow[] => {
        k.requireModule("identity");
        const f = k.access("export", "student_identity");
        const db = k.db();
        const scope = inIdentityScope(db, params, f);
        const rows = identityReportRows(db, params.academicYearId, (b) =>
          k.today(b),
        )
          .filter(scope)
          .filter((r) => passesIdentityFilters(r, params))
          .sort(
            (a, b) =>
              (a.gradeName ?? "").localeCompare(b.gradeName ?? "", "ar") ||
              (a.sectionName ?? "").localeCompare(b.sectionName ?? "", "ar") ||
              a.fullName.localeCompare(b.fullName, "ar"),
          );
        const out = rows.flatMap((r): IdentityExportRow[] => {
          const s = db.students.find((x) => x.id === r.studentId);
          if (!s) return [];
          const id = db.studentIdentity.find((x) => x.studentId === s.id);
          return [
            {
              studentNumber: s.studentNumber,
              firstName: s.firstName,
              fatherName: s.fatherName,
              grandfatherName: s.grandfatherName,
              familyName: s.familyName,
              fullName: s.fullName,
              gender: s.gender,
              birthDate: s.birthDate,
              branchName:
                db.branches.find((b) => b.id === r.branchId)?.name ?? null,
              gradeName: r.gradeName,
              sectionName: r.sectionName,
              nationality: id?.nationality ?? null,
              documentType: id?.documentType ?? null,
              documentNumber: id?.documentNumber ?? null,
              issueDate: id?.issueDate ?? null,
              expiryDate: id?.expiryDate ?? null,
              issuePlace: id?.issuePlace ?? null,
              placeOfBirth: id?.placeOfBirth ?? null,
              motherFullName: id?.motherFullName ?? null,
              hasPhoto: s.photoAttachmentId !== null,
            },
          ];
        });
        // Who exported what, when and how much: the values are never logged.
        writeAudit(k.opContext(params.branchId), {
          action: "student.identity.export",
          entityType: "student_identity",
          entityId: params.academicYearId,
          branchId: params.branchId,
          after: {
            count: out.length,
            filters: {
              stageId: params.stageId ?? null,
              gradeId: params.gradeId ?? null,
              sectionId: params.sectionId ?? null,
              missing: params.missing ?? null,
              alerts: params.alerts ?? null,
            },
          },
        });
        return out;
      }),

    register: (input) =>
      k.run(() => {
        const { section, opts } = checkRegister(input);
        return registerStudent(k.opContext(section.branchId), input, opts);
      }),

    registerWithFees: (input) =>
      k.run(() => {
        const { section, target, grants, opts } = checkRegister(
          input.registration,
        );
        if (input.fees) {
          k.requireModule("fees");
          if (!can(grants, "update", "fees", target))
            throw forbidden("ليست لديك صلاحية تحديد الرسوم");
        }
        return k.transaction(() => {
          const ctx = k.opContext(section.branchId);
          const student = registerStudent(ctx, input.registration, opts);
          if (!input.fees) return { student, familyAccountId: null };
          const enrollment = ctx.db.enrollments.find(
            (e) =>
              e.studentId === student.id &&
              e.academicYearId === section.academicYearId,
          );
          if (!enrollment) throw notFound("تسجيل الطالب");
          try {
            const { familyAccountId } = setStudentFees(ctx, {
              ...input.fees,
              studentId: student.id,
              enrollmentId: enrollment.id,
            });
            return { student, familyAccountId };
          } catch (e) {
            // Nothing is saved; the form shows this on the fees step.
            if (e instanceof AppError)
              throw new AppError(e.code, e.message, {
                step: "fees",
                details: e.details,
              });
            throw e;
          }
        });
      }),

    registerFamily: (input) =>
      k.run(() => {
        const parsed = RegisterFamilyInput.safeParse(input);
        if (!parsed.success)
          throw validation("بيانات التسجيل غير صالحة", parsed.error.issues);
        const data = parsed.data;
        const db = k.db();
        const sections = data.children.map((c) =>
          db.sections.find((s) => s.id === c.placement.sectionId),
        );
        const first = sections[0];
        if (sections.some((s) => !s)) throw notFound("الشعبة");
        if (
          first &&
          sections.some(
            (s) =>
              s?.branchId !== first.branchId ||
              s?.academicYearId !== first.academicYearId,
          )
        )
          throw validation(
            "سجّل الأبناء في فرع واحد وعام واحد في المرة الواحدة",
          );
        let allowed: ReturnType<typeof checkRegister> | null = null;
        for (const c of data.children) {
          const one = checkRegister({
            student: c.student,
            guardians: [
              {
                guardian: data.guardian,
                relation: data.relation,
                isPayer: true,
                isPrimaryContact: true,
              },
            ],
            placement: c.placement,
            sensitive: c.sensitive,
            identity: c.identity,
            confirmDuplicateStudent: c.confirmDuplicateStudent,
          });
          allowed ??= one;
        }
        if (!allowed || !first) throw notFound("الشعبة");
        const withFees = data.fees !== null;
        if (data.fees) {
          k.requireModule("fees");
          if (!can(allowed.grants, "update", "fees", allowed.target))
            throw forbidden("ليست لديك صلاحية تحديد الرسوم");
        }
        return k.transaction(() =>
          registerFamily(k.opContext(first.branchId), data, {
            ...allowed.opts,
            withFees,
          }),
        );
      }),

    update: (id, input) =>
      k.run(() => {
        const target = placementOf(k.db(), id);
        k.require("update", "students", target);
        return updateStudent(k.opContext(target.branchId), id, input);
      }),

    searchGuardians: (query) =>
      k.run(() => {
        const f = k.access("view", "guardians");
        if (query.trim().length < 2) return [];
        return k
          .db()
          .guardians.filter(
            (g) =>
              guardianReachable(g.id, f) &&
              textOrPhone(query, [g.phone, g.altPhone], g.fullName),
          )
          .slice(0, 20)
          .map(shapeGuardian);
      }),

    lookupGuardians: (query) =>
      k.run((): GuardianLookup[] => {
        const f = k.access("view", "guardians");
        if (query.trim().length < 2) return [];
        const db = k.db();
        const studentsF = accessFilter(f.actor.grants, "view", "students");
        return db.guardians
          .filter(
            (g) =>
              guardianReachable(g.id, f) &&
              textOrPhone(query, [g.phone, g.altPhone], g.fullName),
          )
          .slice(0, 8)
          .map((g) => {
            const links = db.studentGuardians.filter(
              (l) => l.guardianId === g.id && visible(l.studentId, studentsF),
            );
            const counts = new Map<GuardianLookup["relation"], number>();
            for (const l of links)
              counts.set(l.relation, (counts.get(l.relation) ?? 0) + 1);
            const relation =
              [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ??
              "father";
            const isPayer = links.some((l) => l.isPayer);
            const payerIds = new Set(
              links.flatMap((l) =>
                db.studentGuardians
                  .filter((p) => p.studentId === l.studentId && p.isPayer)
                  .map((p) => p.guardianId),
              ),
            );
            const payerId =
              !isPayer && payerIds.size === 1 ? [...payerIds][0] : undefined;
            const payer = db.guardians.find((x) => x.id === payerId);
            return {
              guardian: shapeGuardian(g),
              relation,
              isPayer,
              payer: payer
                ? { id: payer.id, fullName: payer.fullName, phone: payer.phone }
                : null,
              children: childrenOf(g.id, studentsF).map((c) => {
                const enr = activeEnrollment(db, c.id);
                const section = db.sections.find(
                  (s) => s.id === enr?.sectionId,
                );
                return {
                  ...c,
                  gradeName:
                    db.grades.find((x) => x.id === section?.gradeId)?.name ??
                    null,
                };
              }),
            };
          });
      }),

    checkGuardianPhone: (phone, branchId) =>
      k.run(() => {
        const f = k.access("view", "guardians");
        const db = k.db();
        const e164 = normalizePhone(phone, countryCodeFor(db, branchId));
        if (!e164)
          return { phone: null, exists: false, guardian: null, children: [] };
        const found = guardiansWithPhone(db, e164)[0];
        if (!found)
          return { phone: e164, exists: false, guardian: null, children: [] };
        // A guardian of another branch exists but is not shown (limited scope).
        if (!guardianReachable(found.id, f))
          return { phone: e164, exists: true, guardian: null, children: [] };
        return {
          phone: e164,
          exists: true,
          guardian: shapeGuardian(found),
          children: childrenOf(
            found.id,
            accessFilter(f.actor.grants, "view", "students"),
          ),
        };
      }),

    checkDuplicateStudent: ({ fullName, birthDate, excludeStudentId }) =>
      k.run(() => {
        const f = k.access("view", "students");
        const db = k.db();
        const all = findDuplicateStudents(db, { fullName, birthDate }).filter(
          (s) => s.id !== excludeStudentId,
        );
        const shown = all.filter((s) => visible(s.id, f));
        return {
          matches: shown.map((s) => {
            const { branchId } = placementOf(db, s.id);
            return {
              id: s.id,
              studentNumber: s.studentNumber,
              fullName: s.fullName,
              status: s.status,
              birthDate: s.birthDate,
              branchName:
                db.branches.find((b) => b.id === branchId)?.name ?? null,
            };
          }),
          hiddenCount: all.length - shown.length,
        };
      }),

    linkGuardian: (studentId, input) =>
      k.run(() => {
        const db = k.db();
        if (!db.students.some((s) => s.id === studentId))
          throw notFound("الطالب");
        const target = placementOf(db, studentId);
        const a = k.require("update", "students", target);
        if (!can(a.grants, "update", "guardians", target)) throw forbidden();
        if (
          input.guardian.mode === "new" &&
          !can(a.grants, "create", "guardians", target)
        )
          throw forbidden("ليست لديك صلاحية إضافة أولياء أمور");
        if (input.guardian.mode === "new")
          requireGuardianIdentityWrite(
            null,
            input.guardian.data,
            a.grants,
            target.branchId,
          );
        return linkGuardian(
          k.opContext(target.branchId),
          studentId,
          input,
          target.branchId,
        );
      }),

    unlinkGuardian: (studentId, guardianId) =>
      k.run(() => {
        const db = k.db();
        const target = placementOf(db, studentId);
        const a = k.require("update", "students", target);
        if (!can(a.grants, "update", "guardians", target)) throw forbidden();
        unlinkGuardian(
          k.opContext(target.branchId),
          studentId,
          guardianId,
          target.branchId,
        );
      }),

    setPayer: (studentId, guardianId) =>
      k.run(() => {
        const db = k.db();
        const target = placementOf(db, studentId);
        const a = k.require("update", "students", target);
        if (!can(a.grants, "update", "guardians", target)) throw forbidden();
        setPayer(
          k.opContext(target.branchId),
          studentId,
          guardianId,
          target.branchId,
        );
      }),
  };
}

export function mockGuardians(k: Kernel): GuardiansRepository {
  const {
    placementOf,
    guardianReachable,
    childrenOf,
    shapeGuardian,
    requireGuardianIdentityWrite,
  } = scopeHelpers(k);

  return {
    list: (params) =>
      k.run(() => {
        const f = k.access("view", "guardians");
        const fs = accessFilter(f.actor.grants, "view", "students");
        const db = k.db();
        const rows: GuardianListItem[] = db.guardians
          .filter(
            (g) =>
              guardianReachable(g.id, f) &&
              textOrPhone(
                params.search ?? "",
                [g.phone, g.altPhone],
                g.fullName,
              ),
          )
          .map((g) => {
            const kids = childrenOf(g.id, fs);
            const branchIds = new Set(
              kids.map((c) => placementOf(db, c.id).branchId),
            );
            return {
              ...shapeGuardian(g),
              childrenCount: kids.length,
              branchNames: db.branches
                .filter((b) => branchIds.has(b.id))
                .map((b) => b.name),
            };
          });
        return page(
          rows,
          { sortBy: "fullName", ...params },
          {
            fullName: byText((g) => g.fullName),
            childrenCount: byNumber((g) => g.childrenCount),
          },
        );
      }),

    get: (id) =>
      k.run((): GuardianDetail => {
        const f = k.access("view", "guardians");
        const db = k.db();
        const guardian = db.guardians.find((g) => g.id === id);
        if (!guardian) throw notFound("ولي الأمر");
        if (!guardianReachable(id, f)) throw forbidden();
        const { grants } = f.actor;
        const kids = childrenOf(id, accessFilter(grants, "view", "students"));
        const standings = standingsByStudent(db, k.today(null));
        const children: GuardianChild[] = kids.map((c) => {
          const link = db.studentGuardians.find(
            (l) => l.studentId === c.id && l.guardianId === id,
          );
          const enr =
            latestEnrollment(
              db,
              c.id,
              db.academicYears.find((y) => y.isCurrent)?.id ?? "",
            ) ?? db.enrollments.find((e) => e.studentId === c.id);
          const section = db.sections.find((s) => s.id === enr?.sectionId);
          const canFees = can(grants, "view", "fees", {
            branchId: enr?.branchId,
          });
          return {
            ...c,
            relation: link?.relation ?? "other",
            isPayer: link?.isPayer ?? false,
            branchName:
              db.branches.find((b) => b.id === enr?.branchId)?.name ?? null,
            gradeName:
              db.grades.find((g) => g.id === section?.gradeId)?.name ?? null,
            sectionName: section?.name ?? null,
            standing: canFees ? (standings.get(c.id) ?? "none") : null,
          };
        });
        const feeKids = new Set(
          kids
            .filter((c) =>
              can(grants, "view", "fees", {
                branchId: placementOf(db, c.id).branchId,
              }),
            )
            .map((c) => c.id),
        );
        // The balance is the payer's family account (DEC-024), all years.
        const family = familyByGuardian(db, id) ?? null;
        const seesFees = feeKids.size > 0 || kids.length === 0;
        return {
          guardian: shapeGuardian(guardian),
          familyAccountId: seesFees ? (family?.id ?? null) : null,
          children,
          balances: !seesFees
            ? null
            : family
              ? familySummaries(db, family.id, k.today(null)).map((x) => ({
                  currency: x.currency,
                  remainingMinor: x.remainingMinor,
                  overdueMinor: x.overdueMinor,
                }))
              : [],
        };
      }),

    update: (id, input) =>
      k.run((): Guardian => {
        const db = k.db();
        if (!db.guardians.some((g) => g.id === id)) throw notFound("ولي الأمر");
        const f = k.access("update", "guardians");
        if (!guardianReachable(id, f)) throw forbidden();
        const links = db.studentGuardians.filter((l) => l.guardianId === id);
        const branchId = links[0]
          ? placementOf(db, links[0].studentId).branchId
          : null;
        requireGuardianIdentityWrite(id, input, f.actor.grants, branchId);
        return shapeGuardian(
          updateGuardian(k.opContext(branchId), id, input, branchId),
        );
      }),
  };
}

export function mockAttachments(k: Kernel): AttachmentsRepository {
  const { visible } = scopeHelpers(k);
  return {
    upload: (input) =>
      k.run(() => {
        const { grants } = k.actor();
        const allowed =
          can(grants, "create", "students") ||
          can(grants, "update", "students") ||
          can(grants, "update", "student_identity") ||
          can(grants, "update", "school_settings") ||
          // A bank transfer notice on a receipt.
          can(grants, "create", "payments");
        if (!allowed) throw forbidden();
        return { id: uploadAttachment(k.opContext(null), input).id };
      }),

    get: (id) =>
      k.run(() => {
        const db = k.db();
        const row = db.attachments.find((a) => a.id === id);
        if (!row) throw notFound("الملف");
        const owners = db.students.filter((s) => s.photoAttachmentId === id);
        const notices = db.paymentLines.filter((l) => l.attachmentId === id);
        // The school logo is part of every receipt (also an earlier logo
        // frozen in one): any signed-in user may read it.
        if (
          db.school.logoAttachmentId === id ||
          db.payments.some((p) => p.receipt?.school.logoAttachmentId === id)
        ) {
          k.actor();
        } else if (notices.length > 0) {
          const f = k.access("view", "payments");
          const ok = notices.some((l) => {
            const p = db.payments.find((x) => x.id === l.paymentId);
            return p !== undefined && allows(f, { branchId: p.branchId });
          });
          if (!ok && db.attachments.find((a) => a.id === id)?.createdBy !== f.actor.user.id)
            throw forbidden();
        } else if (owners.length === 0) {
          // Not attached yet: only the uploader sees it.
          if (row.createdBy !== k.actor().user.id) throw forbidden();
        } else {
          const f = k.access("view", "students");
          if (!owners.some((s) => visible(s.id, f))) throw forbidden();
        }
        return { id: row.id, mimeType: row.mimeType, url: row.dataUrl };
      }),
  };
}
