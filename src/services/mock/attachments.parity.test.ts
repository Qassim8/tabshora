/**
 * Attachments (a student's photo, the school logo): who may upload, who may
 * read, and whose file a student may carry. Runs on the mock and on the real
 * server; what only a server can show (the bytes, the signed link, the disk)
 * is in server/test/attachments-server.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Id, Student, UploadAttachmentInput } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { splitFullName } from "@/shared/names";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets, type Parity } from "@/test/parity";

/** The smallest bytes each type starts with. */
const PNG = "data:image/png;base64,iVBORw0KGgo=";
const JPEG = "data:image/jpeg;base64,/9j/2Q==";

const codeOf = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(AppError);
  return (e as AppError).code;
};

describe.each(parityTargets)("attachments (%s)", (_kind, make) => {
  let h: Parity;
  const svc = () => h.services;
  const db = () => h.seed.db;
  beforeEach(async () => {
    h = await make();
    await h.as("owner");
  });
  afterEach(() => h.close());

  const upload = (over: Partial<UploadAttachmentInput> = {}) =>
    svc().attachments.upload({ fileName: "p.jpg", mimeType: "image/jpeg", dataUrl: JPEG, ...over });
  /** An active student of this branch without a photo. */
  const studentIn = (branchId: Id): Student => {
    const s = db().students.find(
      (x) =>
        x.photoAttachmentId === null &&
        db().enrollments.some((e) => e.studentId === x.id && e.status === "active" && e.branchId === branchId),
    );
    if (!s) throw new Error("no student");
    return s;
  };
  const photoOf = async (studentId: Id) =>
    (await h.probe.rows<Student>("students", { id: studentId }))[0]?.photoAttachmentId;

  it("the uploader reads an unattached file; to anyone else it does not exist", async () => {
    const { id } = await upload();
    const got = await svc().attachments.get(id);
    expect(got).toMatchObject({ id, mimeType: "image/jpeg" });
    expect(got.url).not.toBe("");
    await h.as("studentAffairs");
    expect(await codeOf(svc().attachments.get(id))).toBe("not_found");
  });

  it("an unknown id is not found", async () => {
    expect(await codeOf(svc().attachments.get(crypto.randomUUID()))).toBe("not_found");
  });

  it("rejects other types, a declared type that is not the file's, empty and oversized files", async () => {
    expect(await codeOf(upload({ mimeType: "image/gif" as "image/jpeg", dataUrl: "data:image/gif;base64,R0lGODlh" }))).toBe("validation");
    expect(await codeOf(upload({ mimeType: "image/png" }))).toBe("validation");
    expect(await codeOf(upload({ dataUrl: "data:image/jpeg;base64," }))).toBe("validation");
    expect(await codeOf(upload({ dataUrl: `data:image/jpeg;base64,/9j/${"A".repeat(1_340_000)}` }))).toBe("validation");
  });

  it("is refused for users who cannot touch students, the school or payments", async () => {
    await h.as("teacher");
    expect(await codeOf(upload())).toBe("forbidden");
  });

  it("once attached, the photo is visible to whoever sees the student, and only to them", async () => {
    const { branches } = h.seed.scenarios;
    const mine = studentIn(branches.riyadh);
    const other = studentIn(branches.jeddah);
    const a = (await upload()).id;
    const b = (await upload({ mimeType: "image/png", dataUrl: PNG })).id;
    await svc().students.update(mine.id, { photoAttachmentId: a });
    await svc().students.update(other.id, { photoAttachmentId: b });
    expect(await photoOf(mine.id)).toBe(a);

    await h.as("branchManager"); // Riyadh only
    expect((await svc().attachments.get(a)).id).toBe(a);
    expect(await codeOf(svc().attachments.get(b))).toBe("not_found");
  });

  it("a student carries only a file the user uploaded, or the one already on them", async () => {
    const mine = studentIn(h.seed.scenarios.branches.jeddah); // the student-affairs user's branch
    const theirs = (await upload()).id; // the owner's upload
    await h.as("studentAffairs");
    expect(await codeOf(svc().students.update(mine.id, { photoAttachmentId: theirs }))).toBe("not_found");
    expect(await codeOf(svc().students.update(mine.id, { photoAttachmentId: crypto.randomUUID() }))).toBe("not_found");
    expect(await photoOf(mine.id)).toBeNull();

    const own = (await upload()).id;
    await svc().students.update(mine.id, { photoAttachmentId: own });
    await h.as("owner");
    // Saving the profile again with the same photo, by someone who did not upload it.
    await svc().students.update(mine.id, { photoAttachmentId: own, notes: "ملاحظة" });
    expect(await photoOf(mine.id)).toBe(own);
    await svc().students.update(mine.id, { photoAttachmentId: null });
    expect(await photoOf(mine.id)).toBeNull();
  });

  it("the picture of a transfer is for whoever sees its receipt, and who attached it", async () => {
    const charge = db().charges.find((c) => c.familyAccountId === h.seed.scenarios.families.threeKids && c.lifecycle === "active")!;
    const box = db().cashboxes.find((b) => b.branchId === charge.branchId && b.currency === charge.currency)!;
    await h.as("financeAffairs");
    const { id } = await upload();
    const pay = (attachmentId: Id) =>
      svc().finance.createPayment({
        idempotencyKey: crypto.randomUUID(), familyAccountId: charge.familyAccountId, cashboxId: box.id, currency: box.currency,
        receivedOn: SEED_TODAY, notes: null, totalMinor: 1000, approve: true,
        lines: [{ method: "bank_transfer", currency: box.currency, amountMinor: 1000, reference: "TRX-1", attachmentId }],
      });
    await h.as("accountant");
    expect(await codeOf(pay(id))).toBe("validation"); // someone else's file
    await h.as("financeAffairs");
    await pay(id);
    expect((await svc().attachments.get(id)).id).toBe(id);
    await h.as("accountant");
    expect((await svc().attachments.get(id)).id).toBe(id);
    await h.as("teacher");
    expect(await codeOf(svc().attachments.get(id))).toBe("forbidden");
  });

  it("the picture of a transfer in another branch does not exist for a branch's manager", async () => {
    const { riyadh, jeddah } = h.seed.scenarios.branches;
    const notices: Id[] = [];
    // Any payer will do, whatever they still owe.
    await h.arrange.financePolicy({ refundPolicy: "family_credit" });
    for (const branch of [riyadh, jeddah]) {
      const box = db().cashboxes.find((b) => b.branchId === branch)!;
      const charge = db().charges.find((c) => c.branchId === branch && c.currency === box.currency && c.lifecycle === "active")!;
      const { id } = await upload();
      notices.push(id);
      await svc().finance.createPayment({
        idempotencyKey: crypto.randomUUID(), familyAccountId: charge.familyAccountId, cashboxId: box.id, currency: box.currency,
        receivedOn: SEED_TODAY, notes: null, totalMinor: 100, approve: false,
        lines: [{ method: "bank_transfer", currency: box.currency, amountMinor: 100, reference: "TRX-2", attachmentId: id }],
      });
    }
    const [mine, theirs] = notices as [Id, Id];
    await h.as("branchManager"); // Riyadh only
    expect((await svc().attachments.get(mine)).id).toBe(mine);
    expect(await codeOf(svc().attachments.get(theirs))).toBe("not_found");
  });

  it("an earlier logo stays readable once a receipt was printed with it", async () => {
    const [printed, unused] = [(await upload()).id, (await upload()).id];
    const setLogo = async (logoAttachmentId: Id) => {
      const row = (await h.probe.rows<{ id: Id }>("school"))[0];
      if (!row) throw new Error("no school");
      await h.arrange.update("school", row.id, { logoAttachmentId });
    };
    await setLogo(unused);
    await setLogo(printed);
    const charge = db().charges.find((c) => c.familyAccountId === h.seed.scenarios.families.threeKids && c.lifecycle === "active")!;
    const box = db().cashboxes.find((b) => b.branchId === charge.branchId && b.currency === charge.currency)!;
    await svc().finance.createPayment({
      idempotencyKey: crypto.randomUUID(), familyAccountId: charge.familyAccountId, cashboxId: box.id, currency: box.currency,
      receivedOn: SEED_TODAY, notes: null, totalMinor: 1000, approve: true,
      lines: [{ method: "cash", currency: box.currency, amountMinor: 1000, reference: null }],
    });
    await setLogo((await upload()).id);
    await h.as("financeAffairs");
    expect((await svc().attachments.get(printed)).id).toBe(printed);
    expect(await codeOf(svc().attachments.get(unused))).toBe("not_found");
  });

  it("registers a child with the photo just uploaded, and refuses another user's file", async () => {
    const theirs = (await upload()).id;
    await h.as("studentAffairs");
    const section = db().sections.find(
      (s) =>
        s.branchId === h.seed.scenarios.branches.jeddah &&
        s.academicYearId === h.seed.scenarios.currentYear &&
        s.archivedAt === null &&
        s.gender !== "boys",
    )!;
    const register = (photoAttachmentId: Id) =>
      svc().students.registerFamily({
        idempotencyKey: crypto.randomUUID(),
        guardian: {
          mode: "new",
          confirmDuplicatePhone: false,
          data: { fullName: "محمد سعد الحربي", phone: "0509990001", altPhone: null, email: null, address: null, preferredContact: "whatsapp" },
        },
        relation: "father",
        children: [
          {
            student: { ...splitFullName("ليان محمد الحربي"), gender: "female", birthDate: "2020-03-14", phone: null, photoAttachmentId, notes: null },
            placement: { academicYearId: h.seed.scenarios.currentYear, sectionId: section.id, startDate: SEED_TODAY },
            sensitive: null,
            identity: null,
            confirmDuplicateStudent: false,
          },
        ],
        fees: null,
      });
    const students = (await h.probe.rows("students")).length;
    expect(await codeOf(register(theirs))).toBe("not_found");
    expect(await h.probe.rows("students")).toHaveLength(students);

    const own = (await upload()).id;
    const made = await register(own);
    expect(await photoOf(made.students[0]!.id)).toBe(own);
  });
});
