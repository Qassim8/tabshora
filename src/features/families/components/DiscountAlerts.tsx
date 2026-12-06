import { toast } from "sonner";
import { Notice } from "@/components/ui/notice";
import { WriteButton } from "@/components/ui/write-button";
import {
  useApplySuggestedDiscount,
  useDismissSuggestedDiscount,
} from "@/hooks/queries";
import { siblingPositionText } from "@/shared/labels";
import type { DiscountAlert, Id, SiblingOrderBy } from "@/shared/schemas";

const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "تعذّر تنفيذ العملية";

/**
 * Sibling-discount alerts of a family (DEC-027): a child who now qualifies
 * for a ready-made discount (e.g. a younger one after an elder enrolled under
 * the age order). «تطبيق» needs the discount rights; «تجاهل» is remembered.
 */
export function DiscountAlerts({
  alerts,
  familyAccountId,
  academicYearId,
  orderBy,
  canGrant,
}: {
  alerts: DiscountAlert[];
  familyAccountId: Id;
  academicYearId: Id;
  orderBy: SiblingOrderBy;
  canGrant: boolean;
}) {
  const apply = useApplySuggestedDiscount();
  const dismiss = useDismissSuggestedDiscount();
  if (alerts.length === 0) return null;
  const busy = apply.isPending || dismiss.isPending;

  const run = async (
    kind: "apply" | "dismiss",
    a: DiscountAlert,
  ): Promise<void> => {
    const input = {
      familyAccountId,
      academicYearId,
      studentId: a.studentId,
      presetId: a.presetId,
    };
    try {
      if (kind === "apply") {
        await apply.mutateAsync(input);
        toast.success(`تم تطبيق ${a.presetName} على ${a.studentName}`);
      } else {
        await dismiss.mutateAsync(input);
        toast.success("تم تجاهل الاقتراح ولن يظهر مجدداً");
      }
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  return (
    <ul className="grid gap-2" aria-label="تنبيهات خصم الإخوة">
      {alerts.map((a) => (
        <li key={`${a.studentId}:${a.presetId}`}>
          <Notice
            tone="info"
            title={`الأسرة مؤهلة لخصم ${a.presetName} على ${a.studentName}`}
            actions={
              canGrant && (
                <>
                  <WriteButton
                    size="sm"
                    disabled={busy}
                    onClick={() => void run("apply", a)}
                    aria-label={`تطبيق ${a.presetName} على ${a.studentName}`}
                  >
                    تطبيق
                  </WriteButton>
                  <WriteButton
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void run("dismiss", a)}
                    aria-label={`تجاهل ${a.presetName} على ${a.studentName}`}
                  >
                    تجاهل
                  </WriteButton>
                </>
              )
            }
          >
            {siblingPositionText(a.order, orderBy)}.
            {!canGrant &&
              " منح الخصم مقصور على الأدوار المحددة في سياسات المالية."}
          </Notice>
        </li>
      ))}
    </ul>
  );
}
