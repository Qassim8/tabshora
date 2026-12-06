import type { ReactNode } from "react";
import { Link } from "react-router";
import { CalendarRangeIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { PageContainer } from "@/components/ui/page-container";
import { EmptyState } from "@/components/ui/states";
import { usePermission } from "@/auth/usePermission";
import { useAppContext } from "@/stores/appContext";
import type { AppRoute } from "../routes";

/**
 * A new school has no academic year yet. Pages that work per year explain
 * what is missing and where to create it, instead of waiting forever.
 */
export function RequireYear({
  route,
  children,
}: {
  route: AppRoute;
  children: ReactNode;
}) {
  const yearId = useAppContext((s) => s.academicYearId);
  const canCreate = usePermission("create", "academic");
  if (route.contextFree || yearId !== null) return children;
  return (
    <PageContainer>
      <EmptyState
        icon={<CalendarRangeIcon />}
        title="لا يوجد عام دراسي بعد"
        description={
          canCreate
            ? "تعمل هذه الصفحة على عام دراسي. أنشئ العام الدراسي الأول ثم عد إليها."
            : "لم يُنشأ عام دراسي بعد. اطلب من مالك المدرسة تجهيز العام الدراسي."
        }
        action={
          canCreate && (
            <Link
              to="/academic/years"
              className={buttonVariants({ variant: "primary" })}
            >
              إنشاء العام الدراسي
            </Link>
          )
        }
      />
    </PageContainer>
  );
}
