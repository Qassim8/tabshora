import type { Services } from "../contracts";
import { createKernel, guardedByModule, type MockOptions } from "./kernel";
import { mockAcademic, mockSchool, mockSession } from "./core";
import { mockPlatforms } from "./platforms";
import { mockEnrollments } from "./enrollments";
import { mockAttachments, mockGuardians, mockStudents } from "./students";
import { mockAttendance } from "./attendance";
import { mockCanteen } from "./canteen";
import { mockCash } from "./cash";
import { mockDashboard } from "./dashboard";
import { mockReports } from "./reports";
import { mockUsers } from "./users";
import {
  mockFinance,
  mockFinanceSettings,
  mockPublicReceipts,
} from "./finance";
import {
  mockAudit,
  mockEmployees,
  mockTransport,
} from "./operations";

export type { MockOptions } from "./kernel";

export function createMockServices(opts: MockOptions): Services {
  const k = createKernel(opts);
  return {
    session: mockSession(k),
    school: mockSchool(k),
    academic: mockAcademic(k),
    students: mockStudents(k),
    enrollments: mockEnrollments(k),
    platforms: guardedByModule(k, "platforms", mockPlatforms(k)),
    attachments: mockAttachments(k),
    guardians: mockGuardians(k),
    finance: guardedByModule(k, "fees", mockFinance(k)),
    financeSettings: guardedByModule(k, "fees", mockFinanceSettings(k)),
    publicReceipts: guardedByModule(k, "fees", mockPublicReceipts(k)),
    cash: guardedByModule(k, "cash", mockCash(k)),
    canteen: guardedByModule(k, "canteen", mockCanteen(k)),
    attendance: guardedByModule(k, "attendance", mockAttendance(k)),
    transport: guardedByModule(k, "transport", mockTransport(k)),
    employees: guardedByModule(k, "staff", mockEmployees(k)),
    audit: mockAudit(k),
    dashboard: mockDashboard(k),
    reports: guardedByModule(k, "fees", mockReports(k)),
    users: mockUsers(k),
  };
}
