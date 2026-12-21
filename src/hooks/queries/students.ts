import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type {
  AddGuardianLinkInput,
  Id,
  IsoDate,
  RegisterStudentInput,
  RegistrationFeesInput,
  RegisterFamilyInput,
  UpdateStudentInput,
  UpdateStudentSensitiveInput,
  UpdateStudentIdentityInput,
  CountryCode,
  DocumentType,
  ImportRowInput,
} from "@/shared/schemas";
import {
  services,
  type IdentityExportParams,
  type IdentityReportParams,
  type StudentExportParams,
  type StudentListParams,
} from "@/services";
import { queryKeys } from "./keys";
import { hasYear, useQueryScope, yearOf } from "./scope";

type Scoped<T> = Omit<T, "branchId" | "academicYearId">;

export function useStudents(
  params: Scoped<StudentListParams> = {},
  options: { enabled?: boolean } = {},
) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.students.list(s, params),
    queryFn: () =>
      services.students.list({
        ...params,
        branchId: s.branchId,
        academicYearId: yearOf(s),
      }),
    enabled: hasYear(s) && (options.enabled ?? true),
    placeholderData: keepPreviousData,
  });
}

export function useStudent(id: Id | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.students.detail(s, id ?? ""),
    queryFn: () => services.students.get(id ?? ""),
    enabled: s.userId !== null && id !== null,
  });
}

/** Health/private notes. Only enable for users who hold `student_sensitive:view`. */
export function useStudentSensitive(id: Id | null, enabled: boolean) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.students.sensitive(s, id ?? ""),
    queryFn: () => services.students.getSensitive(id ?? ""),
    enabled: s.userId !== null && id !== null && enabled,
  });
}

/** Identity data. Only enable for users who hold `student_identity:view`. */
export function useStudentIdentity(id: Id | null, enabled: boolean) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.students.identity(s, id ?? ""),
    queryFn: () => services.students.getIdentity(id ?? ""),
    enabled: s.userId !== null && id !== null && enabled,
  });
}

/** Identity completeness for the selected branch and year (needs `student_identity:view`). */
export function useIdentityReport(
  params: Scoped<IdentityReportParams> = {},
  options: { enabled?: boolean } = {},
) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.students.identityReport(s, params),
    queryFn: () =>
      services.students.identityReport({
        ...params,
        branchId: s.branchId,
        academicYearId: yearOf(s),
      }),
    enabled: hasYear(s) && (options.enabled ?? true),
    placeholderData: keepPreviousData,
  });
}

/** Full identity data of the filtered students (audited by the service). */
/** Full students export: data for the workbook in one call (audited). */
export function useExportStudents() {
  const s = useQueryScope();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: Scoped<StudentExportParams>) =>
      services.students.exportAll({
        ...params,
        branchId: s.branchId,
        academicYearId: yearOf(s),
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.audit.all }),
  });
}

export function useExportIdentity() {
  const s = useQueryScope();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: Scoped<IdentityExportParams>) =>
      services.students.exportIdentity({
        ...params,
        branchId: s.branchId,
        academicYearId: yearOf(s),
      }),
    // The audit log has a new entry.
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.audit.all }),
  });
}

export function useUpdateStudentIdentity() {
  const invalidate = useInvalidateStudents();
  return useMutation({
    mutationFn: ({
      id,
      input,
    }: {
      id: Id;
      input: UpdateStudentIdentityInput;
    }) => services.students.updateIdentity(id, input),
    onSuccess: () => invalidate(),
  });
}

/** Another student already holds this document? (needs `student_identity:update`) */
export function useDocumentDuplicateCheck(
  doc: {
    nationality: CountryCode | null;
    documentType: DocumentType | null;
    documentNumber: string | null;
    excludeStudentId?: Id;
  },
  enabled = true,
) {
  const s = useQueryScope();
  const number = doc.documentNumber?.trim() ?? "";
  return useQuery({
    queryKey: queryKeys.students.documentCheck(
      s,
      [doc.nationality, doc.documentType, number, doc.excludeStudentId].join(
        "|",
      ),
    ),
    queryFn: () => services.students.checkDocumentDuplicate(doc),
    enabled:
      enabled &&
      s.userId !== null &&
      number.length >= 4 &&
      doc.documentType !== null,
    staleTime: 30_000,
  });
}

export function useGuardianSearch(query: string) {
  const s = useQueryScope();
  const q = query.trim();
  return useQuery({
    queryKey: queryKeys.students.guardianSearch(s, q),
    queryFn: () => services.students.searchGuardians(q),
    enabled: s.userId !== null && q.length >= 2,
    staleTime: 30_000,
  });
}

