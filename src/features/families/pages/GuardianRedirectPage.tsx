import { Link, Navigate, useParams } from "react-router";
import { ChevronLeftIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { useFamilyOfGuardian } from "@/hooks/queries";

/**
 * Old /guardians/:id links (DEC-028): straight to the payer's page; when the
 * guardian's children have several payers, a short choice between them.
 */
export default function GuardianRedirectPage() {
  const { guardianId = null } = useParams();
  const families = useFamilyOfGuardian(guardianId);
  return (
    <PageContainer>
      <QueryState query={families}>
        {(list) => {
          const only = list.length === 1 ? list[0] : undefined;
          if (only)
            return (
              <Navigate to={`/families/${only.familyAccountId}`} replace />
            );
          if (list.length === 0)
            return (
              <EmptyState
                title="لا صفحة لولي الأمر هذا"
                description="لا يظهر لك أبناء له عليهم رسوم. ابحث عنه في «تحصيل الرسوم» أو افتح ملف أحد أبنائه."
                action={
                  <Button asChild variant="outline">
                    <Link to="/families">تحصيل الرسوم</Link>
                  </Button>
                }
              />
            );
          return (
            <>
              <PageHeader
                title="من يدفع الرسوم؟"
                description="لأبناء ولي الأمر هذا أكثر من دافع. اختر من تريد فتح صفحته."
                breadcrumb={[
                  { label: "تحصيل الرسوم", to: "/families" },
                  { label: "اختيار ولي الأمر الدافع" },
                ]}
              />
              <ul className="grid gap-3 sm:max-w-lg">
                {list.map((f) => (
                  <li key={f.familyAccountId}>
                    <Link
                      to={`/families/${f.familyAccountId}`}
                      className="flex min-h-14 items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 font-medium hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      {f.guardianName}
                      <ChevronLeftIcon
                        aria-hidden
                        className="size-5 text-muted-foreground"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          );
        }}
      </QueryState>
    </PageContainer>
  );
}
