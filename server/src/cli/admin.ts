/**
 * Server-side admin commands (docs/server/03-auth-security.md §3): the first
 * owner at install time, and a lost owner password. They need shell access to
 * the machine, run as `system`, and print the temporary password once, to the
 * terminal of whoever ran them, never to a log.
 */
import { sql } from "kysely";
import { z } from "zod";
import {
  CurrencyCode,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_FINANCE_POLICY,
  DEFAULT_MESSAGE_TEMPLATES,
  DEFAULT_TIMEZONE,
  Timezone,
} from "@/shared/schemas";
import { COUNTRY_CODE_PATTERN, DEFAULT_COUNTRY_CODE } from "@/shared/phone";
import type { Json } from "../db/types";
import * as auth from "../auth/service";
import type { AuthDeps } from "../auth/service";
import { SYSTEM_USER_ID, seedSystemRoles } from "../db/systemRoles";

const CLI_META = { ip: null, userAgent: "admin-cli" } as const;

const USAGE = `الأوامر:
  create-owner --email <البريد> --name "<الاسم الكامل>" [--phone <E.164>]
  create-school --name "<اسم المدرسة>" --currency <رمز العملة> [--timezone <المنطقة>] [--country-code <رمز الدولة>]
  reset-password <البريد>`;

function flag(args: string[], name: string): string | null {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] ?? null) : null;
}

/** Returns the process exit code; `out` receives what the operator should read. */
export async function runAdmin(
  argv: string[],
  deps: AuthDeps,
  out: (line: string) => void,
): Promise<number> {
  const [cmd, ...args] = argv;
  const { db } = deps;

  if (cmd === "create-owner") {
    const input = z
      .object({
        email: z.email(),
        name: z.string().trim().min(2).max(80),
        phone: z.string().nullable(),
      })
      .safeParse({ email: flag(args, "email"), name: flag(args, "name"), phone: flag(args, "phone") });
    if (!input.success) {
      out("بيانات ناقصة أو غير صالحة.");
      out(USAGE);
      return 2;
    }
    const exists = await db.selectFrom("users").select("id").where("email", "=", input.data.email).executeTakeFirst();
    if (exists) {
      out("هذا البريد مسجَّل من قبل.");
      return 1;
    }
    await seedSystemRoles(db);
    const owner = await db.selectFrom("roles").select("id").where("key", "=", "owner").executeTakeFirstOrThrow();
    const created = await db.transaction().execute(async (tx) => {
      const c = await auth.createUserWithPassword(deps.clock(), tx, {
        fullName: input.data.name,
        email: input.data.email,
        phone: input.data.phone,
        createdBy: SYSTEM_USER_ID,
      });
      await tx
        .insertInto("userRoles")
        .values({ userId: c.userId, roleId: owner.id, scopeType: "school", scopeId: null, createdBy: SYSTEM_USER_ID })
        .execute();
      return c;
    });
    out(`تم إنشاء المالك ${input.data.email}`);
    out(`كلمة المرور المؤقتة (تظهر مرة واحدة): ${created.temporaryPassword}`);
    out("يغيّرها عند أول دخول.");
    return 0;
  }

  if (cmd === "create-school") {
    const input = z
      .object({
        name: z.string().trim().min(2).max(120),
        currency: CurrencyCode,
        timezone: Timezone,
        countryCode: z.string().regex(COUNTRY_CODE_PATTERN),
      })
      .safeParse({
        name: flag(args, "name"),
        currency: flag(args, "currency"),
        timezone: flag(args, "timezone") ?? DEFAULT_TIMEZONE,
        countryCode: flag(args, "country-code") ?? DEFAULT_COUNTRY_CODE,
      });
    if (!input.success) {
      out("بيانات ناقصة أو غير صالحة.");
      out(USAGE);
      return 2;
    }
    if (await db.selectFrom("schoolSettings").select("id").executeTakeFirst()) {
      out("المدرسة مهيّأة من قبل.");
      return 1;
    }
    const currency = await db.selectFrom("currencies").select("code").where("code", "=", input.data.currency).executeTakeFirst();
    if (!currency) {
      out("العملة غير معروفة.");
      return 1;
    }
    await db.transaction().execute(async (tx) => {
      await tx
        .insertInto("schoolSettings")
        .values({
          name: input.data.name,
          referenceCurrency: input.data.currency,
          timezone: input.data.timezone,
          defaultCountryCode: input.data.countryCode,
          financePolicy: sql<Json>`${JSON.stringify(DEFAULT_FINANCE_POLICY)}::jsonb`,
          messageTemplates: sql<Json>`${JSON.stringify(DEFAULT_MESSAGE_TEMPLATES)}::jsonb`,
          createdBy: SYSTEM_USER_ID,
        })
        .execute();
      // The branch every new school starts with (DEC-032), able to take payments from day one.
      const branch = await tx
        .insertInto("branches")
        .values({ code: "MAIN", name: "الرئيسي", genderPolicy: "mixed", createdBy: SYSTEM_USER_ID })
        .returning("id")
        .executeTakeFirstOrThrow();
      await tx
        .insertInto("branchCurrencySettings")
        .values({ branchId: branch.id, currency: input.data.currency, createdBy: SYSTEM_USER_ID })
        .execute();
      await tx
        .insertInto("cashboxes")
        .values({
          branchId: branch.id,
          name: "الصندوق الرئيسي",
          currency: input.data.currency,
          methods: ["cash", "bank_transfer", "payroll_deduction"],
          createdBy: SYSTEM_USER_ID,
        })
        .execute();
      // The expense categories a new school starts with (DEC-030).
      await tx
        .insertInto("expenseCategories")
        .values(DEFAULT_EXPENSE_CATEGORIES.map((name) => ({ name, createdBy: SYSTEM_USER_ID })))
        .execute();
    });
    out(`تمت تهيئة المدرسة «${input.data.name}» بعملة ${input.data.currency} وفرع رئيسي. أكمل بقية الإعداد من التطبيق.`);
    return 0;
  }

  if (cmd === "reset-password") {
    const email = args[0];
    const user = email
      ? await db.selectFrom("users").select("id").where("email", "=", email).executeTakeFirst()
      : undefined;
    if (!user || user.id === SYSTEM_USER_ID) {
      out("لا يوجد مستخدم بهذا البريد.");
      return 1;
    }
    const password = await auth.resetPassword(deps, user.id, SYSTEM_USER_ID, CLI_META);
    out(`كلمة المرور المؤقتة الجديدة (تظهر مرة واحدة): ${password}`);
    out("انتهت جلساته الحالية، ويغيّرها عند أول دخول.");
    return 0;
  }

  out(USAGE);
  return cmd ? 2 : 0;
}

