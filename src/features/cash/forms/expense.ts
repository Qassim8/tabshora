import { z } from "zod";
import {
  ExpenseMethod,
  IsoDate,
  type CreateExpenseInput,
  type Expense,
} from "@/shared/schemas";

/** «نقداً من الصندوق» / «تحويل أو بنك»: only cash leaves the drawer. */
export const expenseMethodLabels: Record<ExpenseMethod, string> = {
  cash: "نقداً من الصندوق",
  bank_transfer: "تحويل أو بنك",
};

export const ExpenseValues = z.object({
  categoryId: z.string(),
  amountMinor: z.int().nullable(),
  description: z.string(),
  method: ExpenseMethod,
  date: IsoDate,
});
export type ExpenseValues = z.infer<typeof ExpenseValues>;

/** Messages say what to do (DEC-028). */
export const expenseSchema = (today: IsoDate) =>
  ExpenseValues.superRefine((v, ctx) => {
    if (!v.categoryId)
      ctx.addIssue({
        code: "custom",
        path: ["categoryId"],
        message: "اختر التصنيف",
      });
    if (v.amountMinor === null || v.amountMinor <= 0)
      ctx.addIssue({
        code: "custom",
        path: ["amountMinor"],
        message: "اكتب مبلغ المصروف",
      });
    if (v.description.trim().length < 3)
      ctx.addIssue({
        code: "custom",
        path: ["description"],
        message: "اكتب وصفاً من 3 أحرف فأكثر",
      });
    if (v.date > today)
      ctx.addIssue({
        code: "custom",
        path: ["date"],
        message: "لا يُختار تاريخ بعد اليوم",
      });
  });

export const emptyExpense = (today: IsoDate): ExpenseValues => ({
  categoryId: "",
  amountMinor: null,
  description: "",
  method: "cash",
  date: today,
});

export const expenseValuesOf = (e: Expense): ExpenseValues => ({
  categoryId: e.categoryId,
  amountMinor: e.amountMinor,
  description: e.description,
  method: e.method,
  date: e.date,
});

export const toExpenseInput = (
  v: ExpenseValues,
  cashboxId: string,
): CreateExpenseInput => ({
  cashboxId,
  categoryId: v.categoryId,
  amountMinor: v.amountMinor ?? 0,
  description: v.description.trim(),
  method: v.method,
  date: v.date,
});
