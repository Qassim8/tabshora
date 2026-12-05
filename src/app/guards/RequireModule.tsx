import type { ReactNode } from "react";
import { Link } from "react-router";
import { PowerOffIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { useEnabledModules } from "@/hooks/useModule";
import { isModuleEnabled } from "@/shared/modules";
import { moduleOf } from "../navigation";
import type { AppRoute } from "../routes";

/** A direct link to a switched-off module shows this instead of the page. */
export function RequireModule({
  route,
  children,
}: {
  route: AppRoute;
  children: ReactNode;
}) {
  const { ready, enabled } = useEnabledModules();
  if (!ready) return <LoadingState rows={3} />;
  if (isModuleEnabled(enabled, moduleOf(route))) return children;
  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <EmptyState
        icon={<PowerOffIcon />}
        title="هذه الميزة غير مفعّلة"
        description="لم تُفعَّل هذه الميزة في نسختك. تواصل مع مزوّد النظام إن كنت تحتاجها."
        action={
          <Link to="/" className={buttonVariants({ variant: "outline" })}>
            العودة إلى لوحة التحكم
          </Link>
        }
      />
    </div>
  );
}
