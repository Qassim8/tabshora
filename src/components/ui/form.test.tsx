import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { renderUi } from "@/test/render";
import {
  hasUnsavedChanges,
  runDiscardingChanges,
  useUnsavedChanges,
} from "@/stores/unsavedChanges";
import { Button } from "./button";
import { Form, FormRootError } from "./form";
import { FormField } from "./form-field";
import { Input } from "./input";

const Schema = z.object({ name: z.string().min(2, "اكتب الاسم") });
type Values = z.infer<typeof Schema>;

function NameForm({
  onSubmit,
}: {
  onSubmit: (v: Values) => void | Promise<void>;
}) {
  const form = useForm<Values>({
    resolver: zodResolver(Schema),
    defaultValues: { name: "" },
  });
  return (
    <Form form={form} onSubmit={onSubmit}>
      <FormField
        control={form.control}
        name="name"
        label="الاسم"
        required
        render={({ field, a11y }) => <Input {...field} {...a11y} />}
      />
      <FormRootError />
      {/* A plain button: SubmitButton also needs the year context. */}
      <Button type="submit">حفظ</Button>
    </Form>
  );
}

beforeEach(() => {
  useUnsavedChanges.setState({ dirty: new Set(), pending: null });
});

describe("<Form>", () => {
  it("shows the field error, linked to the input", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderUi(<NameForm onSubmit={onSubmit} />);
    await user.click(screen.getByRole("button", { name: "حفظ" }));
    const input = screen.getByRole("textbox", { name: /الاسم/ });
    await waitFor(() => expect(input).toHaveAttribute("aria-invalid", "true"));
    expect(input).toHaveAccessibleDescription("اكتب الاسم");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("submits once while a save is running", async () => {
    const user = userEvent.setup();
    let finish = () => undefined as void;
    const onSubmit = vi.fn(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    renderUi(<NameForm onSubmit={onSubmit} />);
    await user.type(screen.getByRole("textbox", { name: /الاسم/ }), "سارة");
    const save = screen.getByRole("button", { name: "حفظ" });
    await user.click(save);
    await user.click(save);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    finish();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  });

  it("shows a server rejection as the form error", async () => {
    const user = userEvent.setup();
    renderUi(
      <NameForm
        onSubmit={() => Promise.reject(new Error("رفض الخادم الحفظ"))}
      />,
    );
    await user.type(screen.getByRole("textbox", { name: /الاسم/ }), "سارة");
    await user.click(screen.getByRole("button", { name: "حفظ" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "رفض الخادم الحفظ",
    );
  });
});

describe("unsaved changes guard", () => {
  it("marks the form dirty while edited and clears on unmount", async () => {
    const user = userEvent.setup();
    const { unmount } = renderUi(<NameForm onSubmit={() => undefined} />);
    expect(hasUnsavedChanges()).toBe(false);
    await user.type(screen.getByRole("textbox", { name: /الاسم/ }), "س");
    await waitFor(() => expect(hasUnsavedChanges()).toBe(true));
    unmount();
    expect(hasUnsavedChanges()).toBe(false);
  });

  it("runs a context switch at once when nothing is dirty", () => {
    const action = vi.fn();
    runDiscardingChanges(action);
    expect(action).toHaveBeenCalledTimes(1);
    expect(useUnsavedChanges.getState().pending).toBeNull();
  });

  it("holds the switch until the user confirms", () => {
    const action = vi.fn();
    useUnsavedChanges.getState().setDirty("form-1", true);
    runDiscardingChanges(action);
    expect(action).not.toHaveBeenCalled();

    useUnsavedChanges.getState().dismiss();
    expect(action).not.toHaveBeenCalled();

    runDiscardingChanges(action);
    useUnsavedChanges.getState().confirm();
    expect(action).toHaveBeenCalledTimes(1);
  });
});
