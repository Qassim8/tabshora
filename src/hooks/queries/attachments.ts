import { useMutation, useQuery } from "@tanstack/react-query";
import type { Id, UploadAttachmentInput } from "@/shared/schemas";
import { services } from "@/services";
import { queryKeys } from "./keys";
import { useQueryScope } from "./scope";

/** The displayable file behind an attachment id (a student photo). */
export function useAttachment(id: Id | null | undefined) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.attachments.one(s, id ?? ""),
    queryFn: () => services.attachments.get(id ?? ""),
    enabled: s.userId !== null && !!id,
    // The file never changes, but the server's link to it lives five minutes:
    // ask for a new one before it expires.
    staleTime: 4 * 60_000,
    gcTime: 4 * 60_000,
    refetchInterval: 4 * 60_000,
    retry: false,
  });
}

export function useUploadAttachment() {
  return useMutation({
    mutationFn: (input: UploadAttachmentInput) =>
      services.attachments.upload(input),
  });
}
