import { Notice } from "@/components/ui/notice";
import { capacityState } from "@/shared/placement";
import type { SectionListItem } from "@/shared/schemas";

/** How full a section is, with the warning (never a block) when it is full. */
export function SectionStatus({ section }: { section: SectionListItem }) {
  const cap = capacityState(section.capacity, section.activeCount);
  return (
    <div className="grid gap-2">
      <p className="text-small">
        {section.gradeName} - {section.name}:{" "}
        <span className="tabular">
          {section.activeCount}
          {cap.capacity !== null ? ` / ${cap.capacity}` : ""}
        </span>{" "}
        طالب مسجل
        {cap.remaining !== null && !cap.isFull && (
          <span className="text-muted-foreground">
            {" "}
            (متبقي <span className="tabular">{cap.remaining}</span>)
          </span>
        )}
      </p>
      {cap.isFull && (
        <Notice tone="warning" title="الشعبة ممتلئة">
          <p>
            عدد المسجلين بلغ السعة المحددة. يمكنك المتابعة، لكن راجع سعة الشعبة
            أو اختر شعبة أخرى.
          </p>
        </Notice>
      )}
    </div>
  );
}
