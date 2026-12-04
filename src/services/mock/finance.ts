import type {
  CashMovement,
  Id,
  PaymentListItem,
  StudentAccount,
} from "@/shared/schemas";
import { forbidden, notFound } from "@/shared/errors";
import { allows, can } from "@/shared/permissions";
import { matchesSearch } from "@/shared/text";
import {
  balanceOfCharge,
  deriveChargeStatus,
  studentAccountSummary,
} from "@/shared/finance";
import { money } from "@/shared/money";
import {
  approvePayment,
  cancelPayment,
  createPayment,
} from "@/mocks/ops/payments";
import { addChargeAdjustment, cancelCharge } from "@/mocks/ops/charges";
import { activeEnrollment, effectiveAllocations } from "@/mocks/ops/queries";
import type { CashRepository, FinanceRepository } from "../contracts";
import { byText, page, type Kernel } from "./kernel";

export function mockFinance(k: Kernel): FinanceRepository {
  const paymentOrThrow = (id: Id) => {
    const p = k.db().payments.find((x) => x.id === id);
    if (!p) throw notFound("السند");
    return p;
  };

  const chargeOrThrow = (id: Id) => {
    const c = k.db().studentCharges.find((x) => x.id === id);
    if (!c) throw notFound("القسط");
    return c;
  };

  return {
    getStudentAccount: (studentId) =>
      k.run((): StudentAccount => {
        const db = k.db();
        const student = db.students.find((s) => s.id === studentId);
        if (!student) throw notFound("الطالب");
        const { grants } = k.actor();
        const enrollments = db.enrollments.filter(
          (e) => e.studentId === studentId,
        );
        const allowed = enrollments.some(
          (e) =>
            can(grants, "view", "fees", { branchId: e.branchId }) ||
            can(grants, "view", "payments", { branchId: e.branchId }),
        );
        if (!allowed) throw forbidden();

        // The student's current branch decides what "today" is.
        const current =
          activeEnrollment(db, studentId) ??
          [...enrollments].sort((a, b) =>
            b.startDate.localeCompare(a.startDate),
          )[0];
        const asOf = k.today(current?.branchId ?? null);
        const charges = db.studentCharges.filter(
          (c) => c.studentId === studentId,
        );
        const ids = new Set(charges.map((c) => c.id));
        const adjustments = db.chargeAdjustments.filter((a) =>
          ids.has(a.chargeId),
        );
        const allocations = effectiveAllocations(db).filter((a) =>
          ids.has(a.chargeId),
        );
        const payments = db.payments.filter((p) => p.studentId === studentId);
        return {
          studentId,
          asOf,
          summaries: studentAccountSummary(
            charges,
            adjustments,
            allocations,
            asOf,
          ),
          charges: [...charges]
            .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
            .map((charge) => ({
              charge,
              adjustments: adjustments.filter((a) => a.chargeId === charge.id),
              status: deriveChargeStatus(
                charge,
                adjustments,
                allocations,
                asOf,
              ),
              balance: balanceOfCharge(charge, adjustments, allocations),
            })),
          payments: payments
            .sort((a, b) => b.receivedOn.localeCompare(a.receivedOn))
            .map((payment) => ({
              payment,
              lines: db.paymentLines.filter((l) => l.paymentId === payment.id),
              allocations: db.paymentAllocations.filter(
                (a) => a.paymentId === payment.id,
              ),
            })),
        };
      }),

    listPayments: (params) =>
      k.run(() => {
        const f = k.access("view", "payments");
        const db = k.db();
        const rows: PaymentListItem[] = db.payments
          .filter(
            (p) =>
              allows(f, { branchId: p.branchId }) &&
              (params.branchId === null || p.branchId === params.branchId) &&
              (!params.status || p.status === params.status) &&
              (!params.studentId || p.studentId === params.studentId) &&
              (!params.from || p.receivedOn >= params.from) &&
              (!params.to || p.receivedOn <= params.to),
          )
          .map((p) => {
            const st = db.students.find((s) => s.id === p.studentId);
            const total = db.paymentLines
              .filter((l) => l.paymentId === p.id)
              .reduce((s, l) => s + l.amountMinor, 0);
            return {
              ...p,
              studentName: st?.fullName ?? "",
              studentNumber: st?.studentNumber ?? "",
              total: money(total, p.currency),
            };
          })
          .filter((p) =>
            matchesSearch(
              params.search ?? "",
              p.studentName,
              p.studentNumber,
              p.number,
            ),
          );
        return page(
          rows,
          { sortBy: "receivedOn", sortDir: "desc", ...params },
          {
            receivedOn: byText((p) => p.receivedOn + p.createdAt),
            number: byText((p) => p.number),
          },
        );
      }),

    createPayment: (input) =>
      k.run(() => {
        const enr = activeEnrollment(k.db(), input.studentId);
        if (!enr) throw notFound("تسجيل الطالب");
        k.require("create", "payments", { branchId: enr.branchId });
        if (input.approve)
          k.require("approve", "payments", { branchId: enr.branchId });
        return createPayment(k.opContext(enr.branchId), input);
      }),

    approvePayment: (id) =>
      k.run(() => {
        const { branchId } = paymentOrThrow(id);
        k.require("approve", "payments", { branchId });
        return approvePayment(k.opContext(branchId), id);
      }),

    cancelPayment: (id, input) =>
      k.run(() => {
        const { branchId } = paymentOrThrow(id);
        k.require("cancel", "payments", { branchId });
        return cancelPayment(k.opContext(branchId), id, input);
      }),

    addChargeAdjustment: (input) =>
      k.run(() => {
        const { branchId } = chargeOrThrow(input.chargeId);
        k.require("update", "fees", { branchId });
        return addChargeAdjustment(k.opContext(branchId), input);
      }),

    cancelCharge: (id, input) =>
      k.run(() => {
        const { branchId } = chargeOrThrow(id);
        k.require("cancel", "fees", { branchId });
        return cancelCharge(k.opContext(branchId), id, input);
      }),
  };
}

