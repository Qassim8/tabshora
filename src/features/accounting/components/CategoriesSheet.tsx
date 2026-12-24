import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { QueryState } from "@/components/ui/query-state";
import { SheetPanel } from "@/components/ui/sheet";
import {
  useCreateExpenseCategory,
  useDeleteExpenseCategory,
  useExpenseCategories,
  useSetExpenseCategoryActive,
} from "@/hooks/queries";
import { ExpenseCategoryInput } from "@/shared/schemas";

const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "تعذّر الحفظ، حاول مرة أخرى";

/**
 * «تصنيفات المصروفات» (owner and accountant): add by name only; a used
 * category is switched off and stays on its expenses, an unused one may
 * be deleted. No sub-categories.
 */
export function CategoriesSheet({
  onOpenChange,
}: {
  onOpenChange: (open: boolean) => void;
}) {
  const categories = useExpenseCategories();
  const create = useCreateExpenseCategory();
  const setActive = useSetExpenseCategoryActive();
  const remove = useDeleteExpenseCategory();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    const parsed = ExpenseCategoryInput.safeParse({ name });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "اكتب اسم التصنيف");
      return;
    }
    try {
      await create.mutateAsync(parsed.data);
      setName("");
      setError(null);
      toast.success("أُضيف التصنيف");
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <SheetPanel
      open
      onOpenChange={onOpenChange}
      title="تصنيفات المصروفات"
      description="التصنيف المستخدم يُعطَّل ولا يُحذف، فيبقى على مصروفاته."
    >
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <Field
          label="تصنيف جديد"
          error={error ?? undefined}
          className="min-w-48 flex-1"
        >
          {(a11y) => (
            <Input
              {...a11y}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثل: نقل"
            />
          )}
        </Field>
        <Button type="submit" disabled={create.isPending}>
          إضافة
        </Button>
      </form>
      <QueryState query={categories}>
        {(d) => (
          <ul className="grid divide-y">
            {d.categories.map((c) => {
              const off = c.archivedAt !== null;
              return (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center gap-2 py-3"
                >
                  <span className="flex-1 font-medium">{c.name}</span>
                  {off && <Badge variant="neutral">معطَّل</Badge>}
                  {c.inUse || off ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setActive
                          .mutateAsync({ id: c.id, active: off })
                          .then(() =>
                            toast.success(off ? "فُعّل التصنيف" : "عُطّل التصنيف"),
                          )
                          .catch((e: unknown) => toast.error(errorText(e)))
                      }
                    >
                      {off ? "تفعيل" : "تعطيل"}
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      onClick={() =>
                        remove
                          .mutateAsync(c.id)
                          .then(() => toast.success("حُذف التصنيف"))
                          .catch((e: unknown) => toast.error(errorText(e)))
                      }
                    >
                      حذف
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </QueryState>
    </SheetPanel>
  );
}
