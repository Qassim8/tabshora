import { Link } from "react-router";
import { usePermission } from "@/auth/usePermission";
import { useModule } from "@/hooks/useModule";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { useStudentPlatforms } from "@/hooks/queries";
import { formatDateAr } from "@/shared/dates";
import type { Id } from "@/shared/schemas";

/**
 * Where this student stands on each external platform and the reference the
 * platform gave. Only for `external_platform:view`.
 */
export function PlatformStatusSection({
  studentId,
  branchId,
}: {
  studentId: Id;
  branchId: Id | null;
}) {
  const platformsOn = useModule("platforms");
  const canView = usePermission("view", "external_platform") && platformsOn;
  const canEnter = usePermission("update", "student_identity", { branchId });
  const platforms = useStudentPlatforms(studentId, canView);
  if (!canView) return null;
  return (
    <PageSection
      title="المنصات الخارجية"
      description="حالة إدخال الطالب في كل منصة، والرقم المرجعي الذي أعطته."
    >
      <QueryState
        query={platforms}
        isEmpty={(d) => d.length === 0}
        emptyText="لا توجد منصات معرّفة"
      >
        {(list) => (
          <ul className="grid gap-2">
            {list.map((p) => (
              <li
                key={p.platformId}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border p-3"
              >
                <span className="min-w-32 font-medium">{p.platformName}</span>
                <StatusBadge kind="registration" status={p.status} />
                {p.externalReference && (
                  <span className="text-small text-muted-foreground">
                    الرقم المرجعي:{" "}
                    <span dir="ltr" className="tabular text-foreground">
                      {p.externalReference}
                    </span>
                  </span>
                )}
                {p.enteredAt && (
                  <span className="text-small text-muted-foreground">
                    {formatDateAr(p.enteredAt.slice(0, 10))}
                  </span>
                )}
                {p.note && (
                  <span className="basis-full text-small text-muted-foreground">
                    {p.note}
                  </span>
                )}
                {canEnter && p.status !== "entered" && (
                  <Link
                    to={`/students/platform-entry?platform=${p.platformId}&student=${studentId}`}
                    className="ms-auto rounded-sm text-small text-primary hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    إدخاله الآن
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </PageSection>
  );
}
