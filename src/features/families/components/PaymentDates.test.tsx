import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderUi } from "@/test/render";
import { PaymentDates } from "./PaymentDates";

const line = (dueDate: string) => ({
  dueDate,
  amountMinor: 100000,
  label: "دفعة",
});

const show = (dates: string[], paidMinor = 0) =>
  renderUi(
    <PaymentDates
      currency="SAR"
      lines={dates.map(line)}
      netMinor={100000 * dates.length}
      paidMinor={paidMinor}
      today="2026-12-20"
      canEdit={false}
      onChange={() => undefined}
    />,
  );

describe("PaymentDates status words", () => {
  it("a payment dated today reads «مستحقة اليوم», not «متأخرة»", () => {
    show(["2026-12-20", "2027-01-20"]);
    expect(screen.getByText("مستحقة اليوم")).toBeInTheDocument();
    expect(screen.queryByText("متأخرة")).not.toBeInTheDocument();
    expect(screen.getByText("قادمة")).toBeInTheDocument();
  });

  it("an earlier unpaid date is still «متأخرة»", () => {
    show(["2026-11-20", "2027-01-20"]);
    expect(screen.getByText("متأخرة")).toBeInTheDocument();
    expect(screen.queryByText("مستحقة اليوم")).not.toBeInTheDocument();
  });

  it("a paid date says «مدفوعة» whatever its date", () => {
    show(["2026-12-20"], 100000);
    expect(screen.queryByText("مستحقة اليوم")).not.toBeInTheDocument();
  });
});
