import { useMemo, useState } from "react";
import { CopyIcon, ListChecksIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FilterSelect } from "@/components/ui/filter-select";
import { MoneyInput } from "@/components/ui/money-input";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/ui/states";
import { WriteButton } from "@/components/ui/write-button";
import {
  useCopyPriceList,
  useGrades,
  usePriceList,
  useSavePriceList,
  useStages,
} from "@/hooks/queries";
import { useTrackUnsaved } from "@/stores/unsavedChanges";
import type {
  AcademicYear,
  Branch,
  CurrencyCode,
  FeeItem,
  Grade,
  Id,
  PriceListEntry,
  Stage,
} from "@/shared/schemas";

const cellKey = (gradeId: Id, feeItemId: Id) => `${gradeId}:${feeItemId}`;
type Draft = Record<string, number | null>;

const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "تعذّر تنفيذ العملية";

const draftOf = (entries: PriceListEntry[]): Draft =>
  Object.fromEntries(
    entries.map((e) => [cellKey(e.gradeId, e.feeItemId), e.amountMinor]),
  );

/** Active grades in stage order, each group headed by its stage. */
function gradeGroups(stages: Stage[], grades: Grade[]) {
  return [...stages]
    .filter((s) => s.archivedAt === null)
    .sort((a, b) => a.order - b.order)
    .map((stage) => ({
      stage,
      grades: grades
        .filter((g) => g.stageId === stage.id && g.archivedAt === null)
        .sort((a, b) => a.order - b.order),
    }))
    .filter((g) => g.grades.length > 0);
}

type Props = {
  feeItems: FeeItem[];
  years: AcademicYear[];
  yearId: Id;
  branches: Branch[];
  /** The branch picked in the app context (null = all branches). */
  contextBranchId: Id | null;
  schoolCurrency: CurrencyCode;
  canEdit: boolean;
  /** Opens the bulk apply for students who have no fees yet. */
  onApply?: () => void;
};

/**
 * The optional price list (DEC-025): one amount per grade and fee item for a
 * branch and year. It pre-fills a student's fees, which stay editable.
 */
export function PriceListSection({
  feeItems,
  years,
  yearId,
  branches,
  contextBranchId,
  schoolCurrency,
  canEdit,
  onApply,
}: Props) {
  const [picked, setPicked] = useState<Id | null>(null);
  const branchId = picked ?? contextBranchId ?? branches[0]?.id ?? null;
  const branch = branches.find((b) => b.id === branchId) ?? null;
  const currency = branch?.operatingCurrency ?? schoolCurrency;
  const year = years.find((y) => y.id === yearId);
  const list = usePriceList(yearId, branchId);
  const stages = useStages();
  const grades = useGrades();

  return (
    <PageSection
      title="أسعار الصفوف"
      description={
        <>
          سعر كل نوع رسوم لكل صف في {branch ? `فرع ${branch.name}` : "الفرع"}
          {year ? ` للعام ${year.name}` : ""}. تملأ رسوم الطالب عند تسجيله وتبقى
          قابلة للتعديل؛ الخانة الفارغة تعني لا سعر.
        </>
      }
      actions={
        onApply && (
          <Button variant="outline" onClick={onApply}>
            <ListChecksIcon />
            تطبيق على الطلاب بلا رسوم
          </Button>
        )
      }
    >
      {branches.length > 1 && (
        <FilterSelect
          label="الفرع"
          allLabel="اختر الفرع"
          value={branchId}
          onChange={(v) => v && setPicked(v)}
          options={branches.map((b) => ({ value: b.id, label: b.name }))}
          className="sm:w-56"
        />
      )}
      {feeItems.length === 0 ? (
        <EmptyState
          title="أضف أنواع الرسوم أولاً"
          description="أسعار الصفوف: سعر كل نوع رسوم في كل صف."
        />
      ) : (
        <QueryState query={list}>
          {(entries) => (
            <QueryState query={stages}>
              {(stageRows) => (
                <QueryState query={grades}>
                  {(gradeRows) =>
                    branchId && (
                      <PriceGrid
                        key={`${yearId}:${branchId}:${list.dataUpdatedAt}`}
                        entries={entries}
                        groups={gradeGroups(stageRows, gradeRows)}
                        feeItems={feeItems}
                        years={years}
                        yearId={yearId}
                        branchId={branchId}
                        currency={currency}
                        canEdit={canEdit}
                      />
                    )
                  }
                </QueryState>
              )}
            </QueryState>
          )}
        </QueryState>
      )}
    </PageSection>
  );
}

