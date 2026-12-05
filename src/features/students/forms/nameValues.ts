import { z } from "zod";
import type { NameParts } from "@/shared/names";

/** The four name fields as a form holds them (grandfather may be empty). */
export type NameValues = {
  firstName: string;
  fatherName: string;
  grandfatherName: string;
  familyName: string;
};

/** Spread into a form's z.object so every form validates names the same way. */
export const NAME_SHAPE = {
  firstName: z.string().trim().min(1, "اكتب الاسم الأول"),
  fatherName: z.string().trim().min(1, "اكتب اسم الأب"),
  grandfatherName: z.string().trim(),
  familyName: z.string().trim().min(1, "اكتب اسم العائلة"),
};

export const NAME_FIELDS = [
  "firstName",
  "fatherName",
  "grandfatherName",
  "familyName",
] as const;

export const namePartsToValues = (p: NameParts): NameValues => ({
  firstName: p.firstName,
  fatherName: p.fatherName,
  grandfatherName: p.grandfatherName ?? "",
  familyName: p.familyName,
});

export const nameValuesToParts = (v: NameValues): NameParts => ({
  firstName: v.firstName.trim(),
  fatherName: v.fatherName.trim(),
  grandfatherName: v.grandfatherName.trim() || null,
  familyName: v.familyName.trim(),
});
