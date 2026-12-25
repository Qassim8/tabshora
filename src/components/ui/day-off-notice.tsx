import { Notice } from "./notice";

/**
 * Why a page of daily entries offers none for today on a Friday, and, to who
 * may record, what can still be done.
 */
export function DayOffNotice({ mayFill }: { mayFill: boolean }) {
  return (
    <Notice tone="info">
      اليوم الجمعة إجازة.{mayFill && " يمكنك إكمال الأيام السابقة."}
    </Notice>
  );
}
