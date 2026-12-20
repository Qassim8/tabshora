import { useBranches } from "@/hooks/queries";
import type { Branch } from "@/shared/schemas";

/**
 * One-branch mode (DEC-032): when the user can see exactly one active branch
 * the branch is not a choice, so its selector, columns, filters and form
 * fields go away. It is derived from the data, never a setting: add a second
 * branch and everything is back. Nothing changes in the data or the services
 * (every record keeps its `branchId`); only what is shown.
 */
export type BranchMode = {
  /** Exactly one active branch is visible: hide every branch control. */
  single: boolean;
  /** That branch (null when there are several, or none yet). */
  only: Branch | null;
  /** The opposite of `single`: show branch selectors, columns and filters. */
  showBranch: boolean;
};

/** Pure form of the rule, for the pieces that already hold the list. */
export function branchModeOf(branches: readonly Branch[] | undefined): BranchMode {
  const active = (branches ?? []).filter((b) => b.archivedAt === null);
  const only = active.length === 1 ? (active[0] ?? null) : null;
  return { single: only !== null, only, showBranch: only === null };
}

export function useBranchMode(): BranchMode {
  return branchModeOf(useBranches().data);
}
