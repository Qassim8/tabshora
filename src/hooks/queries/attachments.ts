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
    // Content never changes for an id.
    staleTime: Infinity,
    retry: false,
  });
}

export function useUploadAttachment() {
  return useMutation({
    mutationFn: (input: UploadAttachmentInput) =>
      services.attachments.upload(input),
  });
}