export function mockCash(k: Kernel): CashRepository {
  const signed = (m: CashMovement) =>
    m.direction === "in" ? m.amountMinor : -m.amountMinor;

  return {
    listCashboxes: ({ branchId }) =>
      k.run(() => {
        const f = k.access("view", "cashboxes");
        const db = k.db();
        return db.cashboxes
          .filter(
            (c) =>
              c.archivedAt === null &&
              allows(f, { branchId: c.branchId }) &&
              (branchId === null || c.branchId === branchId),
          )
          .map((c) => ({
            ...c,
            balance: money(
              db.cashMovements
                .filter((m) => m.cashboxId === c.id)
                .reduce((s, m) => s + signed(m), 0),
              c.currency,
            ),
          }));
      }),

    listMovements: (params) =>
      k.run(() => {
        const db = k.db();
        const box = db.cashboxes.find((c) => c.id === params.cashboxId);
        if (!box) throw notFound("الصندوق");
        k.require("view", "cashboxes", { branchId: box.branchId });
        const rows = db.cashMovements.filter(
          (m) =>
            m.cashboxId === box.id &&
            (!params.from || m.occurredOn >= params.from) &&
            (!params.to || m.occurredOn <= params.to),
        );
        return page(
          rows,
          { sortBy: "occurredOn", sortDir: "desc", ...params },
          {
            occurredOn: byText((m) => m.occurredOn + m.createdAt),
          },
        );
      }),

    listExpenses: (params) =>
      k.run(() => {
        const f = k.access("view", "expenses");
        const rows = k
          .db()
          .expenses.filter(
            (e) =>
              allows(f, { branchId: e.branchId }) &&
              (params.branchId === null || e.branchId === params.branchId) &&
              (!params.categoryId || e.categoryId === params.categoryId) &&
              (!params.from || e.date >= params.from) &&
              (!params.to || e.date <= params.to) &&
              matchesSearch(params.search ?? "", e.description, e.payee),
          );
        return page(
          rows,
          { sortBy: "date", sortDir: "desc", ...params },
          {
            date: byText((e) => e.date),
          },
        );
      }),
  };
}
