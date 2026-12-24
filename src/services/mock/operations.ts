import type { AuditLogItem } from "@/shared/schemas";
import { notFound } from "@/shared/errors";
import { allows } from "@/shared/permissions";
import { matchesSearch } from "@/shared/text";
import type {
  AuditRepository,
  EmployeesRepository,
  TransportRepository,
} from "../contracts";
import { byText, page, type Kernel } from "./kernel";
import { employeeListItems } from "./readModels";

export function mockTransport(k: Kernel): TransportRepository {
  return {
    listRoutes: ({ branchId }) =>
      k.run(() => {
        const f = k.access("view", "transport");
        const db = k.db();
        return db.transportRoutes
          .filter(
            (r) =>
              r.archivedAt === null &&
              allows(f, { branchId: r.branchId, routeId: r.id }) &&
              (branchId === null || r.branchId === branchId),
          )
          .map((r) => ({
            ...r,
            branchName:
              db.branches.find((b) => b.id === r.branchId)?.name ?? "",
            stopsCount: db.routeStops.filter((s) => s.routeId === r.id).length,
            activeSubscribers: db.transportSubscriptions.filter(
              (s) => s.routeId === r.id && s.status === "active",
            ).length,
          }));
      }),
    listSubscriptions: (routeId) =>
      k.run(() => {
        const db = k.db();
        const route = db.transportRoutes.find((r) => r.id === routeId);
        if (!route) throw notFound("المسار");
        k.require("view", "transport", { branchId: route.branchId, routeId });
        return db.transportSubscriptions.filter((s) => s.routeId === routeId);
      }),
  };
}

export function mockEmployees(k: Kernel): EmployeesRepository {
  return {
    list: (params) =>
      k.run(() => {
        const f = k.access("view", "employees");
        const rows = employeeListItems(k.db(), params.academicYearId).filter(
          (e) =>
            allows(f, { branchId: e.branchId }) &&
            (params.branchId === null || e.branchId === params.branchId) &&
            (!params.kind || e.kind === params.kind) &&
            (!params.specialty || e.specialty === params.specialty) &&
            matchesSearch(
              params.search ?? "",
              e.fullName,
              e.specialty,
              e.employeeNumber,
              e.phone,
            ),
        );
        return page(
          rows,
          { sortBy: "fullName", ...params },
          {
            fullName: byText((e) => e.fullName),
            hireDate: byText((e) => e.hireDate),
          },
        );
      }),
    get: (id, academicYearId) =>
      k.run(() => {
        const e = employeeListItems(k.db(), academicYearId).find(
          (x) => x.id === id,
        );
        if (!e) throw notFound("الموظف");
        k.require("view", "employees", { branchId: e.branchId });
        return e;
      }),
  };
}

export function mockAudit(k: Kernel): AuditRepository {
  return {
    list: (params) =>
      k.run(() => {
        const f = k.access("view", "audit_log");
        const db = k.db();
        const rows: AuditLogItem[] = db.auditLogs
          .filter(
            (l) =>
              (f.all ||
                (l.branchId !== null && allows(f, { branchId: l.branchId }))) &&
              (params.branchId === null || l.branchId === params.branchId) &&
              (!params.entityType || l.entityType === params.entityType) &&
              (!params.entityId || l.entityId === params.entityId),
          )
          .map((l) => ({
            ...l,
            actorName: db.users.find((u) => u.id === l.actorId)?.fullName ?? "",
          }));
        return page(
          rows,
          { sortBy: "at", sortDir: "desc", ...params },
          { at: byText((l) => l.at) },
        );
      }),
  };
}
