import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CurrencyCode } from "@/shared/schemas";
import { renderUi } from "@/test/render";
import { MoneyInput } from "./money-input";

function Harness({
  currency,
  initial = null,
  onValue,
}: {
  currency: CurrencyCode;
  initial?: number | null;
  onValue: (v: number | null) => void;
}) {
  const [value, setValue] = useState<number | null>(initial);
  return (
    <MoneyInput
      aria-label="المبلغ"
      currency={currency}
      value={value}
      onChange={(v) => {
        setValue(v);
        onValue(v);
      }}
    />
  );
}

const setup = (currency: CurrencyCode, initial: number | null = null) => {
  const onValue = vi.fn();
  renderUi(<Harness currency={currency} initial={initial} onValue={onValue} />);
  return { onValue, input: screen.getByRole("textbox", { name: "المبلغ" }) };
};

describe("<MoneyInput>", () => {
  it("turns major units into integer minor units", async () => {
    const user = userEvent.setup();
    const { onValue, input } = setup("SAR");
    await user.type(input, "1234.5");
    expect(onValue).toHaveBeenLastCalledWith(123450);
    expect(input).toHaveValue("1234.5");
  });

  it("rejects a decimal beyond the currency's places", async () => {
    const user = userEvent.setup();
    const { onValue, input } = setup("SAR");
    await user.type(input, "10.999");
    expect(input).toHaveValue("10.99");
    expect(onValue).toHaveBeenLastCalledWith(1099);
  });

  it("follows each currency's decimals (KWD 3, JPY 0)", async () => {
    const user = userEvent.setup();
    const kwd = setup("KWD");
    await user.type(kwd.input, "1.2345");
    expect(kwd.input).toHaveValue("1.234");
    expect(kwd.onValue).toHaveBeenLastCalledWith(1234);
  });

  it("accepts no decimal point for zero-decimal currencies", async () => {
    const user = userEvent.setup();
    const jpy = setup("JPY");
    await user.type(jpy.input, "12.5");
    expect(jpy.input).toHaveValue("125");
    expect(jpy.onValue).toHaveBeenLastCalledWith(125);
  });

  it("accepts Arabic-Indic digits and the Arabic decimal separator", async () => {
    const user = userEvent.setup();
    const { onValue, input } = setup("SAR");
    await user.type(input, "١٢٫٥");
    expect(input).toHaveValue("12.5");
    expect(onValue).toHaveBeenLastCalledWith(1250);
  });

  it("ignores letters and signs, and clears to null", async () => {
    const user = userEvent.setup();
    const { onValue, input } = setup("SAR", 500);
    expect(input).toHaveValue("5.00");
    await user.type(input, "a-");
    expect(input).toHaveValue("5.00");
    await user.clear(input);
    expect(onValue).toHaveBeenLastCalledWith(null);
  });

  it("shows the canonical amount after editing", async () => {
    const user = userEvent.setup();
    const { input } = setup("SAR");
    await user.type(input, "7.5");
    await user.tab();
    expect(input).toHaveValue("7.50");
  });
});
