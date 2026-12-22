/**
 * `arabic_norm` (SQL: the name indexes, search and the duplicate checks) must
 * give the same text as `normalizeArabic` (the mock and the web app).
 */
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { normalizeArabic } from "@/shared/text";
import { createDb, type Db } from "../src/db";
import { createTestDb, type TestDb } from "./support/testDb";

const NAMES = [
  // hamzas, alef forms
  "أحمد إبراهيم آمنة ٱلله",
  "مؤمن رؤى لؤي",
  "رئيس سائد عائشة وائل",
  "سماء ضياء ء",
  // ta marbuta, alef maqsura, ya
  "فاطمة حمزة أسامة",
  "يحيى مصطفى ليلى علي يوسف",
  // tashkeel and tatweel
  "مُحَمَّدٌ عَبْدُ الرَّحْمٰنِ",
  "محـــــمد بِلَالْ",
  // decomposed hamza (NFKC composes it) and presentation forms
  "\u0627\u0654حمد \u0627\u0655ياد \u0627\u0653دم م\u0648\u0654يد ر\u064a\u0654ام",
  "ﻻمى ﷲ ﻓﺎﻃﻤﺔ",
  // digits: Arabic-Indic, Persian, Latin, full width
  "فصل ١٢٣ ٤٥٦٧٨٩٠",
  "۰۱۲۳۴۵۶۷۸۹ 0123456789 １２３",
  // spaces of every kind, direction marks
  "  سالم   عبدالله  ",
  "سالم\tعبدالله\nالزهراني",
  "سالم\u00a0عبدالله\u2003الزهراني\u3000بن",
  "سالم\u200f عبدالله\u200c",
  "\ufeffسالم\ufeffعبدالله",
  "سالم\u2028عبدالله\u2029أحمد\u1680علي",
  // Latin and mixed
  "Ahmed ALI Al-Zahrani",
  "عبدالله John Ｓmith",
  "",
  "   ",
];

describe("arabic_norm in SQL and normalizeArabic in the web app", () => {
  let t: TestDb;
  let db: Db;
  beforeAll(async () => {
    t = await createTestDb();
    db = createDb(t.app);
  });
  afterAll(async () => {
    await t.drop();
  });

  const inSql = async (value: string) =>
    (await sql<{ v: string }>`select arabic_norm(${value}) as v`.execute(db)).rows[0]!.v;

  it.each(NAMES)("%j", async (name) => {
    expect(await inSql(name)).toBe(normalizeArabic(name));
  });

  it("every Arabic code point gives the same result", async () => {
    const chars: string[] = [];
    const ranges = [
      [0x0600, 0x06ff],
      [0x0750, 0x077f],
      [0xfb50, 0xfdff],
      [0xfe70, 0xfefc],
    ] as const;
    for (const [from, to] of ranges)
      for (let c = from; c <= to; c++) chars.push(String.fromCodePoint(c));
    const rows = await sql<{ ch: string; v: string }>`
      select ch, arabic_norm('ا' || ch || 'ب') as v from unnest(${chars}::text[]) as ch`.execute(db);
    const differ = rows.rows
      .filter((r) => r.v !== normalizeArabic(`ا${r.ch}ب`))
      .map((r) => `U+${r.ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`);
    expect(differ).toEqual([]);
  });
});
