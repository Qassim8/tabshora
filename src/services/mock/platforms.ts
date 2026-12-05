import type {
  ExternalPlatform,
  Id,
  PlatformEntry,
  PlatformQueue,
  PlatformQueueRow,
  SectionEntryProgress,
  StudentPlatformStatus,
} from "@/shared/schemas";
import { forbidden, notFound } from "@/shared/errors";
import { allows, can } from "@/shared/permissions";
import {
  entryProgress,
  lockState,
  platformValue,
  type EntryContext,
} from "@/shared/platformEntry";
import { identityReportRows } from "@/mocks/ops/identity";
import {
  assignSection,
  lockRegistration,
  markRegistration,
  registrationOf,
  releaseRegistration,
  requirePlatform,
  savePlatform,
} from "@/mocks/ops/platforms";
import { latestEnrollment } from "@/mocks/ops/queries";
import type { MockDb } from "@/mocks/types";
import type { PlatformsRepository } from "../contracts";
import type { Kernel } from "./kernel";

/** Missing values of one student for a platform, from the same data the screen shows. */
function entryContext(
  db: MockDb,
  studentId: Id,
  academicYearId: Id,
): EntryContext {
  const st = db.students.find((s) => s.id === studentId);
  if (!st) throw notFound("الطالب");
  const enr = latestEnrollment(db, studentId, academicYearId);
  const section = db.sections.find((s) => s.id === enr?.sectionId);
  const grade = db.grades.find((g) => g.id === section?.gradeId);
  const id = db.studentIdentity.find((r) => r.studentId === studentId);
  const links = db.studentGuardians.filter((l) => l.studentId === studentId);
  const link = links.find((l) => l.isPayer) ?? links[0];
  const g = db.guardians.find((x) => x.id === link?.guardianId);
  return {
    student: {
      studentNumber: st.studentNumber,
      firstName: st.firstName,
      fatherName: st.fatherName,
      grandfatherName: st.grandfatherName,
      familyName: st.familyName,
      fullName: st.fullName,
      gender: st.gender,
      birthDate: st.birthDate,
      gradeName: grade?.name ?? null,
      sectionName: section?.name ?? null,
    },
    identity: id
      ? {
          nationality: id.nationality,
          documentType: id.documentType,
          documentNumber: id.documentNumber,
          issueDate: id.issueDate,
          expiryDate: id.expiryDate,
          issuePlace: id.issuePlace,
          placeOfBirth: id.placeOfBirth,
          motherFullName: id.motherFullName,
        }
      : null,
    guardian: g
      ? {
          fullName: g.fullName,
          phone: g.phone,
          documentNumber: g.documentNumber ?? null,
        }
      : null,
  };
}

const missingCount = (platform: ExternalPlatform, c: EntryContext) =>
  platform.fields.filter((f) => f.required && platformValue(f, c) === null)
    .length;

