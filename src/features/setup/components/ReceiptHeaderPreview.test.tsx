import { beforeEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import {
  ReceiptHeaderPreview,
  type ReceiptHeaderData,
} from "./ReceiptHeaderPreview";

beforeEach(() => {
  const seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
  useAppContext.setState({ currentUserId: seed.users.owner });
});

const data: ReceiptHeaderData = {
  name: "مدرسة الأمل",
  logoAttachmentId: null,
  address: "الرياض، حي النخيل",
  phone: "+966112345678",
  taxNumber: "300123456700003",
  commercialRegister: null,
  receiptFooter: "شكراً لثقتكم بنا",
};

const show = (d: ReceiptHeaderData) =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <ReceiptHeaderPreview data={d} />
      </UiProviders>
    </QueryClientProvider>,
  );

describe("<ReceiptHeaderPreview>", () => {
  it("shows name, address, phone, tax number and footer on A4", () => {
    show(data);
    const a4 = screen.getByTestId("receipt-a4");
    expect(within(a4).getByText("مدرسة الأمل")).toBeInTheDocument();
    expect(within(a4).getByText("الرياض، حي النخيل")).toBeInTheDocument();
    expect(within(a4).getByText("300123456700003")).toBeInTheDocument();
    expect((a4.textContent ?? "").replace(/\D/g, "")).toContain("112345678");
    expect(within(a4).getByText("شكراً لثقتكم بنا")).toBeInTheDocument();
  });

  it("switches to the 80 mm thermal layout", async () => {
    const user = userEvent.setup();
    show(data);
    expect(screen.queryByTestId("receipt-thermal")).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /حراري 80 مم/ }));
    const thermal = screen.getByTestId("receipt-thermal");
    expect(within(thermal).getByText("مدرسة الأمل")).toBeInTheDocument();
    expect(within(thermal).getByText(/الرقم الضريبي/)).toBeInTheDocument();
  });

  it("leaves out what is empty and falls back to a placeholder name", () => {
    show({
      ...data,
      name: "  ",
      address: null,
      phone: null,
      taxNumber: null,
      receiptFooter: null,
    });
    const a4 = screen.getByTestId("receipt-a4");
    expect(within(a4).getByText("اسم المدرسة")).toBeInTheDocument();
    expect(within(a4).queryByText(/الرقم الضريبي/)).not.toBeInTheDocument();
    expect(within(a4).queryByText(/الهاتف/)).not.toBeInTheDocument();
  });
});
