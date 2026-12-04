import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderUi } from "@/test/render";
import { ConfirmDialog } from "./confirm-dialog";

describe("<ConfirmDialog>", () => {
  it("keeps confirm disabled until a reason is written", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    renderUi(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="إلغاء السند؟"
        confirmLabel="إلغاء السند"
        tone="destructive"
        requireReason
        reasonLabel="سبب الإلغاء"
        onConfirm={onConfirm}
      />,
    );

    const confirm = screen.getByRole("button", { name: "إلغاء السند" });
    expect(confirm).toBeDisabled();

    const reason = screen.getByRole("textbox", { name: /سبب الإلغاء/ });
    await user.type(reason, "  خ ");
    expect(confirm).toBeDisabled(); // under the minimum after trimming

    await user.clear(reason);
    await user.type(reason, "  مبلغ خاطئ  ");
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    expect(onConfirm).toHaveBeenCalledWith("مبلغ خاطئ");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("passes null when no reason is required", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    renderUi(
      <ConfirmDialog
        open
        onOpenChange={() => undefined}
        title="اعتماد السند؟"
        confirmLabel="اعتماد"
        onConfirm={onConfirm}
      />,
    );
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "اعتماد" }));
    expect(onConfirm).toHaveBeenCalledWith(null);
  });

  it("stays open when an async confirm fails", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const onConfirm = vi.fn(() => Promise.reject(new Error("rejected")));
    renderUi(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="إقفال الصندوق؟"
        confirmLabel="إقفال"
        onConfirm={onConfirm}
      />,
    );
    const confirm = screen.getByRole("button", { name: "إقفال" });
    await user.click(confirm);
    await waitFor(() => expect(confirm).toBeEnabled());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });
});
