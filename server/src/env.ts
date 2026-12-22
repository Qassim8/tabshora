import { z } from "zod";
import { ModuleKey, defaultEnabledModules, moduleSetProblem } from "@/shared/modules";
import type { ReceiptKeys } from "./services/payments/token";

/**
 * Environment of the server, validated once at start. Missing or weak
 * secrets stop the process (03-auth-security §9). Secrets are never
 * printed: a failure names the variable, not its value.
 */
const secret = z
  .string()
  .min(1, "مطلوب")
  .refine((v) => Buffer.byteLength(v) >= 32, "أقل من 32 بايتاً");

/**
 * ENABLED_MODULES (DEC-040): comma-separated module keys, set by the provider.
 * Empty or missing means the first release's defaults. An unknown key or an
 * inconsistent set (a module without what it requires) stops the start.
 */
const Modules = z
  .string()
  .optional()
  .transform((raw, ctx): ModuleKey[] => {
    const parts = (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length === 0) return defaultEnabledModules();
    const keys: ModuleKey[] = [];
    for (const p of parts) {
      const r = ModuleKey.safeParse(p);
      if (!r.success) {
        ctx.addIssue({ code: "custom", message: `وحدة غير معروفة: ${p}` });
        return z.NEVER;
      }
      if (!keys.includes(r.data)) keys.push(r.data);
    }
    const problem = moduleSetProblem(keys);
    if (problem) {
      ctx.addIssue({ code: "custom", message: problem });
      return z.NEVER;
    }
    return keys;
  });

/**
 * RECEIPT_TOKEN_KEYS: `v1:<secret>,v2:<secret>`, the keys behind the public
 * receipt codes. Versions are added, never removed: a printed receipt keeps
 * the code of its own version (03-auth-security §9).
 */
const ReceiptTokenKeys = z.string("مطلوب").transform((raw, ctx): ReceiptKeys => {
  const keys = new Map<number, string>();
  const refuse = (message: string) => {
    ctx.addIssue({ code: "custom", message });
    return z.NEVER;
  };
  for (const part of raw.split(",").map((s) => s.trim()).filter(Boolean)) {
    const m = /^v([1-9]):(.+)$/.exec(part);
    if (!m) return refuse("الصيغة v1:المفتاح,v2:المفتاح (الإصدار من 1 إلى 9)");
    const version = Number(m[1]);
    if (keys.has(version)) return refuse(`الإصدار v${version} مكرر`);
    if (Buffer.byteLength(m[2] ?? "") < 32) return refuse(`مفتاح v${version} أقل من 32 بايتاً`);
    keys.set(version, m[2] ?? "");
  }
  return keys.size > 0 ? keys : refuse("مطلوب");
});

/** For the tools that need the keys without a whole environment. */
export const parseReceiptKeys = (raw: string | undefined): ReceiptKeys => ReceiptTokenKeys.parse(raw);

const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  APP_ORIGIN: z.url().refine((v) => !v.endsWith("/"), "بلا شرطة أخيرة"),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "رابط postgres"),
  JWT_SECRET: secret,
  /** Signs the short-lived links to stored files. */
  FILE_URL_SECRET: secret,
  RECEIPT_TOKEN_KEYS: ReceiptTokenKeys,
  /** Where the attachment files are kept (outside the database; backed up apart). */
  FILES_DIR: z.string().min(1, "مطلوب"),
  COMMIT_SHA: z.string().default("dev"),
  ENABLED_MODULES: Modules,
});

export type Env = z.infer<typeof Env>;

export class EnvError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid environment: ${problems.join("; ")}`);
    this.name = "EnvError";
  }
}

/** Parses `source`; throws EnvError listing variable names only. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const r = Env.safeParse(source);
  if (r.success) return r.data;
  throw new EnvError(
    r.error.issues.map((i) => `${i.path.join(".") || "env"}: ${i.message}`),
  );
}
