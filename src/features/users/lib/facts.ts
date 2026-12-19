import type { UserListItem } from "@/shared/schemas";
import type { UserFacts } from "@/shared/userRules";

/** What the last-owner rules need to know, from the list as shown. */
export const userFactsOf = (items: readonly UserListItem[]): UserFacts[] =>
  items.map((u) => ({
    id: u.user.id,
    isActive: u.user.isActive,
    isOwner: u.roleKey === "owner",
  }));
