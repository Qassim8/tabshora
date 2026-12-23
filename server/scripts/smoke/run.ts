/**
 * The smoke test: the real screens on the real server and database, driven by
 * the Edge or Chrome already on this machine (playwright-core brings no
 * browser). Run it by hand after a server task; it is not part of CI.
 *
 *   npm run smoke --prefix server               everything, then stops
 *   npm run smoke --prefix server -- login students   only these steps
 *   npm run smoke --prefix server -- --open     only starts the system and
 *                                               waits, to try it yourself
 *
 * Exits with 1 when a step fails, a page throws, or the server answers with
 * an error that is not in KNOWN.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { startStack, type Stack } from "./stack";

/** Answers that are expected until their task is built (05-delivery-plan). */
const KNOWN: { url: RegExp; status: number; why: string }[] = [
  { url: /\/api\/v1\/(cash|cashboxes|expenses|expense-categories)\b/, status: 404, why: "B3-2" },
  { url: /\/api\/v1\/(reports|dashboard)\b/, status: 404, why: "B4" },
];

type Step = { name: string; run: (page: Page, stack: Stack, say: (s: string) => void) => Promise<void> };

const settled = async (page: Page) => {
  await page.waitForLoadState("networkidle");
};
const open = async (page: Page, stack: Stack, url: string) => {
  await page.goto(`${stack.origin}${url}`);
  await settled(page);
};
const mainText = async (page: Page) => (await page.locator("main").innerText()).replace(/\s+/g, " ");
const expectText = async (page: Page, what: RegExp) => {
  try {
    await page.locator("main").getByText(what).first().waitFor();
  } catch {
    throw new Error(`the page does not show ${what}: ${(await mainText(page)).slice(0, 300)}`);
  }
};

