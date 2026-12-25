import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { services } from "@/services";
import type {
  AbsenceNoticeInput,
  AttendancePolicyPatch,
  Id,
  IsoDate,
  IsoMonth,
  SaveAttendanceInput,
} from "@/shared/schemas";
import { queryKeys } from "./keys";
import { hasYear, useQueryScope, yearOf } from "./scope";

/** Every section on one day (null = the last school day). */
export function useAttendanceDay(
  date: IsoDate | null,
  opts: { enabled?: boolean } = {},
) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.attendance.day(s, date),
    queryFn: () =>
      services.attendance.day({
        branchId: s.branchId,
        academicYearId: yearOf(s),
        ...(date ? { date } : {}),
      }),
    enabled: hasYear(s) && (opts.enabled ?? true),
  });
}

/**
 * One section's sheet, read anew each time it opens and left alone while it
 * is: what is on screen is what `version` speaks of.
 */
export function useAttendanceSheet(sectionId: Id, date: IsoDate) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.attendance.sheet(s, sectionId, date),
    queryFn: () => services.attendance.getSheet(sectionId, date),
    enabled: s.userId !== null,
    gcTime: 0,
    staleTime: Infinity,
  });
}

/** «سجل الغياب» of a period. */
export function useAbsences(
  range: { from: IsoDate; to: IsoDate },
  opts: { enabled?: boolean } = {},
) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.attendance.absences(s, range),
    queryFn: () =>
      services.attendance.absences({
        branchId: s.branchId,
        academicYearId: yearOf(s),
        ...range,
      }),
    enabled: hasYear(s) && (opts.enabled ?? true),
    placeholderData: keepPreviousData,
  });
}

/** One student's recorded days in the selected year. */
export function useStudentAttendance(studentId: Id) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.attendance.student(s, studentId),
    queryFn: () =>
      services.attendance.student({ studentId, academicYearId: yearOf(s) }),
    enabled: hasYear(s),
  });
}

/** «كشف الشعبة» of a month. */
export function useSectionRegister(sectionId: Id | null, month: IsoMonth) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.attendance.register(s, sectionId, month),
    queryFn: () =>
      services.attendance.register({ sectionId: sectionId ?? "", month }),
    enabled: s.userId !== null && sectionId !== null,
    placeholderData: keepPreviousData,
  });
}

/** «متابعة الغياب»: who reached the limit. */
export function useAbsenceFollowUp(opts: { enabled?: boolean } = {}) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.attendance.followUp(s),
    queryFn: () =>
      services.attendance.followUp({
        branchId: s.branchId,
        academicYearId: yearOf(s),
      }),
    enabled: hasYear(s) && (opts.enabled ?? true),
  });
}

export function useRecordAbsenceNotice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ input, key }: { input: AbsenceNoticeInput; key: Id }) =>
      services.attendance.recordNotice(input, key),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.attendance.all }),
        qc.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
        qc.invalidateQueries({ queryKey: queryKeys.audit.all }),
      ]),
  });
}

export function useUpdateAttendancePolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: AttendancePolicyPatch) =>
      services.attendance.updatePolicy(patch),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.attendance.all }),
        qc.invalidateQueries({ queryKey: queryKeys.school.all }),
        qc.invalidateQueries({ queryKey: queryKeys.audit.all }),
      ]),
  });
}

export function useSaveAttendance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ input, key }: { input: SaveAttendanceInput; key: Id }) =>
      services.attendance.save(input, key),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.attendance.all }),
        qc.invalidateQueries({ queryKey: queryKeys.students.lists() }),
        qc.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
        qc.invalidateQueries({ queryKey: queryKeys.audit.all }),
      ]),
  });
}
