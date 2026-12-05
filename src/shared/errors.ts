/** Error codes shared by the mock layer and (later) the HTTP API. */
export type AppErrorCode =
  | "forbidden"
  | "not_found"
  | "conflict"
  | "validation"
  | "network"
  | "unauthenticated"
  /** A product module that is switched off (DEC-019). */
  | "module_disabled";

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly details?: unknown;
  constructor(code: AppErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.details = details;
  }
}

export const forbidden = (msg = "ليست لديك صلاحية لهذا الإجراء") =>
  new AppError("forbidden", msg);
export const notFound = (what: string) =>
  new AppError("not_found", `${what} غير موجود`);
export const conflict = (msg: string, details?: unknown) =>
  new AppError("conflict", msg, details);
export const moduleDisabled = (label: string) =>
  new AppError("module_disabled", `ميزة «${label}» غير مفعّلة`);
export const validation = (msg: string, details?: unknown) =>
  new AppError("validation", msg, details);
export const network = () =>
  new AppError("network", "تعذّر الاتصال بالخادم، حاول مرة أخرى");

export const isAppError = (e: unknown): e is AppError => e instanceof AppError;
