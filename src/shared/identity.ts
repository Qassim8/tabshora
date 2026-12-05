/**
 * Identity documents: number formats per country, completeness, and expiry.
 * Shared by the UI (to explain) and the services (which enforce the errors).
 */
import { toWesternDigits } from "./phone";
import type {
  DocumentType,
  IdentityField,
  StudentIdentity,
  CountryCode,
  IsoDate,
} from "./schemas";
import { IDENTITY_FIELDS } from "./schemas";

/** Digits Western, spaces and dashes removed, letters upper-cased. */
export const normalizeDocumentNumber = (raw: string): string =>
  toWesternDigits(raw)
    .replace(/[\s\-_.]/g, "")
    .toUpperCase();

export type DocumentCheck = {
  /** The number cannot be right: blocks saving. */
  errors: string[];
  /** Looks odd but may be right: shown, never blocks. */
  warnings: string[];
};

type Rule = {
  /** Blocking format check; returns a message when wrong. */
  format: (n: string) => string | null;
  /** Extra check that is not officially published: warning only. */
  warn?: (n: string) => string | null;
};

/** Saudi ID checksum (Luhn over the 10 digits). Community-documented only. */
function saudiChecksumOk(n: string): boolean {
  let sum = 0;
  for (let i = 0; i < n.length; i++) {
    const d = Number(n[i]);
    if (i % 2 === 0) {
      const doubled = d * 2;
      sum += doubled > 9 ? doubled - 9 : doubled;
    } else {
      sum += d;
    }
  }
  return sum % 10 === 0;
}

/**
 * Saudi Arabia: 10 digits; the first is 1 for a citizen and 2 for a resident
 * (SAMA rulebook). The check digit formula is not officially published, so a
 * checksum mismatch is only a warning.
 */
const saudi = (prefix: "1" | "2", who: string): Rule => ({
  format: (n) =>
    /^\d{10}$/.test(n) && n.startsWith(prefix)
      ? null
      : `رقم ${who} السعودي 10 أرقام ويبدأ بالرقم ${prefix}`,
  warn: (n) =>
    saudiChecksumOk(n) ? null : "رقم التحقق الأخير لا يطابق الصيغة المعتادة",
});

const GENERIC: Rule = {
  format: (n) =>
    /^[A-Z0-9/]{4,20}$/.test(n)
      ? null
      : "الرقم من 4 إلى 20 حرفاً أو رقماً بلا رموز",
};

/** Per-country rules; countries not listed use GENERIC. */
const REGISTRY: Record<CountryCode, Partial<Record<DocumentType, Rule>>> = {
  SA: {
    national_id: saudi("1", "الهوية الوطنية"),
    residence_permit: saudi("2", "الإقامة"),
  },
};

export type DocumentInput = {
  documentType: DocumentType | null;
  documentNumber: string | null;
  /** The holder's nationality. */
  nationality: CountryCode | null;
  /** Where residence permits are issued (the school's country). */
  residenceCountry: CountryCode;
};

/**
 * Checks a document number by country. A residence permit follows the rules
 * of the country that issued it (the school's), the others the holder's
 * nationality.
 */
export function checkDocument(input: DocumentInput): DocumentCheck {
  const out: DocumentCheck = { errors: [], warnings: [] };
  if (!input.documentNumber) return out;
  const n = normalizeDocumentNumber(input.documentNumber);
  if (!input.documentType) {
    out.errors.push("اختر نوع الوثيقة");
    return out;
  }
  const country =
    input.documentType === "residence_permit"
      ? input.residenceCountry
      : input.nationality;
  const rule =
    (country ? REGISTRY[country]?.[input.documentType] : undefined) ?? GENERIC;
  const problem = rule.format(n);
  if (problem) out.errors.push(problem);
  else {
    const warning = rule.warn?.(n);
    if (warning) out.warnings.push(warning);
  }
  return out;
}

/* ---------- completeness ---------- */

export type IdentityCompleteness = {
  fields: Record<IdentityField, boolean>;
  filled: number;
  total: number;
  missing: IdentityField[];
};

const present = (v: string | null | undefined) =>
  v !== null && v !== undefined && v.trim() !== "";

/** Which of the counted fields are filled (expiry is optional, not counted). */
export function identityCompleteness(
  identity: Pick<
    StudentIdentity,
    | "nationality"
    | "documentType"
    | "documentNumber"
    | "issueDate"
    | "issuePlace"
    | "placeOfBirth"
    | "motherFullName"
  > | null,
  hasPhoto: boolean,
): IdentityCompleteness {
  const fields: Record<IdentityField, boolean> = {
    nationality: present(identity?.nationality),
    documentType: present(identity?.documentType),
    documentNumber: present(identity?.documentNumber),
    issueDate: present(identity?.issueDate),
    issuePlace: present(identity?.issuePlace),
    placeOfBirth: present(identity?.placeOfBirth),
    motherFullName: present(identity?.motherFullName),
    photo: hasPhoto,
  };
  const missing = IDENTITY_FIELDS.filter((f) => !fields[f]);
  return {
    fields,
    filled: IDENTITY_FIELDS.length - missing.length,
    total: IDENTITY_FIELDS.length,
    missing,
  };
}

/* ---------- expiry ---------- */

export const EXPIRY_WARNING_DAYS = 60;

export type ExpiryState = "expired" | "expiring" | "ok" | "none";

const dayNumber = (d: IsoDate) => {
  const [y = 0, m = 0, day = 0] = d.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, day) / 86_400_000);
};

/**
 * Expired, expiring within 60 days, fine, or no expiry date. `today` must be
 * the branch's own date (DEC-011), not the browser's.
 */
export function expiryState(
  expiryDate: IsoDate | null,
  today: IsoDate,
): { state: ExpiryState; daysLeft: number | null } {
  if (!expiryDate) return { state: "none", daysLeft: null };
  const daysLeft = dayNumber(expiryDate) - dayNumber(today);
  if (daysLeft < 0) return { state: "expired", daysLeft };
  if (daysLeft <= EXPIRY_WARNING_DAYS) return { state: "expiring", daysLeft };
  return { state: "ok", daysLeft };
}

/* ---------- guardian identity ---------- */

export const GUARDIAN_IDENTITY_KEYS = [
  "nationality",
  "documentType",
  "documentNumber",
] as const;

/** A copy of the guardian without the identity keys (not null: absent). */
export function withoutGuardianIdentity<
  T extends Partial<Record<(typeof GUARDIAN_IDENTITY_KEYS)[number], unknown>>,
>(guardian: T): T {
  const copy = { ...guardian };
  for (const key of GUARDIAN_IDENTITY_KEYS) delete copy[key];
  return copy;
}

/** Did the input set any identity key (even to null)? */
export const hasGuardianIdentityInput = (
  input: Partial<Record<(typeof GUARDIAN_IDENTITY_KEYS)[number], unknown>>,
): boolean => GUARDIAN_IDENTITY_KEYS.some((k) => input[k] !== undefined);
