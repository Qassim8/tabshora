/**
 * The cash day and the expenses over HTTP (docs/server/02-api.md §7.9). Every
 * answer is parsed with the shared schema, and each money write sends the
 * form's key as its Idempotency-Key.
 */
import { z } from "zod";
import {
  AccountingOverview,
  CashboxWithBalance,
  CashDayClosing,
  CashDayClosingItem,
  CashDayView,
  CashMovement,
  CashOverviewItem,
  Expense,
  ExpenseCategory,
  ExpenseCategoryList,
  ExpenseListResult,
  JournalPage,
  paginated,
} from "@/shared/schemas";
import type { CashRepository } from "../contracts";
import { keyedWriter, type Requester } from "./request";

export const httpCash = (request: Requester): CashRepository => {
  const write = keyedWriter(request);
  return {
    listCashboxes: async ({ branchId }) => z.array(CashboxWithBalance).parse(await request("/v1/cashboxes", { query: { branchId } })),
    listMovements: async ({ cashboxId, ...query }) =>
      paginated(CashMovement).parse(await request(`/v1/cashboxes/${cashboxId}/movements`, { query })),
    listExpenses: async (p) => ExpenseListResult.parse(await request("/v1/expenses", { query: { ...p } })),
    journal: async (p) => JournalPage.parse(await request("/v1/journal", { query: { ...p } })),
    accountingOverview: async (p) =>
      AccountingOverview.parse(await request("/v1/accounting/overview", { query: { ...p } })),
    overview: async ({ branchId }) => z.array(CashOverviewItem).parse(await request("/v1/cash/overview", { query: { branchId } })),
    getDay: async ({ cashboxId, date }) => CashDayView.parse(await request(`/v1/cashboxes/${cashboxId}/day`, { query: { date } })),
    listClosings: async ({ cashboxId, ...query }) =>
      paginated(CashDayClosingItem).parse(await request(`/v1/cashboxes/${cashboxId}/closings`, { query })),
    listExpenseCategories: async () => ExpenseCategoryList.parse(await request("/v1/expense-categories")),
    createExpenseCategory: async (input) =>
      ExpenseCategory.parse(await request("/v1/expense-categories", { method: "POST", body: input })),
    setExpenseCategoryActive: async (id, active) =>
      ExpenseCategory.parse(await request(`/v1/expense-categories/${id}/active`, { method: "POST", body: { active } })),
    deleteExpenseCategory: (id) => request(`/v1/expense-categories/${id}`, { method: "DELETE" }),
    createExpense: async (input, key) => Expense.parse(await write("POST", "/v1/expenses", key, input)),
    updateExpense: async (id, input, key) => Expense.parse(await write("PUT", `/v1/expenses/${id}`, key, input)),
    cancelExpense: async (id, input, key) => Expense.parse(await write("POST", `/v1/expenses/${id}/cancel`, key, input)),
    closeDay: async (input, key) => CashDayClosing.parse(await write("POST", "/v1/cash-closings", key, input)),
    reopenDay: async (id, input, key) => CashDayClosing.parse(await write("POST", `/v1/cash-closings/${id}/reopen`, key, input)),
  };
};
