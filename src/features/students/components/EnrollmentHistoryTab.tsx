import { EmptyState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateAr } from "@/shared/dates";
import type { StudentDetail } from "@/shared/schemas";

/** Every enrollment of the student, all years. */
export function EnrollmentHistoryTab({ detail }: { detail: StudentDetail }) {
  const rows = detail.enrollments;
  if (rows.length === 0)
    return (
      <EmptyState
        title="لا يوجد سجل تسجيل"
        description="لم يُسجَّل هذا الطالب في أي عام دراسي بعد."
      />
    );
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>العام الدراسي</TableHead>
            <TableHead>الفرع</TableHead>
            <TableHead>الصف والشعبة</TableHead>
            <TableHead>الحالة</TableHead>
            <TableHead>من</TableHead>
            <TableHead>إلى</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((e) => (
            <TableRow key={e.id}>
              <TableCell className="font-medium">
                <bdi>{e.academicYearName}</bdi>
              </TableCell>
              <TableCell>{e.branchName}</TableCell>
              <TableCell>
                {e.gradeName} - {e.sectionName}
              </TableCell>
              <TableCell>
                <StatusBadge kind="enrollment" status={e.status} />
                {e.endReason && (
                  <span className="block text-caption text-muted-foreground">
                    {e.endReason}
                  </span>
                )}
              </TableCell>
              <TableCell>{formatDateAr(e.startDate)}</TableCell>
              <TableCell>{e.endDate ? formatDateAr(e.endDate) : "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
