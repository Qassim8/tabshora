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
import pg from "pg";
import { chromium, type Browser, type Page } from "playwright-core";
import { startStack, type Stack } from "./stack";

/** Answers that are expected until their task is built (05-delivery-plan). */
const KNOWN: { url: RegExp; status: number; why: string }[] = [
  { url: /\/api\/v1\/reports\b/, status: 404, why: "B4" },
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

/** Clicks, and waits for the server's answer to this write; the answer's body. */
const write = async <T>(page: Page, url: RegExp, click: () => Promise<void>): Promise<T> => {
  // Together, so a click that sends nothing fails this step only.
  const [answer] = await Promise.all([
    page.waitForResponse((r) => url.test(new URL(r.url()).pathname) && r.request().method() !== "GET"),
    click(),
  ]);
  if (!answer.ok()) throw new Error(`refused: ${answer.status()} ${(await answer.text()).slice(0, 300)}`);
  return (await answer.json()) as T;
};
const toFirstPayer = async (page: Page, stack: Stack) => {
  await open(page, stack, "/families");
  await page.locator("main table tbody tr a").first().click();
  await page.waitForURL(/\/families\//);
  // The list has the same buttons: wait for the payer's own page.
  await expectText(page, /المتبقي على/);
  await settled(page);
};
/** Receives cash of the payer whose page is open. */
const receive = async (page: Page, amount: string) => {
  await page.getByRole("button", { name: "استلام دفعة" }).first().click();
  const sheet = page.getByRole("dialog").first();
  await sheet.getByLabel(/المبلغ المستلم/).fill(amount);
  const receipt = await write<{ number: string; verificationToken: string }>(page, /\/payments$/, () =>
    sheet.getByRole("button", { name: "استلام وإصدار الإيصال" }).click(),
  );
  await page.getByRole("heading", { name: "تم استلام الدفعة" }).waitFor();
  await page.getByRole("button", { name: "تم", exact: true }).click();
  return receipt;
};
const openReceipt = async (page: Page, stack: Stack, number: string) => {
  await open(page, stack, "/payments");
  await page.locator("main").getByText(number).first().click();
  await page.getByRole("heading", { name: new RegExp(`إيصال رقم ${number}`) }).waitFor();
};
/** Whoever holds the paper: another browser, not signed in. */
const verified = async (page: Page, stack: Stack, token: string, heading: string, number: string) => {
  const stranger = await page.context().browser()?.newContext({ locale: "ar" });
  if (!stranger) throw new Error("no browser");
  try {
    const phone = await stranger.newPage();
    await phone.goto(`${stack.origin}/r/${token}`);
    await phone.getByRole("heading", { name: heading }).waitFor({ timeout: 10_000 });
    await phone.getByText(number).first().waitFor({ timeout: 10_000 });
  } finally {
    await stranger.close();
  }
};
const addExpense = async (page: Page, amount: string, what: string) => {
  await page.getByRole("button", { name: "إضافة مصروف" }).click();
  const sheet = page.getByRole("dialog").first();
  await sheet.getByRole("combobox", { name: /التصنيف/ }).click();
  await page.getByRole("listbox").getByRole("option").first().click();
  await sheet.getByLabel(/المبلغ/).fill(amount);
  await sheet.getByLabel(/الوصف/).fill(what);
  await write(page, /\/expenses$/, () => sheet.getByRole("button", { name: "حفظ المصروف" }).click());
  await sheet.waitFor({ state: "detached" });
  await settled(page);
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
      // DEC-053: a second phone, how to be reached, and another guardian.
      await sheet.getByLabel(/رقم هاتف آخر/).fill("0912345678");
      await sheet.getByRole("combobox", { name: /وسيلة التواصل المفضلة/ }).click();
      await page.getByRole("option", { name: "اتصال هاتفي" }).click();
      await sheet.getByRole("button", { name: "إضافة ولي أمر آخر" }).click();
      const mother = sheet.getByRole("region", { name: "ولي أمر آخر" });
      await mother.getByLabel(/رقم هاتف ولي الأمر/).fill(`01${String(Date.now()).slice(-8)}`);
      await mother.getByLabel(/اسم ولي الأمر الكامل/).fill("هدى حسن الطيب");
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
        if (i === 0) {
          await card.getByRole("button", { name: /الصحة ومن لا يُسمح له بالاستلام/ }).click();
          await card.getByLabel(/^الأدوية/).fill("بخاخ الربو");
        }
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
    // After `register-family`: the family it made is found by its number (DEC-053).
    name: "payer-number",
    run: async (page, stack, say) => {
      const db = new pg.Client({ connectionString: stack.ownerUrl });
      await db.connect();
      const { rows } = await db.query<{ id: string; number: string; alt: string | null; contact: string; medications: string | null; guardians: number }>(`
        select f.id, f.payer_number as number, g.alt_phone as alt, g.preferred_contact as contact,
          (select max(s.medications) from student_sensitive s join student_guardians l on l.student_id = s.student_id where l.guardian_id = g.id) as medications,
          (select count(distinct o.guardian_id)::int from student_guardians l join student_guardians o on o.student_id = l.student_id where l.guardian_id = g.id) as guardians
        from family_accounts f join guardians g on g.id = f.guardian_id
        where g.full_name = 'سامي علي الأمين' order by f.created_at desc limit 1`);
      await db.end();
      const family = rows[0];
      if (!family) throw new Error("run register-family first");
      if (!family.alt || family.contact !== "phone" || family.medications !== "بخاخ الربو" || family.guardians !== 2)
        throw new Error(`not all of the registration was saved: ${JSON.stringify(family)}`);
      const digits = String(Number(family.number.slice(2)));
      for (const typed of [family.number, digits]) {
        await open(page, stack, `/families?q=${typed}`);
        const first = page.locator("main table tbody tr").first();
        await first.getByText(family.number).waitFor();
      }
      await open(page, stack, `/families/${family.id}`);
      await expectText(page, new RegExp(family.number));
      await receive(page, "1");
      await open(page, stack, `/payments?q=${digits}`);
      await page.locator("main table tbody tr").first().getByRole("link", { name: /سامي علي الأمين/ }).waitFor();
      say(`${family.number}: found by the number and by «${digits}», and so is the receipt`);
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
      await toFirstPayer(page, stack);
      const { number, verificationToken } = await receive(page, "1");
      await openReceipt(page, stack, number);
      await verified(page, stack, verificationToken, "إيصال صحيح", number);
      say(`receipt ${number} is issued, listed, opened again and checked from its QR link`);
    },
  },
  {
    name: "cancel-receipt",
    run: async (page, stack, say) => {
      await toFirstPayer(page, stack);
      const { number, verificationToken } = await receive(page, "2");
      await openReceipt(page, stack, number);
      const whatsapp = page.getByRole("dialog").getByText("إرسال عبر واتساب");
      const offered = await whatsapp.count();
      await page.getByRole("button", { name: "إلغاء الإيصال" }).click();
      const ask = page.getByRole("alertdialog");
      await ask.getByLabel(/سبب الإلغاء/).fill("إيصال تجربة");
      await write(page, /\/payments\/[^/]+\/cancel$/, () => ask.getByRole("button", { name: "إلغاء الإيصال" }).click());
      await page.getByRole("dialog").getByText("ملغى").first().waitFor();
      if (await whatsapp.count()) throw new Error("a cancelled receipt still offers WhatsApp");
      await verified(page, stack, verificationToken, "إيصال ملغى", number);
      say(`receipt ${number} is cancelled; WhatsApp was ${offered ? "offered before and is gone" : "not offered before either"}`);
    },
  },
  {
    name: "refund",
    run: async (page, stack, say) => {
      await open(page, stack, "/settings/finance");
      const tab = page.getByRole("tab", { name: "السياسات" }).or(page.getByRole("button", { name: "السياسات" }));
      if (await tab.count()) await tab.first().click();
      await page.getByRole("radio", { name: /استرداد يدوي/ }).click();
      const save = page.getByRole("button", { name: "حفظ السياسات" });
      if (await save.isEnabled()) await write(page, /\/finance-policy$/, () => save.click());

      await toFirstPayer(page, stack);
      const { number } = await receive(page, "3");
      await openReceipt(page, stack, number);
      await page.getByRole("button", { name: "استرداد", exact: true }).click();
      const sheet = page.getByRole("dialog").filter({ hasText: "استرداد من الإيصال" });
      await sheet.getByLabel(/المبلغ المسترد/).fill("1");
      await sheet.getByLabel(/السبب/).fill("استرداد تجربة");
      await write(page, /\/payments\/[^/]+\/refunds$/, () => sheet.getByRole("button", { name: "تسجيل الاسترداد" }).click());
      await sheet.waitFor({ state: "detached" });
      say(`1 of 3 is given back from receipt ${number}`);
    },
  },
  {
    name: "cancel-discount",
    run: async (page, stack, say) => {
      await toFirstPayer(page, stack);
      const undo = page.locator("main").getByRole("button", { name: /^إلغاء (?!الرسوم).+ على/ });
      await page.getByRole("button", { name: "إضافة خصم" }).first().click();
      const sheet = page.getByRole("dialog").first();
      await sheet.getByLabel(/مبلغ الخصم/).fill("1");
      await sheet.getByLabel(/السبب/).fill("خصم تجربة");
      await write(page, /\/discounts$/, () => sheet.getByRole("button", { name: "إضافة الخصم" }).click());
      await sheet.waitFor({ state: "detached" });
      await settled(page);
      const before = await undo.count();
      await undo.last().click();
      const ask = page.getByRole("alertdialog");
      await ask.getByLabel(/سبب الإلغاء/).fill("إلغاء تجربة");
      await write(page, /\/discounts\/[^/]+\/cancel$/, () => ask.getByRole("button", { name: "إلغاء الخصم" }).click());
      await ask.waitFor({ state: "detached" });
      await settled(page);
      const after = await undo.count();
      if (after !== before - 1) throw new Error(`${before} discounts could be cancelled, now ${after}`);
      say("a discount is given and cancelled");
    },
  },
  {
    name: "expense",
    run: async (page, stack, say) => {
      await open(page, stack, "/accounting?tab=expenses");
      const what = `أدوات ${Date.now() % 100_000}`;
      const row = page.getByRole("row").filter({ hasText: what });
      const choose = async (name: string) => {
        await row.getByRole("button").click();
        await page.getByRole("menuitem", { name }).click();
      };
      await addExpense(page, "5", what);
      await choose("تعديل");
      const sheet = page.getByRole("dialog").first();
      await sheet.getByLabel(/المبلغ/).fill("7");
      await write(page, /\/expenses\/[^/]+$/, () => sheet.getByRole("button", { name: "حفظ التعديل" }).click());
      await sheet.waitFor({ state: "detached" });
      await settled(page);
      if ((await row.count()) !== 1) throw new Error(`an edited expense is listed ${await row.count()} times`);
      await row.getByText("7.00").waitFor();
      await choose("إلغاء المصروف");
      const ask = page.getByRole("alertdialog");
      await ask.getByLabel(/سبب الإلغاء/).fill("مصروف تجربة");
      await write(page, /\/expenses\/[^/]+\/cancel$/, () => ask.getByRole("button", { name: "إلغاء المصروف" }).click());
      await ask.waitFor({ state: "detached" });
      await row.getByText("ملغى").waitFor();
      if (await row.getByRole("button").count()) throw new Error("a cancelled expense can still be changed");
      say("an expense is added, edited (one line in the list) and cancelled");
    },
  },
  {
    name: "no-cashbox",
    run: async (page, stack, say) => {
      await open(page, stack, "/");
      const menu = page.getByRole("navigation", { name: "القائمة الرئيسية" });
      await menu.getByRole("link").first().waitFor();
      const links = (await menu.getByRole("link").allInnerTexts()).map((t) => t.trim());
      if (links.some((t) => t.includes("الصندوق"))) throw new Error("the menu still has the cashbox");
      say(`the menu: ${links.join("، ")}`);
      await open(page, stack, "/accounting");
      await page.getByRole("heading", { name: "أين المال الآن" }).waitFor();
      await open(page, stack, "/accounting?tab=journal");
      await page.getByRole("table", { name: "القيود اليومية" }).waitFor();
    },
  },
  {
    name: "attendance",
    run: async (page, stack, say) => {
      await open(page, stack, "/attendance");
      // The day may be recorded already by an earlier run.
      const button = page.locator("main").getByRole("button", { name: /^(تسجيل|تعديل) حضور/ }).first();
      const section = ((await button.getAttribute("aria-label")) ?? "").replace(/^\S+ حضور /, "");
      await button.click();
      const sheet = page.getByRole("dialog").first();
      const student = sheet.getByRole("group").first();
      await student.getByText("غائب", { exact: true }).click();
      const why = sheet.getByLabel(/^سبب التعديل/);
      if (await why.count()) await why.fill("تجربة");
      await write(page, /\/attendance\/sheet$/, () => sheet.getByRole("button", { name: /^حفظ/ }).click());
      await sheet.waitFor({ state: "detached" });
      await settled(page);
      await page.locator("main").getByRole("button", { name: `تعديل حضور ${section}` }).waitFor();
      await open(page, stack, "/attendance?tab=report");
      await page.getByRole("heading", { name: "الطلاب الأكثر غياباً" }).waitFor();
      say(`${section} is recorded with one absent, and listed in the absences`);

      await open(page, stack, "/attendance?tab=calendar");
      const day = page.getByRole("button", { name: /نسبة الحضور/ }).first();
      await day.click();
      await page.waitForURL(/\/attendance\?date=\d{4}-\d\d-\d\d$/);
      await open(page, stack, "/attendance?tab=follow");
      await page.locator("main").getByText(/^أيام الغياب بلا عذر/).waitFor();
      await page.getByRole("button", { name: "إعدادات المتابعة" }).click();
      const settings = page.getByRole("dialog").first();
      const limit = settings.getByLabel(/^عدد أيام الغياب/);
      const other = (await limit.inputValue()) === "2" ? "3" : "2";
      await limit.fill(other);
      const policy = await write<{ absenceLimit: number }>(page, /\/attendance\/policy$/, () =>
        settings.getByRole("button", { name: "حفظ" }).click(),
      );
      if (String(policy.absenceLimit) !== other) throw new Error(`the limit was saved as ${policy.absenceLimit}`);
      await page.locator("main").getByText(new RegExp(`بلا عذر: ${other} أو أكثر`)).waitFor();
      await open(page, stack, "/attendance?tab=section");
      await page.getByRole("region", { name: "جدول حضور الشهر" }).getByRole("rowheader").first().getByRole("link").click();
      await page.getByRole("heading", { name: "أيام الغياب والتأخر" }).waitFor();
      say("the calendar opens a day, the limit is saved, and the register opens a student's attendance");
    },
  },
  {
    name: "home",
    run: async (page, stack, say) => {
      await open(page, stack, "/");
      for (const name of [
        "صافي الربح هذا الشهر",
        "المحصّل والمصروف شهرياً",
        "عدد الطلاب",
        "الطلاب حسب الصف",
        "الأكثر تأخراً في السداد",
        "آخر الإلغاءات والتصحيحات",
      ])
        await page.locator("main").getByRole("heading", { name, exact: true }).first().waitFor();
      if (await page.locator("main").getByRole("button", { name: "إعادة المحاولة" }).count())
        throw new Error("a block of the home page did not load");
      say("the owner's home has its figures and charts");
    },
  },
  {
    name: "canteen",
    run: async (page, stack, say) => {
      await open(page, stack, "/canteen");
      // Nothing is recorded on a Friday: then the Thursday before it.
      const today = page.getByRole("button", { name: /^(إدخال|تعديل) إيراد اليوم$/ });
      const thursday = page.getByRole("button", { name: /^(إدخال|تعديل) إيراد الخميس/ });
      await ((await today.count()) ? today : thursday).first().click();
      const sheet = page.getByRole("dialog").first();
      await sheet.getByLabel(/^الورق/).fill("350");
      await sheet.getByLabel(/^الحديد/).fill("42.5");
      const revenue = await write<{ id: string; paperMinor: number; coinsMinor: number }>(page, /\/canteen\/revenues(\/[^/]+)?$/, () =>
        sheet.getByRole("button", { name: /^حفظ/ }).click(),
      );
      if (revenue.paperMinor !== 35_000 || revenue.coinsMinor !== 4_250) throw new Error(`saved ${revenue.paperMinor} and ${revenue.coinsMinor}`);
      await sheet.waitFor({ state: "detached" });

      const what = `عصائر ${Date.now() % 100_000}`;
      const figures = page.getByRole("region", { name: "أرقام الأسبوع" });
      const invoices = async () => Number(/عدد الفواتير: (\d+)/.exec(await figures.innerText())?.[1]);
      const before = await invoices();
      await page.getByRole("button", { name: "إضافة فاتورة" }).click();
      const bill = page.getByRole("dialog").first();
      await bill.getByLabel(/^المبلغ/).fill("120");
      await bill.getByLabel(/^ماذا اشتريت؟/).fill(what);
      await write(page, /\/canteen\/purchases$/, () => bill.getByRole("button", { name: "حفظ الفاتورة" }).click());
      await bill.waitFor({ state: "detached" });
      await figures.getByText(`عدد الفواتير: ${before + 1}`).waitFor();
      await page.getByRole("button", { name: `إلغاء فاتورة ${what}` }).click();
      const ask = page.getByRole("alertdialog");
      await ask.getByLabel(/سبب الإلغاء/).fill("فاتورة تجربة");
      await write(page, /\/canteen\/purchases\/[^/]+\/cancel$/, () => ask.getByRole("button", { name: "إلغاء الفاتورة" }).click());
      await ask.waitFor({ state: "detached" });
      await figures.getByText(`عدد الفواتير: ${before}`).waitFor();

      // Still there after a reload, and shown in the accounting overview.
      await open(page, stack, "/canteen");
      await page.getByRole("list", { name: "إيراد أيام الأسبوع" }).getByText("392.50").first().waitFor();
      await open(page, stack, "/accounting");
      await page.getByRole("heading", { name: "المقصف", exact: true }).waitFor();
      await page.locator("main").getByText("صافي المقصف").waitFor();
      say("a day's paper and coins are saved, an invoice is added and cancelled, the overview shows the canteen");
    },
  },
  {
    name: "canteen-report",
    run: async (page, stack, say) => {
      const figures = page.getByRole("region", { name: "أرقام الفترة" });
      const seen: string[] = [];
      for (const kind of ["day", "week", "month", "quarter", "year"]) {
        await open(page, stack, `/canteen?tab=report&p=${kind}`);
        const text = (await figures.first().innerText()).replace(/\s+/g, " ");
        for (const label of ["الورق", "الحديد", "إجمالي الإيراد", "المشتريات", "صافي الربح"])
          if (!text.includes(label)) throw new Error(`${kind}: no ${label} in ${text}`);
        // The day the step «canteen» recorded is a line of its week.
        if (kind === "week") await page.locator("main table tbody").first().getByText("392.50").first().waitFor();
        seen.push(kind);
      }
      await page.locator("main table tbody a").first().click();
      await page.waitForURL(/p=month/);
      await settled(page);
      await page.getByRole("button", { name: "تصدير وطباعة" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Excel" }).waitFor();
      say(`${seen.join(", ")}: paper, coins, revenue, purchases and profit; a month opens from the year`);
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
  {
    name: "users",
    run: async (page, stack, say) => {
      await open(page, stack, "/settings/users");
      const name = "ليلى تجربة";
      const email = `smoke.${Date.now()}@school.example`;
      const card = page.locator("main li").filter({ hasText: name });
      const shown = page.getByRole("dialog").locator("dd").last();

      await page.getByRole("button", { name: "مستخدم جديد" }).click();
      const sheet = page.getByRole("dialog").first();
      await sheet.getByLabel(/الاسم/).fill(name);
      await sheet.getByLabel(/البريد الإلكتروني/).fill(email);
      await sheet.getByRole("combobox", { name: /الدور/ }).click();
      await page.getByRole("option", { name: "المحاسب" }).click();
      // One branch: it is filled in, with no field for it.
      const everywhere = sheet.getByLabel("كل الفروع");
      if (await everywhere.count()) await everywhere.click();
      await write(page, /\/users$/, () => sheet.getByRole("button", { name: "حفظ" }).click());
      await page.getByRole("heading", { name: `تمت إضافة ${name}` }).waitFor();
      const first = (await shown.innerText()).trim();
      await page.getByRole("button", { name: "تم، سلّمتها" }).click();
      await card.waitFor();

      /** The new user, on their own computer. */
      const theirs = await page.context().browser()?.newContext({ locale: "ar" });
      if (!theirs) throw new Error("no browser");
      try {
        const p = await theirs.newPage();
        p.setDefaultTimeout(10_000);
        const signIn = async (password: string) => {
          await p.goto(`${stack.origin}/login`);
          await p.getByLabel(/البريد الإلكتروني/).fill(email);
          await p.getByLabel(/كلمة المرور/).fill(password);
          await p.getByRole("button", { name: "دخول" }).click();
        };
        const mustChoose = () => p.getByRole("heading", { name: "اختر كلمة مرور جديدة" }).waitFor();
        await signIn(first);
        await mustChoose();
        say("the new user signs in with the temporary password and must choose their own");

        await card.getByRole("button", { name: "كلمة مرور جديدة" }).click();
        await write(page, /\/reset-password$/, () =>
          page.getByRole("alertdialog").getByRole("button", { name: "إنشاء كلمة مرور جديدة" }).click(),
        );
        await page.getByRole("heading", { name: `كلمة مرور جديدة لـ${name}` }).waitFor();
        const second = (await shown.innerText()).trim();
        if (second === first) throw new Error("the new password is the old one");
        await page.getByRole("button", { name: "تم، سلّمتها" }).click();
        await signIn(second);
        await mustChoose();

        await card.getByRole("button", { name: "تعطيل" }).click();
        await write(page, /\/active$/, () =>
          page.getByRole("alertdialog").getByRole("button", { name: "تعطيل الحساب" }).click(),
        );
        await p.reload();
        await p.waitForURL(/\/login/);
        await signIn(second);
        await p.getByText(/معطّل/).first().waitFor();
        say("a new password replaces the first; disabling signs them out and keeps them out");
      } finally {
        await theirs.close();
      }
    },
  },
  ...(
    [
      ["month-collection", "/month-collection", true],
      ["receipts", "/payments", true],
      ["reports", "/reports", false],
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