function PriceGrid({
  entries,
  groups,
  feeItems,
  years,
  yearId,
  branchId,
  currency,
  canEdit,
}: {
  entries: PriceListEntry[];
  groups: ReturnType<typeof gradeGroups>;
  feeItems: FeeItem[];
  years: AcademicYear[];
  yearId: Id;
  branchId: Id;
  currency: CurrencyCode;
  canEdit: boolean;
}) {
  const initial = useMemo(() => draftOf(entries), [entries]);
  const [draft, setDraft] = useState<Draft>(initial);
  const [copyFrom, setCopyFrom] = useState<Id | null>(null);
  const [confirmCopy, setConfirmCopy] = useState(false);
  const save = useSavePriceList();
  const copy = useCopyPriceList();
  const otherCurrency = entries.some((e) => e.currency !== currency);

  const changed = Object.keys({ ...initial, ...draft }).filter(
    (k) => (initial[k] ?? null) !== (draft[k] ?? null),
  );
  const dirty = changed.length > 0;
  useTrackUnsaved(dirty);
  const priced = Object.values(draft).filter((v) => v !== null).length;
  const sources = years.filter((y) => y.id !== yearId);

  const onSave = async () => {
    try {
      await save.mutateAsync({
        academicYearId: yearId,
        branchId,
        entries: changed.map((k) => {
          const [gradeId = "", feeItemId = ""] = k.split(":");
          return { gradeId, feeItemId, amountMinor: draft[k] ?? null };
        }),
      });
      toast.success("تم حفظ أسعار الصفوف");
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  if (groups.length === 0)
    return (
      <EmptyState
        title="لا صفوف بعد"
        description="أضف المراحل والصفوف من «الهيكل الأكاديمي» ثم حدّد أسعارها."
      />
    );

  return (
    <div className="grid gap-4">
      {otherCurrency && (
        <p className="text-small text-muted-foreground">
          بعض الأسعار بعملة سابقة للفرع، ولا تُستخدم حتى تُحفظ من جديد.
        </p>
      )}
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-max text-small">
          <caption className="sr-only">
            أسعار أنواع الرسوم لكل صف بعملة <bdi>{currency}</bdi>
          </caption>
          <thead className="bg-muted/50">
            <tr>
              <th
                scope="col"
                className="sticky start-0 bg-muted px-3 py-2 text-start font-medium"
              >
                الصف
              </th>
              {feeItems.map((f) => (
                <th
                  key={f.id}
                  scope="col"
                  className="px-3 py-2 text-start font-medium"
                >
                  {f.name}
                </th>
              ))}
            </tr>
          </thead>
          {groups.map(({ stage, grades }) => (
            <tbody key={stage.id} className="border-t">
              <tr>
                <th
                  colSpan={feeItems.length + 1}
                  scope="colgroup"
                  className="bg-muted/30 px-3 py-1.5 text-start text-caption font-medium text-muted-foreground"
                >
                  {stage.name}
                </th>
              </tr>
              {grades.map((g) => (
                <tr key={g.id} className="border-t">
                  <th
                    scope="row"
                    className="sticky start-0 bg-card px-3 py-2 text-start font-medium whitespace-nowrap"
                  >
                    {g.name}
                  </th>
                  {feeItems.map((f) => {
                    const k = cellKey(g.id, f.id);
                    return (
                      <td key={f.id} className="px-2 py-1.5">
                        <MoneyInput
                          currency={currency}
                          aria-label={`سعر ${f.name} — ${g.name}`}
                          value={draft[k] ?? null}
                          disabled={!canEdit}
                          onChange={(v) =>
                            setDraft((d) => ({
                              ...d,
                              [k]: v !== null && v > 0 ? v : null,
                            }))
                          }
                          className="w-36"
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>

      {canEdit && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {sources.length > 0 && (
              <>
                <Select
                  value={copyFrom ?? undefined}
                  onValueChange={setCopyFrom}
                >
                  <SelectTrigger
                    aria-label="العام المنسوخ منه"
                    className="w-full bg-card sm:w-44"
                  >
                    <SelectValue placeholder="اختر عاماً سابقاً" />
                  </SelectTrigger>
                  <SelectContent>
                    {sources.map((y) => (
                      <SelectItem key={y.id} value={y.id}>
                        {y.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <WriteButton
                  schoolWide
                  variant="outline"
                  disabled={!copyFrom || dirty}
                  onClick={() => setConfirmCopy(true)}
                >
                  <CopyIcon />
                  نسخ من عام سابق
                </WriteButton>
              </>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className="text-small text-muted-foreground">
              الأسعار المحددة: <span className="tabular">{priced}</span>
            </span>
            <WriteButton
              schoolWide
              disabled={!dirty}
              loading={save.isPending}
              onClick={() => void onSave()}
            >
              حفظ أسعار الصفوف
            </WriteButton>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmCopy}
        onOpenChange={setConfirmCopy}
        title="نسخ الأسعار من عام سابق؟"
        description="تُنسخ أسعار الخانات الفارغة فقط من العام المختار لهذا الفرع، والأسعار المحددة هنا تبقى كما هي."
        confirmLabel="نسخ الأسعار"
        onConfirm={async () => {
          if (!copyFrom) return;
          try {
            const { copied } = await copy.mutateAsync({
              fromYearId: copyFrom,
              toYearId: yearId,
              branchId,
            });
            toast.success(`الأسعار المنسوخة: ${copied}`);
            setConfirmCopy(false);
          } catch (e) {
            toast.error(errorText(e));
          }
        }}
      />
    </div>
  );
}
