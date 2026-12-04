import type { ReactNode } from "react";
import { useMe } from "@/hooks/queries";
import { ForbiddenState, LoadingState } from "@/components/ui/states";
import { canOpen } from "../navigation";
import type { AppRoute } from "../routes";

/**
 * Direct URLs to a page the user may not open show "forbidden" instead of
 * the page. The services enforce the same rule on the data.
 */
export function RequirePermission({
  route,
  children,
}: {
  route: AppRoute;
  children: ReactNode;
}) {
  const me = useMe();
  if (route.permission === null) return children;
  if (me.isPending) return <LoadingState rows={3} />;
  if (!me.data || !canOpen(route, me.data.grants))
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <ForbiddenState />
      </div>
    );
  return children;
}
