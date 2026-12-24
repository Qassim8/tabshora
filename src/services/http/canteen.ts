/** The canteen over HTTP (docs/server/02-api.md §7.9, DEC-049). */
import {
  CanteenPurchase,
  CanteenRevenue,
  CanteenReport,
  CanteenSummary,
  CanteenWeek,
} from "@/shared/schemas";
import type { CanteenRepository } from "../contracts";
import { keyedWriter, type Requester } from "./request";

export const httpCanteen = (request: Requester): CanteenRepository => {
  const write = keyedWriter(request);
  return {
    week: async (p) => CanteenWeek.parse(await request("/v1/canteen/week", { query: { ...p } })),
    summary: async (p) => CanteenSummary.parse(await request("/v1/canteen/summary", { query: { ...p } })),
    report: async (p) => CanteenReport.parse(await request("/v1/canteen/report", { query: { ...p } })),
    createRevenue: async (input, key) => CanteenRevenue.parse(await write("POST", "/v1/canteen/revenues", key, input)),
    updateRevenue: async (id, input, key) =>
      CanteenRevenue.parse(await write("PUT", `/v1/canteen/revenues/${id}`, key, input)),
    cancelRevenue: async (id, input, key) =>
      CanteenRevenue.parse(await write("POST", `/v1/canteen/revenues/${id}/cancel`, key, input)),
    createPurchase: async (input, key) => CanteenPurchase.parse(await write("POST", "/v1/canteen/purchases", key, input)),
    updatePurchase: async (id, input, key) =>
      CanteenPurchase.parse(await write("PUT", `/v1/canteen/purchases/${id}`, key, input)),
    cancelPurchase: async (id, input, key) =>
      CanteenPurchase.parse(await write("POST", `/v1/canteen/purchases/${id}/cancel`, key, input)),
  };
};
