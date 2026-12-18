import { Link } from "react-router";
import { cn } from "@/lib/utils";
import type { StudentListItem } from "@/shared/schemas";

/**
 * The payer's name in a student row, as a link to their page (DEC-028):
 * from any child, one click reaches what is owed and the payment dates.
 */
export function PayerLink({
  student,
  className,
}: {
  student: Pick<StudentListItem, "guardianName" | "familyAccountId">;
  className?: string;
}) {
  const name = student.guardianName ?? "—";
  if (!student.familyAccountId || !student.guardianName)
    return <span className={cn("truncate", className)}>{name}</span>;
  return (
    <Link
      to={`/families/${student.familyAccountId}`}
      title={`فتح صفحة ${name}`}
      className={cn(
        "truncate rounded-sm font-medium text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
        className,
      )}
    >
      {name}
    </Link>
  );
}
