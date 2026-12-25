import { useLayoutEffect, useRef } from "react";
import type { FieldPath, FieldValues } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/textarea";
import { stripDirectionMarks, type MessageVariable } from "@/shared/messages";

/**
 * The message ordered as WhatsApp will order it: each isolated number in its
 * own <bdi>, without the direction marks themselves.
 */
function MessagePreview({ text }: { text: string }) {
  // The split keeps the isolated runs at the odd positions.
  return text.split(/\u2066([^\u2069]*)\u2069/).map((part, i) =>
    i % 2 ? (
      <bdi key={i} dir="ltr">
        {part}
      </bdi>
    ) : (
      stripDirectionMarks(part)
    ),
  );
}

/**
 * A WhatsApp text in a form: its variables as buttons (added where the cursor
 * is) and how it will read, with sample values.
 */
export function TemplateField<T extends FieldValues>({
  name,
  label,
  vars,
  preview,
  canEdit,
  onReset,
}: {
  name: FieldPath<T>;
  label: string;
  vars: readonly { key: MessageVariable; hint: string }[];
  preview: string;
  canEdit: boolean;
  onReset: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const pendingSelection = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (pendingSelection.current === null) return;
    const position = pendingSelection.current;
    pendingSelection.current = null;
    ref.current?.focus();
    ref.current?.setSelectionRange(position, position);
  }, [preview]);
  return (
    <FormField<T, FieldPath<T>>
      name={name}
      label={label}
      render={({ field, a11y }) => {
        const insert = (key: string) => {
          const el = ref.current;
          const token = `{${key}}`;
          const v: string = field.value ?? "";
          const at = el ? el.selectionStart : v.length;
          const end = el ? el.selectionEnd : v.length;
          field.onChange(v.slice(0, at) + token + v.slice(end));
          pendingSelection.current = at + token.length;
        };
        return (
          <div className="grid gap-2">
            <Textarea
              {...field}
              {...a11y}
              ref={(el) => {
                ref.current = el;
                field.ref(el);
              }}
              rows={8}
              disabled={!canEdit}
            />
            {canEdit && (
              <div className="flex flex-wrap items-center gap-2" aria-label={`متغيرات ${label}`}>
                {vars.map(({ key: k, hint }) => (
                  <Button
                    key={k}
                    type="button"
                    variant="outline"
                    size="sm"
                    title={hint}
                    onClick={() => insert(k)}
                  >
                    {`{${k}}`}
                  </Button>
                ))}
                <Button type="button" variant="link" size="sm" onClick={onReset}>
                  استعادة النص الأصلي
                </Button>
              </div>
            )}
            <div className="grid gap-1 rounded-xl bg-success/10 p-3">
              <span className="text-caption text-muted-foreground">
                كيف ستظهر (بقيم تجريبية)
              </span>
              <p className="text-body whitespace-pre-wrap" data-testid={`preview-${name}`}>
                <MessagePreview text={preview} />
              </p>
            </div>
          </div>
        );
      }}
    />
  );
}
