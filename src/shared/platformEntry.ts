/**
 * What the platform-entry assistant shows and copies: where each field's
 * value comes from, how it is formatted, which keys copy it, and how soft
 * locks and progress are judged. Pure, so it is tested without a screen.
 */
import { countryName } from "./countries";
import { documentTypeLabels, genderLabels } from "./labels";
import { formatDateAr } from "./dates";
import { toLocalPhone, toWesternDigits } from "./phone";
import type {
  CopyFormat,
  ExternalRegistration,
  Gender,
  Id,
  IsoDate,
  IsoDateTime,
  PlatformField,
  PlatformSource,
  RegistrationStatus,
  StudentIdentity,
} from "./schemas";
import { LOCK_MINUTES } from "./schemas";

/** What a source is, which decides the formats on offer. */
export type SourceKind = "text" | "date" | "phone";

export const platformSources: Record<
  PlatformSource,
  { label: string; kind: SourceKind }
> = {
  studentNumber: { label: "رقم الطالب", kind: "text" },
  firstName: { label: "الاسم الأول", kind: "text" },
  fatherName: { label: "اسم الأب", kind: "text" },
  grandfatherName: { label: "اسم الجد", kind: "text" },
  familyName: { label: "اسم العائلة", kind: "text" },
  fullName: { label: "الاسم الكامل", kind: "text" },
  gender: { label: "الجنس", kind: "text" },
  birthDate: { label: "تاريخ الميلاد", kind: "date" },
  nationality: { label: "الجنسية (بالاسم)", kind: "text" },
  nationalityCode: { label: "الجنسية (رمز الدولة)", kind: "text" },
  documentType: { label: "نوع الوثيقة", kind: "text" },
  documentNumber: { label: "رقم الوثيقة", kind: "text" },
  issueDate: { label: "تاريخ إصدار الوثيقة", kind: "date" },
  expiryDate: { label: "تاريخ انتهاء الوثيقة", kind: "date" },
  issuePlace: { label: "مكان الإصدار", kind: "text" },
  placeOfBirth: { label: "مكان الميلاد", kind: "text" },
  motherFullName: { label: "اسم الأم", kind: "text" },
  gradeName: { label: "الصف", kind: "text" },
  sectionName: { label: "الشعبة", kind: "text" },
  guardianName: { label: "اسم ولي الأمر", kind: "text" },
  guardianPhone: { label: "هاتف ولي الأمر", kind: "phone" },
  guardianDocumentNumber: { label: "رقم هوية ولي الأمر", kind: "text" },
};

export const copyFormatLabels: Record<CopyFormat, string> = {
  text: "كما هو",
  date_iso: "تاريخ 2018-01-15",
  date_dmy: "تاريخ 15/01/2018",
  phone_local: "هاتف 0501234567",
  phone_e164: "هاتف +966501234567",
};

/** The formats that make sense for a source kind. */
export const formatsFor = (kind: SourceKind): CopyFormat[] =>
  kind === "date"
    ? ["date_iso", "date_dmy"]
    : kind === "phone"
      ? ["phone_local", "phone_e164"]
      : ["text"];

export const defaultFormatFor = (source: PlatformSource): CopyFormat =>
  formatsFor(platformSources[source].kind)[0] ?? "text";

/** Everything a source can read from, for one student. */
export type EntryContext = {
  student: {
    studentNumber: string;
    firstName: string;
    fatherName: string;
    grandfatherName: string | null;
    familyName: string;
    fullName: string;
    gender: Gender;
    birthDate: IsoDate;
    gradeName: string | null;
    sectionName: string | null;
  };
  identity: Pick<
    StudentIdentity,
    | "nationality"
    | "documentType"
    | "documentNumber"
    | "issueDate"
    | "expiryDate"
    | "issuePlace"
    | "placeOfBirth"
    | "motherFullName"
  > | null;
  /** The paying guardian. */
  guardian: {
    fullName: string;
    phone: string;
    documentNumber?: string | null;
  } | null;
};

