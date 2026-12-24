/** The figures of «الرئيسية» over HTTP (docs/server/02-api.md §7.12, DEC-051). */
import { ActivityDashboard, MoneyDashboard, StudentsDashboard } from "@/shared/schemas";
import type { DashboardRepository } from "../contracts";
import type { Requester } from "./request";

export const httpDashboard = (request: Requester): DashboardRepository => ({
  money: async (p) => MoneyDashboard.parse(await request("/v1/dashboard/money", { query: { ...p } })),
  students: async (p) => StudentsDashboard.parse(await request("/v1/dashboard/students", { query: { ...p } })),
  activity: async (p) => ActivityDashboard.parse(await request("/v1/dashboard/activity", { query: { ...p } })),
});
