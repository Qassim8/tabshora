import { PageContainer } from "@/components/ui/page-container";
import { Link } from "react-router";
import { ConstructionIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { navGroups, type AppRoute } from "../routes";

/** Development only: a page in the plan that is not built yet. */
export default function Planned({ route }: { route: AppRoute }) {
  const group = navGroups.find((g) => g.id === route.group)?.label;
  return (
    <PageContainer>
      <PageHeader
        title={route.title}
        breadcrumb={group ? [{ label: group }] : undefined}
      />
      <EmptyState
        icon={<ConstructionIcon />}
        title="هذه الصفحة قيد البناء"
        description="تظهر في بيئة التطوير فقط لأنها ضمن الخطة ولم تُبنَ بعد، ولا تظهر في نسخة الإنتاج."
        action={
          <Link to="/" className={buttonVariants({ variant: "outline" })}>
            العودة إلى لوحة التحكم
          </Link>
        }
      />
    </PageContainer>
  );
}
