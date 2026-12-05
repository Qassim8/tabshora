import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useForm } from "react-hook-form";
import { renderUi } from "@/test/render";
import { useUnsavedChanges } from "@/stores/unsavedChanges";
import { Button } from "./button";
import { Form } from "./form";
import { FormField } from "./form-field";
import { Input } from "./input";
import { SheetPanel, useRequestSheetClose } from "./sheet";

type Values = { name: string };

function NameForm() {
  const form = useForm<Values>({ defaultValues: { name: "" } });
  const requestClose = useRequestSheetClose();
  return (
    <Form form={form} onSubmit={() => undefined}>
      <FormField
        control={form.control}
        name="name"
        label="الاسم"
        render={({ field, a11y }) => <Input {...field} {...a11y} />}
      />
      <Button type="button" onClick={requestClose}>
        إلغاء
      </Button>
    </Form>
  );
}

const setup = () => {
  const onOpenChange = vi.fn();
  renderUi(
    <SheetPanel open onOpenChange={onOpenChange} title="طالب جديد">
      <NameForm />
    </SheetPanel>,
  );
  return { onOpenChange, user: userEvent.setup() };
};

beforeEach(() => {
  useUnsavedChanges.setState({ dirty: new Set(), pending: null });
});

describe("<SheetPanel> with unsaved edits", () => {
  it("closes at once when the form is untouched", async () => {
    const { onOpenChange, user } = setup();
    await user.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByText("تجاهل التعديلات؟")).not.toBeInTheDocument();
  });

  it("asks before closing with Esc, and keeps the panel on 'continue'", async () => {
    const { onOpenChange, user } = setup();
    await user.type(screen.getByRole("textbox", { name: /الاسم/ }), "سارة");
    await waitFor(() =>
      expect(useUnsavedChanges.getState().dirty.size).toBeGreaterThan(0),
    );
    await user.keyboard("{Escape}");
    expect(await screen.findByText("تجاهل التعديلات؟")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "متابعة التعديل" }));
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: /الاسم/ })).toHaveValue("سارة");
  });

  it("asks from the close button and the cancel button, closes on confirm", async () => {
    const { onOpenChange, user } = setup();
    await user.type(screen.getByRole("textbox", { name: /الاسم/ }), "س");
    await user.click(screen.getByRole("button", { name: "إلغاء" }));
    expect(await screen.findByText("تجاهل التعديلات؟")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "تجاهل التعديلات" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("asks when the X button is used", async () => {
    const { onOpenChange, user } = setup();
    await user.type(screen.getByRole("textbox", { name: /الاسم/ }), "س");
    await user.click(screen.getByRole("button", { name: /إغلاق/ }));
    expect(await screen.findByText("تجاهل التعديلات؟")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
