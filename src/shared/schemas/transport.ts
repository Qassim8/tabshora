import { z } from "zod";
import {
  archiveFields,
  auditFields,
  CurrencyCode,
  Id,
  IsoDate,
  MinorAmount,
} from "./common";

export const TransportBilling = z.enum(["monthly", "termly", "yearly"]);

export const TransportRoute = z.object({
  id: Id,
  branchId: Id,
  name: z.string().min(1),
  driverName: z.string().nullable(),
  driverPhone: z.string().nullable(),
  supervisorEmployeeId: Id.nullable(),
  capacity: z.int().positive(),
  feeMinor: MinorAmount.nonnegative(),
  currency: CurrencyCode,
  billing: TransportBilling,
  ...auditFields,
  ...archiveFields,
});
export type TransportRoute = z.infer<typeof TransportRoute>;

export const RouteStop = z.object({
  id: Id,
  routeId: Id,
  name: z.string().min(1),
  order: z.int().min(1),
  /** "HH:mm" local school time. */
  pickupTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable(),
  ...auditFields,
});
export type RouteStop = z.infer<typeof RouteStop>;

export const TransportDirection = z.enum(["to_school", "from_school", "both"]);
export const SubscriptionStatus = z.enum(["active", "suspended", "ended"]);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatus>;

export const TransportSubscription = z.object({
  id: Id,
  routeId: Id,
  stopId: Id.nullable(),
  studentId: Id,
  enrollmentId: Id,
  direction: TransportDirection,
  status: SubscriptionStatus,
  startDate: IsoDate,
  endDate: IsoDate.nullable(),
  ...auditFields,
});
export type TransportSubscription = z.infer<typeof TransportSubscription>;