const steps: Step[] = [
  {
    name: "login",
    run: async (page, stack) => {
      await page.goto(`${stack.origin}/login`);
      await page.getByLabel(/البريد الإلكتروني/).fill(stack.email);
      await page.getByLabel(/كلمة المرور/).fill(stack.password);
      await page.getByRole("button", { name: "دخول" }).click();
      await page.waitForURL(`${stack.origin}/`);
      await settled(page);
      await page.reload();
      await settled(page);
      if (page.url().endsWith("/login")) throw new Error("the session is lost after a reload");
    },
  },
  {
    name: "students",
    run: async (page, stack, say) => {
      await open(page, stack, "/students");
      const rows = page.locator("main table tbody tr");
      await rows.first().waitFor();
      say(`students on the first page: ${await rows.count()}`);
      await rows.first().getByRole("link").first().click();
      await page.waitForURL(/\/students\/[0-9a-f-]+/);
      await settled(page);
      await page.getByRole("tab", { name: "نظرة عامة" }).waitFor();
    },
  },
  {
    name: "register-family",
    run: async (page, stack, say) => {
      await open(page, stack, "/students");
      await page.getByRole("button", { name: "تسجيل أسرة" }).click();
      const sheet = page.getByRole("dialog").first();
      await sheet.getByLabel(/رقم هاتف ولي الأمر/).fill(`09${String(Date.now()).slice(-8)}`);
      await sheet.getByLabel(/اسم ولي الأمر الكامل/).fill("سامي علي الأمين");
      await page.waitForTimeout(900);
      await sheet.getByRole("button", { name: "التالي" }).click();
      for (const [i, first] of ["ليان", "نورة", "سلمى"].entries()) {
        if (i > 0) await sheet.getByRole("button", { name: "إضافة ابن آخر" }).click();
        const card = sheet.getByRole("region", { name: `الابن ${i + 1}` });
        await card.getByLabel(/الاسم الأول/).fill(first);
        await card.getByRole("radio", { name: "أنثى" }).click();
        await card.getByLabel(/تاريخ الميلاد/).fill(`201${6 + i}-03-14`);
        await card.getByRole("combobox", { name: /الصف والشعبة/ }).click();
        const options = page.getByRole("listbox").getByRole("option");
        await options.first().waitFor();
        const names = await options.allInnerTexts();
        // A girls' or mixed section, which takes her.
        await options.nth(names.findIndex((n) => !n.includes("بنين"))).click();
      }
      await sheet.getByRole("button", { name: "التالي" }).click();
      await sheet.getByRole("heading", { name: /مواعيد الدفع للأسرة كلها/ }).waitFor();
      await sheet.getByRole("button", { name: "حفظ التسجيل" }).click();
      await sheet.getByRole("button", { name: "حفظ التسجيل" }).waitFor({ state: "detached", timeout: 15_000 });
      await settled(page);
      await open(page, stack, "/students?tab=guardians");
      await expectText(page, /سامي علي الأمين/);
      say("a family of three daughters is registered and listed");
    },
  },
  {
    name: "family-page",
    run: async (page, stack) => {
      await open(page, stack, "/families");
      await page.locator("main table tbody tr a").first().click();
      await page.waitForURL(/\/families\//);
      await settled(page);
      await expectText(page, /المتبقي على/);
    },
  },
  {
    name: "receive-payment",
    run: async (page, stack, say) => {
      await open(page, stack, "/families");
      await page.locator("main table tbody tr a").first().click();
      await page.waitForURL(/\/families\//);
      // The list has this button too: wait for the payer's own page.
      await expectText(page, /المتبقي على/);
      await settled(page);
      await page.getByRole("button", { name: "استلام دفعة" }).first().click();
      const sheet = page.getByRole("dialog").first();
      await sheet.getByLabel(/المبلغ المستلم/).fill("1");
      // Together, so a click that sends nothing fails this step only.
      const [answer] = await Promise.all([
        page.waitForResponse((r) => r.url().endsWith("/api/v1/payments") && r.request().method() === "POST"),
        sheet.getByRole("button", { name: "استلام وإصدار الإيصال" }).click(),
      ]);
      if (!answer.ok()) throw new Error(`the payment was refused: ${(await answer.text()).slice(0, 300)}`);
      const { number, verificationToken } = (await answer.json()) as { number: string; verificationToken: string };
      await page.getByRole("heading", { name: "تم استلام الدفعة" }).waitFor();
      await page.getByRole("button", { name: "تم", exact: true }).click();

      await open(page, stack, "/payments");
      await expectText(page, new RegExp(number));
      await page.locator("main").getByText(number).first().click();
      await page.getByRole("heading", { name: new RegExp(`إيصال رقم ${number}`) }).waitFor();

      // Whoever holds the paper: another browser, not signed in.
      const stranger = await page.context().browser()?.newContext({ locale: "ar" });
      if (!stranger) throw new Error("no browser");
      try {
        const phone = await stranger.newPage();
        await phone.goto(`${stack.origin}/r/${verificationToken}`);
        await phone.getByRole("heading", { name: "إيصال صحيح" }).waitFor({ timeout: 10_000 });
        await phone.getByText(number).first().waitFor({ timeout: 10_000 });
      } finally {
        await stranger.close();
      }
      say(`receipt ${number} is issued, listed, opened again and checked from its QR link`);
    },
  },
  {
    name: "price-list",
    run: async (page, stack, say) => {
      const prices = async () => {
        await open(page, stack, "/settings/finance");
        const name = "أسعار الصفوف";
        await page.getByRole("tab", { name }).or(page.getByRole("button", { name })).first().click();
        const input = page.locator("main table input").first();
        await input.waitFor();
        return input;
      };
      const input = await prices();
      const amount = (s: string) => Number(s.replace(/[^0-9.]/g, "") || "100");
      const before = amount(await input.inputValue());
      await input.fill(String(before + 50));
      await page.getByRole("button", { name: /^حفظ/ }).first().click();
      await settled(page);
      const after = amount(await (await prices()).inputValue());
      if (after !== before + 50) throw new Error(`the price was ${before}, should be ${before + 50}, is ${after}`);
      say(`a price changed from ${before} to ${after} and stayed after a reload`);
    },
  },
  ...(
    [
      ["month-collection", "/month-collection", true],
      ["receipts", "/payments", true],
      ["cash", "/cash", false],
      ["reports", "/reports", false],
      ["users", "/settings/users", false],
      ["school", "/settings/school", true],
    ] as const
  ).map(([name, url, built]): Step => ({
    name,
    run: async (page, stack, say) => {
      await open(page, stack, url);
      // The screens whose server side is still to come only have to open.
      if (built) {
        await page.getByText("جارٍ التحميل").first().waitFor({ state: "detached" });
        if (await page.locator("main [role=alert]").count()) throw new Error(`an error is shown: ${(await mainText(page)).slice(0, 300)}`);
      } else say("not on the server yet");
      say((await mainText(page)).slice(0, 160));
    },
  })),
];

async function launch(): Promise<Browser> {
  const problems: string[] = [];
  for (const channel of ["msedge", "chrome"])
    try {
      return await chromium.launch({ channel, headless: true });
    } catch (e) {
      problems.push(`${channel}: ${String(e).split("\n")[0]}`);
    }
  throw new Error(`no installed browser to drive (nothing is downloaded):\n${problems.join("\n")}`);
}

async function drive(stack: Stack, only: string[]): Promise<boolean> {
  const browser = await launch();
  let failed = false;
  const say = (s: string) => console.log(`   ${s}`);
  const bad = (s: string) => {
    failed = true;
    console.log(` ! ${s}`);
  };
  try {
    const context = await browser.newContext({ locale: "ar", viewport: { width: 1366, height: 860 } });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on("pageerror", (e) => bad(`page error: ${e.message.slice(0, 300)}`));
    page.on("response", (r) => {
      if (r.status() < 400) return;
      const url = r.url().replace(stack.origin, "");
      const line = `HTTP ${r.status()} ${r.request().method()} ${url.split("?")[0]}`;
      const known = KNOWN.find((k) => k.status === r.status() && k.url.test(url));
      if (known) return say(`${line} (expected until ${known.why})`);
      // Before signing in, and once when the short access cookie runs out.
      if (r.status() === 401) return say(line);
      bad(line);
    });
    for (const s of steps) {
      if (only.length && s.name !== "login" && !only.includes(s.name)) continue;
      console.log(`## ${s.name}`);
      try {
        await s.run(page, stack, say);
      } catch (e) {
        bad(`FAILED: ${String(e instanceof Error ? e.message : e).split("\n").slice(0, 5).join(" | ")}`);
      }
      await page.screenshot({ path: path.join(stack.dir, `${s.name}.png`) });
    }
  } finally {
    await browser.close();
  }
  return !failed;
}

const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith("--"));
const unknown = only.filter((n) => !steps.some((s) => s.name === n));
if (unknown.length) {
  console.error(`no such step: ${unknown.join(", ")}. Steps: ${steps.map((s) => s.name).join(", ")}`);
  process.exit(1);
}

console.log("starting the database, the server and the web app…");
const stack = await startStack();
let ok: boolean;
try {
  if (args.includes("--open")) {
    console.log(`open ${stack.origin}\nsign in as ${stack.email} / ${stack.password}\nCtrl+C stops everything`);
    await new Promise<void>((r) => process.once("SIGINT", () => r()));
    ok = true;
  } else ok = await drive(stack, only);
} finally {
  await stack.stop();
}
console.log(`${ok ? "ok" : "FAILED"}: screenshots and logs in ${fs.realpathSync(stack.dir)}`);
process.exit(ok ? 0 : 1);
