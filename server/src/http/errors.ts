import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";
import type { AppErrorCode } from "@/shared/errors";
import { translateDbError } from "../db/errors";

/** AppError.code → HTTP status (docs/server/02-api.md §4). */
export const STATUS_OF: Record<AppErrorCode, number> = {
  validation: 422,
  unauthenticated: 401,
  forbidden: 403,
  module_disabled: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  password_change_required: 403,
  network: 503,
};

export type ErrorBody = {
  error: {
    code: AppErrorCode;
    message: string;
    details: unknown;
    requestId: string;
  };
};

const GENERIC = "حدث خطأ غير متوقع؛ حاول مرة أخرى";

/** Turns anything thrown into the one error shape of the API. */
export function describeError(
  err: unknown,
  requestId: string,
): { status: number; body: ErrorBody } {
  const make = (
    status: number,
    code: AppErrorCode,
    message: string,
    details: unknown = null,
  ) => ({ status, body: { error: { code, message, details, requestId } } });

  const known = translateDbError(err);
  if (known)
    return make(STATUS_OF[known.code], known.code, known.message, known.details ?? null);
  if (hasZodFastifySchemaValidationErrors(err))
    return make(
      422,
      "validation",
      "راجع البيانات المدخلة",
      err.validation.map((v) => ({ path: v.instancePath, message: v.message })),
    );
  const fe = err as Partial<FastifyError>;
  // Malformed JSON, empty or oversized body: the client's mistake, not ours.
  if (typeof fe.statusCode === "number" && fe.statusCode >= 400 && fe.statusCode < 500)
    return make(fe.statusCode === 413 ? 413 : 400, "validation", "الطلب غير صالح");
  return make(500, "network", GENERIC);
}

export function errorHandler(
  err: unknown,
  req: FastifyRequest,
  reply: FastifyReply,
): void {
  const { status, body } = describeError(err, String(req.id));
  // Log the cause (never the body of the request); 4xx are not server faults.
  if (status >= 500) req.log.error({ err }, "request failed");
  if (body.error.code === "rate_limited") {
    const d = body.error.details as { retryAfterS?: number } | null;
    if (d?.retryAfterS) void reply.header("Retry-After", String(d.retryAfterS));
  }
  void reply.code(status).send(body);
}