const rawValue = (source: PlatformSource, c: EntryContext): string | null => {
  const s = c.student;
  const i = c.identity;
  switch (source) {
    case "studentNumber":
      return s.studentNumber;
    case "firstName":
      return s.firstName;
    case "fatherName":
      return s.fatherName;
    case "grandfatherName":
      return s.grandfatherName;
    case "familyName":
      return s.familyName;
    case "fullName":
      return s.fullName;
    case "gender":
      return genderLabels[s.gender];
    case "birthDate":
      return s.birthDate;
    case "nationality":
      return i?.nationality ? countryName(i.nationality) : null;
    case "nationalityCode":
      return i?.nationality ?? null;
    case "documentType":
      return i?.documentType ? documentTypeLabels[i.documentType] : null;
    case "documentNumber":
      return i?.documentNumber ?? null;
    case "issueDate":
      return i?.issueDate ?? null;
    case "expiryDate":
      return i?.expiryDate ?? null;
    case "issuePlace":
      return i?.issuePlace ?? null;
    case "placeOfBirth":
      return i?.placeOfBirth ?? null;
    case "motherFullName":
      return i?.motherFullName ?? null;
    case "gradeName":
      return s.gradeName;
    case "sectionName":
      return s.sectionName;
    case "guardianName":
      return c.guardian?.fullName ?? null;
    case "guardianPhone":
      return c.guardian?.phone ?? null;
    case "guardianDocumentNumber":
      return c.guardian?.documentNumber ?? null;
  }
};

const dmy = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
};

/**
 * The text to copy for one platform field, or null when the student has
 * nothing for it (the screen then shows "missing"). Digits are always Latin.
 */
export function platformValue(
  field: Pick<PlatformField, "source" | "format">,
  c: EntryContext,
): string | null {
  const raw = rawValue(field.source, c);
  if (raw === null || raw.trim() === "") return null;
  let out = raw.trim();
  switch (field.format) {
    case "date_iso":
      break;
    case "date_dmy":
      out = dmy(out);
      break;
    case "phone_local":
      out = toLocalPhone(out);
      break;
    case "phone_e164":
    case "text":
      break;
  }
  return toWesternDigits(out);
}

/** Readable date for the screen only (never copied). */
export const readableDate = (iso: IsoDate): string => formatDateAr(iso);

/* ---------- keyboard ---------- */

/**
 * Ctrl+Shift+1…9 (Cmd+Shift on Mac) copy fields 1…9; 0 copies the tenth.
 * Reads the physical key (`code`), so it works on an Arabic layout too.
 * Returns the zero-based field index, or null if it is not a copy shortcut.
 */
export function copyShortcutIndex(e: {
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): number | null {
  if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey) return null;
  const m = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
  if (!m) return null;
  const n = Number(m[1]);
  return n === 0 ? 9 : n - 1;
}

/** The label shown next to a copy button, e.g. "Ctrl+Shift+3". */
export const shortcutLabel = (index: number, mac: boolean): string | null =>
  index > 9 ? null : `${mac ? "⌘" : "Ctrl"}+Shift+${(index + 1) % 10}`;

/** Enter means "entered, next" only when the user is not typing/pressing. */
export function enterMeansNext(target: object | null): boolean {
  // Structural, not `instanceof HTMLElement`: src/shared has no DOM (DEC-038).
  const el = target as { tagName?: unknown; isContentEditable?: unknown } | null;
  if (!el || typeof el.tagName !== "string") return true;
  if (el.isContentEditable === true) return false;
  return !["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(el.tagName);
}

/* ---------- soft lock ---------- */

export type LockState = "free" | "mine" | "other";

/** Is this student being keyed in by someone else right now? */
export function lockState(
  reg: Pick<ExternalRegistration, "lockedBy" | "lockedAt"> | null,
  me: Id,
  now: IsoDateTime,
  minutes: number = LOCK_MINUTES,
): LockState {
  if (!reg?.lockedBy || !reg.lockedAt) return "free";
  const age = Date.parse(now) - Date.parse(reg.lockedAt);
  if (age >= minutes * 60_000) return "free";
  return reg.lockedBy === me ? "mine" : "other";
}

/* ---------- progress ---------- */

export type EntryProgress = {
  total: number;
  entered: number;
  needsFix: number;
  pending: number;
  /** 0..100, whole number: entered / total. */
  percent: number;
};

export function entryProgress(
  statuses: readonly RegistrationStatus[],
): EntryProgress {
  const total = statuses.length;
  const entered = statuses.filter((s) => s === "entered").length;
  const needsFix = statuses.filter((s) => s === "needs_fix").length;
  return {
    total,
    entered,
    needsFix,
    pending: total - entered - needsFix,
    percent: total === 0 ? 0 : Math.round((entered / total) * 100),
  };
}

/* ---------- the queue ---------- */

/**
 * The student after `currentId` who still needs entering (not "entered") and
 * is not being keyed in by someone else. null at the end of the queue.
 */
export function nextInQueue(
  rows: readonly {
    studentId: Id;
    status: RegistrationStatus;
    lockedByName: string | null;
  }[],
  currentId: Id,
): Id | null {
  const i = rows.findIndex((r) => r.studentId === currentId);
  for (const r of rows.slice(i + 1)) {
    if (r.status !== "entered" && r.lockedByName === null) return r.studentId;
  }
  return null;
}