/** Registration step 1: a guardian by phone or name, with children and payer. */
export function useGuardianLookup(query: string) {
  const s = useQueryScope();
  const q = query.trim();
  return useQuery({
    queryKey: queryKeys.students.guardianLookup(s, q),
    queryFn: () => services.students.lookupGuardians(q),
    enabled: s.userId !== null && q.length >= 2,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
}

/** Does this typed phone already belong to a guardian? (§5.2) */
export function useGuardianPhoneCheck(phone: string, enabled = true) {
  const s = useQueryScope();
  const p = phone.trim();
  return useQuery({
    queryKey: queryKeys.students.phoneCheck(s, p),
    queryFn: () => services.students.checkGuardianPhone(p, s.branchId),
    enabled: s.userId !== null && enabled && p.length >= 6,
    staleTime: 10_000,
  });
}

export function useDuplicateStudentCheck(
  input: { fullName: string; birthDate: IsoDate | ""; excludeStudentId?: Id },
  enabled = true,
) {
  const s = useQueryScope();
  const name = input.fullName.trim();
  return useQuery({
    queryKey: queryKeys.students.duplicateCheck(
      s,
      name,
      `${input.birthDate}:${input.excludeStudentId ?? ""}`,
    ),
    queryFn: () =>
      services.students.checkDuplicateStudent({
        fullName: name,
        birthDate: input.birthDate as IsoDate,
        excludeStudentId: input.excludeStudentId,
      }),
    enabled:
      s.userId !== null &&
      enabled &&
      name.length >= 2 &&
      input.birthDate !== "",
    staleTime: 10_000,
  });
}

/** Everything a student/guardian write can change on screen. */
function useInvalidateStudents() {
  const qc = useQueryClient();
  return (extra: readonly (readonly string[])[] = []) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.students.all }),
      qc.invalidateQueries({ queryKey: queryKeys.guardians.all }),
      qc.invalidateQueries({ queryKey: queryKeys.audit.all }),
      ...extra.map((queryKey) => qc.invalidateQueries({ queryKey })),
    ]);
}

/** The rows to import go to the context branch and year (needsBranch). */
function importScope(s: ReturnType<typeof useQueryScope>) {
  if (s.branchId === null) throw new Error("اختر فرعاً قبل الاستيراد");
  return { branchId: s.branchId, academicYearId: yearOf(s) };
}

/** The data checks of the import (sections, duplicates, guardians, documents). */
export function useImportPreview() {
  const s = useQueryScope();
  return useMutation({
    mutationFn: (rows: ImportRowInput[]) =>
      services.students.importPreview({ ...importScope(s), rows }),
  });
}

/** Imports the valid rows in one batch (all or nothing). */
export function useImportStudents() {
  const s = useQueryScope();
  const invalidate = useInvalidateStudents();
  return useMutation({
    mutationFn: (rows: ImportRowInput[]) =>
      services.students.importBatch({ ...importScope(s), rows }),
    onSuccess: () =>
      invalidate([queryKeys.academic.all, queryKeys.dashboard.all]),
  });
}

export function useRegisterStudent() {
  const invalidate = useInvalidateStudents();
  return useMutation({
    mutationFn: (input: RegisterStudentInput) =>
      services.students.register(input),
    onSuccess: () =>
      invalidate([queryKeys.academic.all, queryKeys.dashboard.all]),
  });
}

/** Registration + fees + schedule, all or nothing (DEC-028). */
export function useRegisterWithFees() {
  const invalidate = useInvalidateStudents();
  return useMutation({
    mutationFn: (input: {
      registration: RegisterStudentInput;
      fees: RegistrationFeesInput | null;
    }) => services.students.registerWithFees(input),
    onSuccess: () =>
      invalidate([
        queryKeys.academic.all,
        queryKeys.dashboard.all,
        queryKeys.finance.all,
      ]),
  });
}

/** The family (guardian + children + fees + dates), all or nothing (DEC-042). */
export function useRegisterFamily() {
  const invalidate = useInvalidateStudents();
  return useMutation({
    mutationFn: (input: RegisterFamilyInput) =>
      services.students.registerFamily(input),
    onSuccess: () =>
      invalidate([
        queryKeys.academic.all,
        queryKeys.dashboard.all,
        queryKeys.finance.all,
      ]),
  });
}

export function useUpdateStudent() {
  const invalidate = useInvalidateStudents();
  return useMutation({
    mutationFn: ({ id, input }: { id: Id; input: UpdateStudentInput }) =>
      services.students.update(id, input),
    onSuccess: () => invalidate(),
  });
}

export function useUpdateStudentSensitive() {
  const invalidate = useInvalidateStudents();
  return useMutation({
    mutationFn: ({
      id,
      input,
    }: {
      id: Id;
      input: UpdateStudentSensitiveInput;
    }) => services.students.updateSensitive(id, input),
    onSuccess: () => invalidate(),
  });
}

export function useLinkGuardian() {
  const invalidate = useInvalidateStudents();
  return useMutation({
    mutationFn: ({
      studentId,
      input,
    }: {
      studentId: Id;
      input: AddGuardianLinkInput;
    }) => services.students.linkGuardian(studentId, input),
    onSuccess: () => invalidate(),
  });
}

export function useUnlinkGuardian() {
  const invalidate = useInvalidateStudents();
  return useMutation({
    mutationFn: ({
      studentId,
      guardianId,
    }: {
      studentId: Id;
      guardianId: Id;
    }) => services.students.unlinkGuardian(studentId, guardianId),
    onSuccess: () => invalidate(),
  });
}

export function useSetPayer() {
  const invalidate = useInvalidateStudents();
  return useMutation({
    mutationFn: ({
      studentId,
      guardianId,
    }: {
      studentId: Id;
      guardianId: Id;
    }) => services.students.setPayer(studentId, guardianId),
    onSuccess: () => invalidate([queryKeys.finance.all]),
  });
}