export function mockPlatforms(k: Kernel): PlatformsRepository {
  const placementOf = (db: MockDb, studentId: Id, academicYearId: Id) => {
    const enr = latestEnrollment(db, studentId, academicYearId);
    return { branchId: enr?.branchId ?? null, sectionId: enr?.sectionId ?? null };
  };
  /** Entering needs to see and edit the student's identity data. */
  const requireEntry = (
    action: "view" | "update",
    studentId: Id,
    academicYearId: Id,
  ) => {
    const db = k.db();
    if (!db.students.some((s) => s.id === studentId)) throw notFound("الطالب");
    k.require("view", "external_platform");
    return k.require(
      action === "view" ? "view" : "update",
      "student_identity",
      placementOf(db, studentId, academicYearId),
    );
  };

  return {
    list: () =>
      k.run(() => {
        k.require("view", "external_platform");
        return k.db().externalPlatforms.filter((p) => p.archivedAt === null);
      }),

    save: (id, input) =>
      k.run(() => {
        k.require("update", "external_platform");
        return savePlatform(k.opContext(null), id, input);
      }),

    queue: (params) =>
      k.run((): PlatformQueue => {
        const f = k.access("view", "student_identity");
        k.require("view", "external_platform");
        const db = k.db();
        const me = k.actor().user.id;
        const now = k.opContext(null).now;
        const platform = requirePlatform(db, params.platformId);
        const assigned = new Map(
          db.platformAssignments
            .filter(
              (a) =>
                a.platformId === params.platformId &&
                a.academicYearId === params.academicYearId,
            )
            .map((a) => [a.sectionId, a.userId] as const),
        );
        const gradeIds = params.stageId
          ? new Set(
              db.grades
                .filter((g) => g.stageId === params.stageId)
                .map((g) => g.id),
            )
          : null;
        const inScope = identityReportRows(db, params.academicYearId, (b) =>
          k.today(b),
        ).filter((r) => {
          const section = db.sections.find((s) => s.id === r.sectionId);
          return (
            allows(f, { branchId: r.branchId, sectionId: r.sectionId }) &&
            (params.branchId === null || r.branchId === params.branchId) &&
            (!params.sectionId || r.sectionId === params.sectionId) &&
            (!params.gradeId || section?.gradeId === params.gradeId) &&
            (!gradeIds || (section ? gradeIds.has(section.gradeId) : false)) &&
            (!params.mine || assigned.get(r.sectionId ?? "") === me)
          );
        });

        const all: PlatformQueueRow[] = inScope
          .sort(
            (a, b) =>
              (a.gradeName ?? "").localeCompare(b.gradeName ?? "", "ar") ||
              (a.sectionName ?? "").localeCompare(b.sectionName ?? "", "ar") ||
              a.fullName.localeCompare(b.fullName, "ar"),
          )
          .map((r) => {
            const reg = registrationOf(
              db,
              params.platformId,
              r.studentId,
              params.academicYearId,
            );
            const locked = lockState(reg ?? null, me, now) === "other";
            return {
              studentId: r.studentId,
              studentNumber: r.studentNumber,
              fullName: r.fullName,
              photoAttachmentId: r.photoAttachmentId,
              sectionId: r.sectionId,
              sectionName: r.sectionName,
              gradeName: r.gradeName,
              status: reg?.status ?? "pending",
              externalReference: reg?.externalReference ?? null,
              note: reg?.note ?? null,
              missingCount: missingCount(
                platform,
                entryContext(db, r.studentId, params.academicYearId),
              ),
              lockedByName: locked
                ? (db.users.find((u) => u.id === reg?.lockedBy)?.fullName ??
                  "زميل")
                : null,
            };
          });

        const sections: SectionEntryProgress[] = [];
        for (const sectionId of new Set(all.map((r) => r.sectionId))) {
          if (!sectionId) continue;
          const rows = all.filter((r) => r.sectionId === sectionId);
          const section = db.sections.find((s) => s.id === sectionId);
          const grade = db.grades.find((g) => g.id === section?.gradeId);
          const userId = assigned.get(sectionId);
          const user = db.users.find((u) => u.id === userId);
          sections.push({
            sectionId,
            sectionName: section?.name ?? "",
            gradeName: grade?.name ?? "",
            assignedTo: user ? { id: user.id, name: user.fullName } : null,
            ...entryProgress(rows.map((r) => r.status)),
          });
        }
        return {
          rows: all.filter((r) => !params.status || r.status === params.status),
          sections,
          total: entryProgress(all.map((r) => r.status)),
        };
      }),

    getEntry: (platformId, studentId, academicYearId) =>
      k.run((): PlatformEntry => {
        requireEntry("view", studentId, academicYearId);
        const db = k.db();
        const platform = requirePlatform(db, platformId);
        const st = db.students.find((s) => s.id === studentId);
        return {
          platform,
          studentId,
          photoAttachmentId: st?.photoAttachmentId ?? null,
          context: entryContext(db, studentId, academicYearId),
          registration:
            registrationOf(db, platformId, studentId, academicYearId) ?? null,
        };
      }),

    acquire: (platformId, studentId, academicYearId) =>
      k.run(() => {
        requireEntry("update", studentId, academicYearId);
        const target = placementOf(k.db(), studentId, academicYearId);
        lockRegistration(
          k.opContext(target.branchId),
          platformId,
          studentId,
          academicYearId,
        );
      }),

    release: (platformId, studentId, academicYearId) =>
      k.run(() => {
        requireEntry("update", studentId, academicYearId);
        const target = placementOf(k.db(), studentId, academicYearId);
        releaseRegistration(
          k.opContext(target.branchId),
          platformId,
          studentId,
          academicYearId,
        );
      }),

    mark: (platformId, studentId, academicYearId, input) =>
      k.run(() => {
        requireEntry("update", studentId, academicYearId);
        const target = placementOf(k.db(), studentId, academicYearId);
        return markRegistration(
          k.opContext(target.branchId),
          platformId,
          studentId,
          academicYearId,
          input,
        );
      }),

    assign: (platformId, academicYearId, sectionId, userId) =>
      k.run(() => {
        const db = k.db();
        const section = db.sections.find((s) => s.id === sectionId);
        if (!section) throw notFound("الشعبة");
        k.require("update", "external_platform", {
          branchId: section.branchId,
        });
        assignSection(
          k.opContext(section.branchId),
          platformId,
          academicYearId,
          sectionId,
          userId,
        );
      }),

    assignees: () =>
      k.run(() => {
        k.require("view", "external_platform");
        const db = k.db();
        return db.users
          .filter((u) => u.isActive)
          .filter((u) =>
            can(
              k.grantsOf(u.id),
              "update",
              "student_identity",
            ),
          )
          .map((u) => ({ id: u.id, name: u.fullName }));
      }),

    forStudent: (studentId, academicYearId) =>
      k.run((): StudentPlatformStatus[] => {
        const db = k.db();
        if (!db.students.some((s) => s.id === studentId))
          throw notFound("الطالب");
        k.require(
          "view",
          "student_identity",
          placementOf(db, studentId, academicYearId),
        );
        if (!can(k.actor().grants, "view", "external_platform"))
          throw forbidden();
        return db.externalPlatforms
          .filter((p) => p.archivedAt === null)
          .map((p) => {
            const reg = registrationOf(db, p.id, studentId, academicYearId);
            return {
              platformId: p.id,
              platformName: p.name,
              status: reg?.status ?? "pending",
              externalReference: reg?.externalReference ?? null,
              note: reg?.note ?? null,
              enteredAt: reg?.enteredAt ?? null,
            };
          });
      }),
  };
}
