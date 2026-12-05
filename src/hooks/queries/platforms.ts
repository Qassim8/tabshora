import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type {
  Id,
  MarkRegistrationInput,
  SavePlatformInput,
} from "@/shared/schemas";
import { services, type PlatformQueueParams } from "@/services";
import { queryKeys } from "./keys";
import { hasYear, useQueryScope, yearOf } from "./scope";

type QueueParams = Omit<PlatformQueueParams, "branchId" | "academicYearId">;

/** Needs `external_platform:view`. */
export function usePlatforms(enabled = true) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.platforms.list(s),
    queryFn: () => services.platforms.list(),
    enabled: s.userId !== null && enabled,
  });
}

export function usePlatformAssignees(enabled = true) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.platforms.assignees(s),
    queryFn: () => services.platforms.assignees(),
    enabled: s.userId !== null && enabled,
    staleTime: 60_000,
  });
}

/** Students to key in for one platform; refreshed often so locks show up. */
export function usePlatformQueue(params: QueueParams | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.platforms.queue(
      s,
      params ?? { platformId: "" },
    ),
    queryFn: () =>
      services.platforms.queue({
        ...(params as QueueParams),
        branchId: s.branchId,
        academicYearId: yearOf(s),
      }),
    enabled: hasYear(s) && params !== null,
    placeholderData: keepPreviousData,
    refetchInterval: 20_000,
  });
}

export function usePlatformEntry(platformId: Id | null, studentId: Id | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.platforms.entry(s, platformId ?? "", studentId ?? ""),
    queryFn: () =>
      services.platforms.getEntry(platformId ?? "", studentId ?? "", yearOf(s)),
    enabled: hasYear(s) && platformId !== null && studentId !== null,
  });
}

export function useStudentPlatforms(studentId: Id | null, enabled: boolean) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.platforms.forStudent(s, studentId ?? ""),
    queryFn: () => services.platforms.forStudent(studentId ?? "", yearOf(s)),
    enabled: hasYear(s) && studentId !== null && enabled,
  });
}

function useInvalidatePlatforms() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.platforms.all });
}

export function useSavePlatform() {
  const invalidate = useInvalidatePlatforms();
  return useMutation({
    mutationFn: ({ id, input }: { id: Id | null; input: SavePlatformInput }) =>
      services.platforms.save(id, input),
    onSuccess: invalidate,
  });
}

export function useMarkRegistration() {
  const s = useQueryScope();
  const invalidate = useInvalidatePlatforms();
  return useMutation({
    mutationFn: (v: {
      platformId: Id;
      studentId: Id;
      input: MarkRegistrationInput;
    }) =>
      services.platforms.mark(v.platformId, v.studentId, yearOf(s), v.input),
    onSuccess: invalidate,
  });
}

/** Lock/unlock the student being keyed in (best effort: errors are shown by the caller). */
export function usePlatformLock() {
  const s = useQueryScope();
  const invalidate = useInvalidatePlatforms();
  return {
    acquire: useMutation({
      mutationFn: (v: { platformId: Id; studentId: Id }) =>
        services.platforms.acquire(v.platformId, v.studentId, yearOf(s)),
    }),
    release: useMutation({
      mutationFn: (v: { platformId: Id; studentId: Id }) =>
        services.platforms.release(v.platformId, v.studentId, yearOf(s)),
      onSuccess: invalidate,
    }),
  };
}

export function useAssignSection() {
  const s = useQueryScope();
  const invalidate = useInvalidatePlatforms();
  return useMutation({
    mutationFn: (v: { platformId: Id; sectionId: Id; userId: Id | null }) =>
      services.platforms.assign(
        v.platformId,
        yearOf(s),
        v.sectionId,
        v.userId,
      ),
    onSuccess: invalidate,
  });
}
