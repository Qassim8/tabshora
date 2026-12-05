import { useMemo } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { usePermission } from "@/auth/usePermission";
import { FormSheet } from "@/components/ui/form-sheet";
import { QueryState } from "@/components/ui/query-state";
import { SheetPanel } from "@/components/ui/sheet";
import {
  useStudent,
  useStudentIdentity,
  useUpdateStudent,
  useUpdateStudentIdentity,
} from "@/hooks/queries";
import { useResidenceCountry } from "@/hooks/useResidenceCountry";
import type { CountryCode, Id, IsoDate, StudentDetail } from "@/shared/schemas";
import { IdentityFields } from "./IdentityFields";
import {
  identityIssues,
  identityToValues,
  valuesToIdentity,
  type IdentityValues,
} from "./identityValues";
import { NameFields } from "./NameFields";
import { FormPhotoField } from "./PhotoField";
import {
  NAME_SHAPE,
  namePartsToValues,
  nameValuesToParts,
  type NameValues,
} from "./nameValues";

type SheetValues = NameValues &
  IdentityValues & { photoAttachmentId: Id | null };

const makeSchema = (residence: CountryCode) =>
  z
    .object({
      ...NAME_SHAPE,
      photoAttachmentId: z.string().nullable(),
      nationality: z.string(),
      documentType: z.string(),
      documentNumber: z.string(),
      issueDate: z.string().nullable(),
      expiryDate: z.string().nullable(),
      issuePlace: z.string(),
      placeOfBirth: z.string(),
      motherFullName: z.string(),
    })
    .superRefine((v, ctx) => {
      for (const issue of identityIssues(v as SheetValues, residence)) {
        ctx.addIssue({ code: "custom", path: [issue.path], message: issue.message });
      }
    });

type IdentitySheetProps = {
  /** null = closed. */
  studentId: Id | null;
  onOpenChange: (open: boolean) => void;
  /** After a successful save (e.g. the report moves to the next student). */
  onSaved?: (studentId: Id) => void;
  /** Extra footer wording, e.g. "حفظ والتالي". Default: "حفظ". */
  submitLabel?: string;
};

/**
 * One form for a student's identity: the split name, nationality, document,
 * places and mother's name. Opened from the profile, the completeness report
 * and the platform-entry assistant. Needs `student_identity:update`.
 */
export function IdentitySheet({
  studentId,
  onOpenChange,
  onSaved,
  submitLabel,
}: IdentitySheetProps) {
  const student = useStudent(studentId);
  const identity = useStudentIdentity(studentId, true);
  if (studentId === null) return null;
  const loading = (
    <SheetPanel open onOpenChange={onOpenChange} title="بيانات الهوية">
      <p role="status" className="text-muted-foreground">
        جارٍ تحميل البيانات…
      </p>
    </SheetPanel>
  );
  return (
    <QueryState query={student} loading={loading}>
      {(detail) => (
        <QueryState query={identity} loading={loading}>
          {(row) => (
            <IdentityForm
              // A different student or a refreshed row starts a fresh form.
              key={`${detail.student.id}:${row?.updatedAt ?? "none"}`}
              detail={detail}
              row={row}
              onOpenChange={onOpenChange}
              onSaved={onSaved}
              submitLabel={submitLabel}
            />
          )}
        </QueryState>
      )}
    </QueryState>
  );
}

function IdentityForm({
  detail,
  row,
  onOpenChange,
  onSaved,
  submitLabel,
}: {
  detail: StudentDetail;
  row: Parameters<typeof identityToValues>[0];
  onOpenChange: (open: boolean) => void;
  onSaved?: (studentId: Id) => void;
  submitLabel?: string;
}) {
  const { student } = detail;
  const branchId =
    detail.enrollments.find((e) => e.status === "active")?.branchId ??
    detail.enrollments[0]?.branchId ??
    null;
  const residence = useResidenceCountry(branchId);
  const canEditName = usePermission("update", "students", { branchId });
  const schema = useMemo(() => makeSchema(residence), [residence]);
  const updateIdentity = useUpdateStudentIdentity();
  const updateStudent = useUpdateStudent();
  const form = useForm<SheetValues>({
    resolver: zodResolver(schema) as Resolver<SheetValues>,
    defaultValues: {
      ...namePartsToValues(student),
      ...identityToValues(row),
      photoAttachmentId: student.photoAttachmentId,
    },
  });

  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      title="بيانات الهوية"
      description={`${student.fullName} — ${student.studentNumber}`}
      size="lg"
      form={form}
      submitLabel={submitLabel}
      onSubmit={async (v) => {
        const input = valuesToIdentity(v);
        await updateIdentity.mutateAsync({ id: student.id, input });
        const parts = nameValuesToParts(v);
        const nameChanged =
          parts.firstName !== student.firstName ||
          parts.fatherName !== student.fatherName ||
          parts.grandfatherName !== student.grandfatherName ||
          parts.familyName !== student.familyName;
        const photoChanged = v.photoAttachmentId !== student.photoAttachmentId;
        if (canEditName && (nameChanged || photoChanged)) {
          await updateStudent.mutateAsync({
            id: student.id,
            input: {
              ...parts,
              gender: student.gender,
              birthDate: student.birthDate as IsoDate,
              phone: student.phone,
              notes: student.notes,
              photoAttachmentId: v.photoAttachmentId,
            },
          });
        }
        toast.success("تم حفظ بيانات الهوية");
        onOpenChange(false);
        onSaved?.(student.id);
      }}
    >
      {canEditName ? (
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-small font-medium">الاسم</legend>
          <NameFields />
        </fieldset>
      ) : (
        <p className="text-small text-muted-foreground">
          الاسم: <span className="text-foreground">{student.fullName}</span>
        </p>
      )}
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-small font-medium">الصورة</legend>
        <FormPhotoField disabled={!canEditName} />
      </fieldset>
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-small font-medium">الوثيقة</legend>
        <IdentityFields
          residenceCountry={residence}
          excludeStudentId={student.id}
        />
      </fieldset>
    </FormSheet>
  );
}
