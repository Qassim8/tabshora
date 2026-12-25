import type { IsoDate, Timezone } from "./schemas";

/**
 * "Today" as "YYYY-MM-DD" in the given IANA zone (DEC-011): never the
 * browser's or the server's own date. `now` is injectable for tests.
 */
export function today(timezone: Timezone, now: Date = new Date()): IsoDate {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Branch zone if set, otherwise the school's. */
export const effectiveTimezone = (
  school: { timezone: Timezone },
  branch?: { timezone: Timezone | null } | null,
): Timezone => branch?.timezone ?? school.timezone;

/** Whole years between two calendar dates (age, years of service). */
export function yearsBetween(from: IsoDate, to: IsoDate): number {
  const [fy = 0, fm = 0, fd = 0] = from.split("-").map(Number);
  const [ty = 0, tm = 0, td = 0] = to.split("-").map(Number);
  let years = ty - fy;
  if (tm < fm || (tm === fm && td < fd)) years -= 1;
  return Math.max(0, years);
}

/** Arabic relative time, e.g. "قبل 3 ساعات". */
export function relativeTimeAr(iso: string, now: Date = new Date()): string {
  const diffSec = Math.round((new Date(iso).getTime() - now.getTime()) / 1000);
  const rtf = new Intl.RelativeTimeFormat("ar", { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31536000],
    ["month", 2592000],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  for (const [unit, secs] of units) {
    if (Math.abs(diffSec) >= secs)
      return rtf.format(Math.round(diffSec / secs), unit);
  }
  return rtf.format(diffSec, "second");
}

/** Arabic weekday name of a calendar date. */
export const weekdayAr = (date: IsoDate): string =>
  new Intl.DateTimeFormat("ar", { weekday: "long", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );

/** Readable Arabic date with Latin digits, e.g. "الخميس 4 ديسمبر 2026". */
export function formatDateAr(date: IsoDate): string {
  const parts = new Intl.DateTimeFormat("ar-u-nu-latn", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    // The calendar date itself: no zone shift (DEC-011).
    timeZone: "UTC",
  }).formatToParts(new Date(`${date}T00:00:00Z`));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${get("weekday")} ${get("day")} ${get("month")} ${get("year")}`;
}

const nameOf = (at: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("ar-u-nu-latn-ca-gregory", {
    ...options,
    timeZone: "UTC",
  }).format(new Date(`${at}T00:00:00Z`));

/** "ديسمبر" of "2026-12", with its year when asked. */
export const monthNameAr = (month: string, withYear = false): string =>
  nameOf(`${month}-01`, {
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
  });

/** "3 ديسمبر": a day where the year is already known. */
export const dayMonthAr = (date: IsoDate): string =>
  nameOf(date, { day: "numeric", month: "long" });

/** Calendar arithmetic on a date with no time (no zone involved). */
export function addDays(date: IsoDate, days: number): IsoDate {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The first and the last day of a "YYYY-MM" month. */
export function monthRange(month: string): { from: IsoDate; to: IsoDate } {
  const [y = 0, m = 1] = month.split("-").map(Number);
  // Day 0 of the next month is the last of this one.
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

/** "YYYY-MM-DD HH:mm" in the zone (titles of exported files). */
export function localDateTime(timezone: Timezone, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}
