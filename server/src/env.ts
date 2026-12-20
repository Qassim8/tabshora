import { z } from "zod";

/**
 * Environment of the server, validated once at start. Missing or weak
 * secrets stop the process (03-auth-security §9). Secrets are never
 * printed: a failure names the variable, not its value.
 */
const secret = z
  .string()
  .min(1, "مطلوب")
  .refine((v) => Buffer.byteLength(v) >= 32, "أقل من 32 بايتاً");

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
  COMMIT_SHA: z.string().default("dev"),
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
