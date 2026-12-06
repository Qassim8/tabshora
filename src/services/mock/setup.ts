/**
 * Write side of the school and academic repositories (setup screens).
 * Each call checks permission and scope, then runs the operation in one
 * transaction, so a refusal half way leaves nothing behind.
 */
import { notFound } from "@/shared/errors";
import { allows } from "@/shared/permissions";
import type { ScopeTarget } from "@/shared/permissions";
import type { Id, PermissionAction, Resource } from "@/shared/schemas";
import {
  addSections,
  applyStructureTemplate,
  archiveBranch,
  archiveGrade,
  archiveSection,
  archiveStage,
  archiveYear,
  branchAdminItems,
  copySections,
  createBranch,
  createGrade,
  createSection,
  createStage,
  createYear,
  deleteGrade,
  deleteSection,
  deleteStage,
  moveGrade,
  moveStage,
  renameGrade,
  renameStage,
  restoreBranch,
  schoolCurrencyLocked,
  setCurrentYear,
  setupFacts,
  structureItems,
  updateBranch,
  updateSchool,
  updateSection,
  updateYear,
} from "@/mocks/ops/setup";
import type { AcademicRepository, SchoolRepository } from "../contracts";
import type { Kernel } from "./kernel";

type SchoolAdmin = Pick<
  SchoolRepository,
  | "getSetupFacts"
  | "updateSettings"
  | "isCurrencyLocked"
  | "listAllBranches"
  | "createBranch"
  | "updateBranch"
  | "archiveBranch"
  | "restoreBranch"
>;

/** School-wide data: needs the permission at school scope (no branch). */
const SCHOOL = { branchId: null } as const;

type Ctx = ReturnType<Kernel["opContext"]>;

/** Permission check, then the operation in one transaction (all inside the request). */
function writer(k: Kernel) {
  return <T>(
    action: PermissionAction,
    resource: Resource,
    target: ScopeTarget,
    fn: (ctx: Ctx) => T,
  ) =>
    k.run(() => {
      k.require(action, resource, target);
      return k.transaction(() => fn(k.opContext(target.branchId ?? null)));
    });
}

export function schoolAdmin(k: Kernel): SchoolAdmin {
  const write = writer(k);

  return {
    getSetupFacts: () =>
      k.run(() => {
        k.actor();
        return setupFacts(k.db());
      }),
    isCurrencyLocked: () =>
      k.run(() => {
        k.require("view", "school_settings");
        return schoolCurrencyLocked(k.db());
      }),
    updateSettings: (input) =>
      write("update", "school_settings", SCHOOL, (ctx) =>
        updateSchool(ctx, input),
      ),
    listAllBranches: () =>
      k.run(() => {
        const f = k.access("view", "branches");
        return branchAdminItems(k.db()).filter((b) =>
          allows(f, { branchId: b.id }),
        );
      }),
    createBranch: (input) =>
      write("create", "branches", SCHOOL, (ctx) => createBranch(ctx, input)),
    updateBranch: (id, input) =>
      write("update", "branches", { branchId: id }, (ctx) =>
        updateBranch(ctx, id, input),
      ),
    archiveBranch: (id) =>
      write("update", "branches", { branchId: id }, (ctx) =>
        archiveBranch(ctx, id),
      ),
    restoreBranch: (id) =>
      write("update", "branches", { branchId: id }, (ctx) =>
        restoreBranch(ctx, id),
      ),
  };
}

type AcademicAdmin = Omit<
  AcademicRepository,
  "listYears" | "listStages" | "listGrades" | "listSections" | "listTerms"
>;

export function academicAdmin(k: Kernel): AcademicAdmin {
  const write = writer(k);
  /** Scope of a section's branch (looked up inside the request). */
  const onSection = <T>(
    id: Id,
    action: PermissionAction,
    fn: (ctx: Ctx) => T,
  ) =>
    k.run(() => {
      const section = k.db().sections.find((x) => x.id === id);
      if (!section) throw notFound("الشعبة");
      const target = { branchId: section.branchId };
      k.require(action, "academic", target);
      return k.transaction(() => fn(k.opContext(section.branchId)));
    });

  return {
    createYear: (input) =>
      write("create", "academic", SCHOOL, (ctx) => createYear(ctx, input)),
    updateYear: (id, input) =>
      write("update", "academic", SCHOOL, (ctx) => updateYear(ctx, id, input)),
    setCurrentYear: (id) =>
      write("update", "academic", SCHOOL, (ctx) => setCurrentYear(ctx, id)),
    archiveYear: (id) =>
      write("update", "academic", SCHOOL, (ctx) => archiveYear(ctx, id)),

    structure: () =>
      k.run(() => {
        k.require("view", "academic");
        return structureItems(k.db());
      }),
    applyStructureTemplate: () =>
      write("create", "academic", SCHOOL, (ctx) => {
        applyStructureTemplate(ctx);
        return structureItems(ctx.db);
      }),
    createStage: (input) =>
      write("create", "academic", SCHOOL, (ctx) => createStage(ctx, input)),
    renameStage: (id, input) =>
      write("update", "academic", SCHOOL, (ctx) => renameStage(ctx, id, input)),
    moveStage: (id, direction) =>
      write("update", "academic", SCHOOL, (ctx) =>
        moveStage(ctx, id, direction),
      ),
    deleteStage: (id) =>
      write("update", "academic", SCHOOL, (ctx) => deleteStage(ctx, id)),
    archiveStage: (id) =>
      write("update", "academic", SCHOOL, (ctx) => archiveStage(ctx, id)),
    createGrade: (input) =>
      write("create", "academic", SCHOOL, (ctx) => createGrade(ctx, input)),
    renameGrade: (id, input) =>
      write("update", "academic", SCHOOL, (ctx) => renameGrade(ctx, id, input)),
    moveGrade: (id, direction) =>
      write("update", "academic", SCHOOL, (ctx) =>
        moveGrade(ctx, id, direction),
      ),
    deleteGrade: (id) =>
      write("update", "academic", SCHOOL, (ctx) => deleteGrade(ctx, id)),
    archiveGrade: (id) =>
      write("update", "academic", SCHOOL, (ctx) => archiveGrade(ctx, id)),

    createSection: (input) =>
      write("create", "academic", { branchId: input.branchId }, (ctx) =>
        createSection(ctx, input),
      ),
    updateSection: (id, input) =>
      onSection(id, "update", (ctx) => updateSection(ctx, id, input)),
    addSections: (input) =>
      write("create", "academic", { branchId: input.branchId }, (ctx) =>
        addSections(ctx, input),
      ),
    copySections: (input) =>
      write("create", "academic", { branchId: input.branchId }, (ctx) =>
        copySections(ctx, input),
      ),
    archiveSection: (id) =>
      onSection(id, "update", (ctx) => archiveSection(ctx, id)),
    deleteSection: (id) =>
      onSection(id, "update", (ctx) => deleteSection(ctx, id)),
  };
}
