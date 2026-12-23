/**
 * User accounts as the owner manages them (DEC-031): a name, an email (the
 * login), an optional phone, one role from the current roles and where it
 * applies. Custom role editing is deferred.
 */
import { z } from "zod";
import { ASSIGNABLE_ROLE_KEYS } from "../userRules";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "../password";
import { Id, IsoDateTime } from "./common";
import { User } from "./access";

export const UserInput = z.object({
  fullName: z.string().trim().min(2, "اكتب الاسم (حرفان على الأقل)").max(80),
  email: z.email("اكتب بريداً إلكترونياً صحيحاً"),
  /** E.164 (DEC-013), or none. */
  phone: z.string().nullable(),
  roleKey: z.enum(ASSIGNABLE_ROLE_KEYS, "اختر دوراً من القائمة"),
  /** The whole school; always so for the owner. */
  allBranches: z.boolean(),
  branchIds: z.array(Id),
});
export type UserInput = z.infer<typeof UserInput>;

export const RoleOption = z.object({ key: z.string(), name: z.string() });

export const UserListItem = z.object({
  user: User,
  /** The assignable role the user holds, or null (e.g. a teacher). */
  roleKey: z.string().nullable(),
  /** Role names in words (all of them, even ones the owner cannot pick). */
  roleNames: z.array(z.string()),
  allBranches: z.boolean(),
  branchIds: z.array(Id),
  branchNames: z.array(z.string()),
  isSelf: z.boolean(),
  /** Why this user cannot be disabled now (shown on the disabled button). */
  disableBlocker: z.string().nullable(),
  lastLoginAt: IsoDateTime.nullable(),
  /** Locked after wrong passwords until then (03 §4), or null. */
  lockedUntil: IsoDateTime.nullable(),
  /** Failed sign-ins of the last 24 hours. */
  failedLogins: z.int().nonnegative(),
});
export type UserListItem = z.infer<typeof UserListItem>;

export const UsersView = z.object({
  items: z.array(UserListItem),
  roles: z.array(RoleOption),
});
export type UsersView = z.infer<typeof UsersView>;

/** Sign-in answer: a temporary password allows only changing it. */
export const LoginResult = z.object({
  userId: Id,
  mustChangePassword: z.boolean(),
});
export type LoginResult = z.infer<typeof LoginResult>;

export const ChangePasswordInput = z.object({
  currentPassword: z.string().min(1, "اكتب كلمة المرور الحالية").max(PASSWORD_MAX_LENGTH),
  newPassword: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `اكتب ${PASSWORD_MIN_LENGTH} أحرف على الأقل`)
    .max(PASSWORD_MAX_LENGTH, "كلمة المرور طويلة جداً"),
});
export type ChangePasswordInput = z.infer<typeof ChangePasswordInput>;

/** Shown to the owner once; never stored or logged in clear (03 §3). */
export const TemporaryPassword = z.object({ temporaryPassword: z.string().min(1) });
export type TemporaryPassword = z.infer<typeof TemporaryPassword>;

export const CreatedUser = TemporaryPassword.extend({ user: User });
export type CreatedUser = z.infer<typeof CreatedUser>;
