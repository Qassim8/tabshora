import { beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode, useState } from "react";
import { act, screen, waitFor } from "@testing-library/react";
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

describe("SheetPanel replacing another panel", () => {
  function Skeleton() {
    return (
      <SheetPanel open onOpenChange={() => undefined} title="تحميل">
        <p>هيكل</p>
      </SheetPanel>
    );
  }
  function Ready() {
    return (
      <SheetPanel open onOpenChange={() => undefined} title="جاهز">
        <p>محتوى</p>
      </SheetPanel>
    );
  }
  // Two component types in one place, as «loading» and «loaded» screens do.
  const Loader = ({ loaded }: { loaded: boolean }) =>
    loaded ? <Ready /> : <Skeleton />;
  const slides = () =>
    document.querySelector('[data-slot="sheet-content"]')?.getAttribute("data-resumed");

  it("slides in once: the replacement appears already in place", async () => {
    function Host() {
      const [loaded, setLoaded] = useState(false);
      return (
        <>
          <button onClick={() => setLoaded(true)}>تم التحميل</button>
          <Loader loaded={loaded} />
        </>
      );
    }
    renderUi(<Host />);
    expect(slides()).toBe("false");
    act(() => screen.getByText("تم التحميل").click());
    expect(await screen.findByText("محتوى")).toBeInTheDocument();
    expect(slides()).toBe("true");
  });

  it("a panel opened on its own slides in, also under StrictMode", () => {
    renderUi(
      <StrictMode>
        <Loader loaded={false} />
      </StrictMode>,
    );
    expect(slides()).toBe("false");
  });

  it("a panel opened after another one closed slides in", async () => {
    function Host() {
      const [on, setOn] = useState(true);
      return (
        <>
          <button onClick={() => setOn((v) => !v)}>تبديل</button>
          {on ? <Loader loaded={false} /> : null}
        </>
      );
    }
    renderUi(<Host />);
    act(() => screen.getByText("تبديل").click());
    await act(async () => undefined);
    act(() => screen.getByText("تبديل").click());
    expect(slides()).toBe("false");
  });
});
