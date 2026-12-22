/**
 * Attachments over HTTP (docs/server/02-api.md §7.6). `url` comes from the
 * server as a signed link on the same origin; the UI never builds one.
 */
import { z } from "zod";
import { AttachmentContent, Id } from "@/shared/schemas";
import type { AttachmentsRepository } from "../contracts";
import type { Requester } from "./request";

export function httpAttachments(request: Requester): AttachmentsRepository {
  return {
    upload: async (input) =>
      z.object({ id: Id }).parse(await request("/v1/attachments", { method: "POST", body: input })),
    get: async (id) => AttachmentContent.parse(await request(`/v1/attachments/${id}`)),
  };
}
