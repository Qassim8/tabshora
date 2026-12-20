import { useEffect, type ReactNode, type RefObject } from "react";
import { useWatch } from "react-hook-form";
import { MoneyText } from "@/components/ui/money-text";
import { QueryState } from "@/components/ui/query-state";
import { useRegistrationFees } from "@/hooks/queries";
import { formatDateAr } from "@/shared/dates";
import { money } from "@/shared/money";
import type { RegistrationFeesParams } from "@/services";
import type { RegistrationFeesInput, StudentFeesDraft } from "@/shared/schemas";
import {
  linesOf,
  studentNetOf,
  useStudentFeesForm,
} from "../hooks/useStudentFeesForm";
import { StudentFeesFields } from "./StudentFeesForm";

export type RegistrationFeesApi = {
  /** The fees to save with the student; null when a field needs fixing. */
  collect: () => Promise<RegistrationFeesInput | null>;
};

type Props = {
  params: RegistrationFeesParams;
  apiRef: RefObject<RegistrationFeesApi | null>;
  /** The summary above the save button, given the fees line. */
  renderSummary: (feesLine: ReactNode) => ReactNode;
};

/**
 * Step 3 of registration (DEC-028): the new student's fees from the grade
 * prices, the suggested discount and the payer's payment dates, kept in the
 * form until the single final save.
 */
export function RegistrationFees({ params, apiRef, renderSummary }: Props) {
  const draft = useRegistrationFees(params);
  return (
    <QueryState query={draft}>
      {(d) => (
        <Loaded draft={d} apiRef={apiRef} renderSummary={renderSummary} />
      )}
    </QueryState>
  );
}

function Loaded({
  draft,
  apiRef,
  renderSummary,
}: Omit<Props, "params"> & { draft: StudentFeesDraft }) {
  const { form, toFeesInput } = useStudentFeesForm(draft);
  useEffect(() => {
    apiRef.current = {
      collect: async () => {
        const ok = await form.trigger();
        return ok ? toFeesInput(form.getValues()) : null;
      },
    };
    return () => {
      apiRef.current = null;
    };
  });
  const items = useWatch({ control: form.control, name: "items" }) ?? [];
  const acceptedPresetIds =
    useWatch({ control: form.control, name: "acceptedPresetIds" }) ?? [];
  const customLines =
    useWatch({ control: form.control, name: "customLines" }) ?? null;
  const values = { items, acceptedPresetIds, customLines };
  const net = studentNetOf(values, draft).netMinor;
  const lines = linesOf(values, draft);
  const first = lines.find((l) => l.dueDate >= draft.today);
  return (
    <div className="grid gap-6">
      <StudentFeesFields draft={draft} form={form} />
      {renderSummary(
        <>
          الرسوم السنوية بعد الخصم:{" "}
          <MoneyText
            value={money(net, draft.currency)}
            className="font-medium"
          />
          {lines.length > 0 && (
            <>
              ، مواعيد الدفع: <span className="tabular">{lines.length}</span>
              {first && (
                <>
                  ، الدفعة الأولى{" "}
                  <MoneyText
                    value={money(first.amountMinor, draft.currency)}
                    className="font-medium"
                  />{" "}
                  بتاريخ {formatDateAr(first.dueDate)}
                </>
              )}
            </>
          )}
        </>,
      )}
    </div>
  );
}
