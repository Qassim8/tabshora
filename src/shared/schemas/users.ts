/**
 * User accounts as the owner manages them (DEC-031): a name, an email (the
 * login), an optional phone, one role from the current roles and where it
 * applies. Custom role editing is deferred.
 */
import { z } from "zod";
import { ASSIGNABLE_ROLE_KEYS } from "../userRules";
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
});
export type UserListItem = z.infer<typeof UserListItem>;

export const UsersView = z.object({
  items: z.array(UserListItem),
  roles: z.array(RoleOption),
});
export type UsersView = z.infer<typeof UsersView>;
