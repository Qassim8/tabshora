import { PageContainer } from "@/components/ui/page-container";
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import {
  CheckCircle2Icon,
  DownloadIcon,
  FileSpreadsheetIcon,
  RotateCcwIcon,
  UploadIcon,
} from "lucide-react";
import { usePermission } from "@/auth/usePermission";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FilterSelect } from "@/components/ui/filter-select";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { WriteButton } from "@/components/ui/write-button";
import {
  useBranches,
  useImportPreview,
  useImportStudents,
  useQueryScope,
} from "@/hooks/queries";
import { useContextWriteAccess } from "@/hooks/useContextWriteAccess";
import { useModule } from "@/hooks/useModule";
import { useToday } from "@/hooks/useToday";
import { excelFileName, exportWorkbook, readWorkbook } from "@/lib/excel";
import { cn } from "@/lib/utils";
import {
  MAX_IMPORT_ROWS,
  rowStatus,
  type ImportIssue,
  type ImportResult,
  type ImportRowInput,
} from "@/shared/schemas";
import {
  autoMap,
  errorWorkbook,
  identityColumnsInFile,
  importFields,
  parseRow,
  splitHeader,
  templateWorkbook,
  type ColumnMapping,
  type ImportField,
  type ParsedRow,
} from "../import/importRows";
import type { ReadRow } from "@/lib/excel";

type Status = "valid" | "warning" | "error";
type Checked = ParsedRow & { status: Status; guardianNote: string | null };

type FileState = {
  name: string;
  headers: string[];
  body: ReadRow[];
  mapping: ColumnMapping;
  ignoredIdentity: string[];
};

const PAGE = 50;
const NONE = "none";

const statusLabels: Record<Status, string> = {
  valid: "صالح",
  warning: "تنبيه",
  error: "خطأ",
};
const statusTone: Record<Status, string> = {
  valid: "border-success/30 bg-success-subtle text-success-foreground",
  warning: "border-warning/40 bg-warning-subtle text-warning-foreground",
  error: "border-destructive/30 bg-destructive-subtle text-destructive",
};
const issueTone: Record<ImportIssue["level"], string> = {
  error: "text-destructive",
  warning: "text-warning-foreground",
  info: "text-muted-foreground",
};

const isBlank = (r: ReadRow) =>
  r.cells.every((c) => c === null || String(c).trim() === "");

export default function ImportStudentsPage() {
  const scope = useQueryScope();
  const branches = useBranches();
  const branchName = branches.data?.find((b) => b.id === scope.branchId)?.name;
  const today = useToday();
  const writeAccess = useContextWriteAccess({ needsBranch: true });
  const feesOn = useModule("fees");
  const identityOn = useModule("identity");
  const canIdentity = usePermission("update", "student_identity", {
    branchId: scope.branchId,
  });
  const identityAllowed = identityOn && canIdentity;
  const fields = useMemo(
    () => importFields(identityAllowed),
    [identityAllowed],
  );

  const inputRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [file, setFile] = useState<FileState | null>(null);
  const [rows, setRows] = useState<Checked[] | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [filter, setFilter] = useState<Status | "all">("all");
  const [page, setPage] = useState(1);
  const [confirming, setConfirming] = useState(false);

  const preview = useImportPreview();
  const importer = useImportStudents();

  const reset = () => {
    setFile(null);
    setRows(null);
    setResult(null);
    setFileError(null);
    setFilter("all");
    setPage(1);
    if (inputRef.current) inputRef.current.value = "";
  };

  const downloadTemplate = () =>
    exportWorkbook(
      "قالب-استيراد-الطلاب.xlsx",
      templateWorkbook(identityAllowed),
    ).catch(() => toast.error("تعذّر تجهيز القالب"));

  const onFile = async (picked: File | undefined) => {
    if (!picked) return;
    reset();
    setReading(true);
    try {
      const sheets = await readWorkbook(await picked.arrayBuffer());
      const sheet =
        sheets.find((s) => s.name === "الطلاب") ??
        sheets.find((s) => s.rows.length > 1);
      if (!sheet) throw new Error("الملف فارغ: لا توجد صفوف طلاب");
      const { headers, body: all } = splitHeader(sheet.rows);
      const body = all.filter((r) => !isBlank(r));
      if (body.length === 0) throw new Error("لا توجد صفوف طلاب تحت العناوين");
      if (body.length > MAX_IMPORT_ROWS)
        throw new Error(
          `عدد صفوف الملف ${body.length}، والحد الأقصى ${MAX_IMPORT_ROWS} صف في الملف الواحد. قسّمه إلى ملفات أصغر.`,
        );
      setFile({
        name: picked.name,
        headers,
        body,
        mapping: autoMap(headers, fields),
        ignoredIdentity: identityAllowed ? [] : identityColumnsInFile(headers),
      });
    } catch (e) {
      setFileError(
        e instanceof Error && /[؀-ۿ]/.test(e.message)
          ? e.message
          : "تعذّرت قراءة الملف. تأكد أنه ملف Excel (.xlsx) سليم.",
      );
    } finally {
      setReading(false);
    }
  };

  const missingRequired = file
    ? fields.filter(
        (f) =>
          f.required &&
          (file.mapping[f.key] === null || file.mapping[f.key] === undefined),
      )
    : [];

  const runPreview = async () => {
    if (!file) return;
    const parsed = file.body.map((r) =>
      parseRow(r, file.mapping, { identity: identityAllowed }),
    );
    const valid = parsed
      .map((p) => p.input)
      .filter((x): x is ImportRowInput => x !== null);
    try {
      const server = valid.length > 0 ? await preview.mutateAsync(valid) : [];
      const byRow = new Map(server.map((r) => [r.rowNumber, r]));
      setRows(
        parsed.map((p) => {
          const s = byRow.get(p.rowNumber);
          const issues = [...p.issues, ...(s?.issues ?? [])];
          return {
            ...p,
            issues,
            status: rowStatus(issues),
            guardianNote: s?.existingGuardian
              ? `ولي أمر مسجل: ${s.existingGuardian.fullName}`
              : s?.siblingOfRow
                ? `أخ/أخت للصف ${s.siblingOfRow}`
                : null,
          };
        }),
      );
      setPage(1);
      setFilter("all");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذّرت المعاينة");
    }
  };

  const counts = useMemo(() => {
    const c = { valid: 0, warning: 0, error: 0 };
    for (const r of rows ?? []) c[r.status] += 1;
    return c;
  }, [rows]);
  const importable = useMemo(
    () =>
      (rows ?? [])
        .filter((r) => r.status !== "error")
        .map((r) => r.input)
        .filter((x): x is ImportRowInput => x !== null),
    [rows],
  );
  const shown = useMemo(
    () => (rows ?? []).filter((r) => filter === "all" || r.status === filter),
    [rows, filter],
  );

  const downloadErrors = () => {
    if (!file || !rows) return;
    const bad = rows.filter((r) => r.status === "error");
    exportWorkbook(
      excelFileName("أخطاء-استيراد-الطلاب", today ?? ""),
      errorWorkbook(file.headers, bad),
    ).catch(() => toast.error("تعذّر تجهيز ملف الأخطاء"));
  };

  const confirmImport = async () => {
    try {
      const res = await importer.mutateAsync(importable);
      setResult(res);
      toast.success(`اكتمل الاستيراد. الطلاب المستوردون: ${res.created}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذّر الاستيراد", {
        description: "لم يُحفظ أي صف. أعد المعاينة ثم حاول مجدداً.",
      });
      throw e;
    }
  };

  const step = result ? 4 : rows ? 3 : file ? 2 : 1;

  return (
    <PageContainer>
      <PageHeader
        title="استيراد طلاب من Excel"
        description={`إلى ${branchName ?? "فرع محدد"} للعام المحدد. صف لكل طالب مع ولي أمره وشعبته.`}
        breadcrumb={[
          { label: "قائمة الطلاب", to: "/students" },
          { label: "استيراد" },
        ]}
        actions={
          <Button variant="outline" onClick={downloadTemplate}>
            <DownloadIcon />
            تنزيل القالب
          </Button>
        }
      />

      <ol
        className="flex flex-wrap gap-x-6 gap-y-2 text-small"
        aria-label="مراحل الاستيراد"
      >
        {["رفع الملف", "مطابقة الأعمدة", "المعاينة", "النتيجة"].map(
          (label, i) => (
            <li
              key={label}
              aria-current={step === i + 1 ? "step" : undefined}
              className={cn(
                "flex items-center gap-2",
                step === i + 1
                  ? "font-semibold text-foreground"
                  : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "tabular grid size-6 place-items-center rounded-full border text-caption",
                  step > i + 1 &&
                    "border-primary bg-primary text-primary-foreground",
                  step === i + 1 && "border-primary text-primary",
                )}
              >
                {i + 1}
              </span>
              {label}
            </li>
          ),
        )}
      </ol>

      {!writeAccess.canWrite && (
        <Notice tone="warning" title="لا يمكن الاستيراد الآن">
          {writeAccess.reason}
        </Notice>
      )}

      {/* 1: upload */}
      {step === 1 && (
        <section className="grid gap-4 rounded-xl border border-dashed bg-card p-6">
          <div className="flex items-start gap-3">
            <FileSpreadsheetIcon
              aria-hidden
              className="mt-1 size-6 text-muted-foreground"
            />
            <div className="grid gap-1">
              <h2 className="text-h3 font-semibold">اختر ملف Excel</h2>
              <p className="max-w-prose text-small text-muted-foreground">
                الصف الأول عناوين الأعمدة. الحد الأقصى {MAX_IMPORT_ROWS} صف.
                يُقرأ الملف في متصفحك ولا يُحفظ شيء قبل تأكيدك. ابدأ من القالب
                لتجنب أخطاء الأعمدة.
              </p>
              {!identityAllowed && (
                <p className="text-small text-muted-foreground">
                  أعمدة الهوية غير متاحة لك هنا، وتُتجاهل إن وُجدت في الملف.
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Label htmlFor="import-file" className="sr-only">
              ملف Excel
            </Label>
            <input
              ref={inputRef}
              id="import-file"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              disabled={!writeAccess.canWrite || reading}
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
            <WriteButton
              needsBranch
              disabled={reading}
              onClick={() => inputRef.current?.click()}
            >
              <UploadIcon />
              {reading ? "جارٍ قراءة الملف…" : "رفع ملف"}
            </WriteButton>
          </div>
          {fileError && <Notice tone="danger">{fileError}</Notice>}
        </section>
      )}

      {/* 2: mapping */}
      {step === 2 && file && (
        <section className="grid gap-4 rounded-xl border bg-card p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-h3 font-semibold">مطابقة الأعمدة</h2>
            <span className="text-small text-muted-foreground">
              {file.name}، عدد الصفوف:{" "}
              <span className="tabular">{file.body.length}</span>
            </span>
          </div>
          <p className="text-small text-muted-foreground">
            طابقنا الأعمدة بأسمائها. غيّر ما لم يُطابق صحيحاً.
          </p>
          {file.ignoredIdentity.length > 0 && (
            <Notice tone="warning" title="ستُتجاهل أعمدة الهوية">
              {identityOn
                ? "لا تملك صلاحية تعديل بيانات الهوية"
                : "وحدة الهوية غير مفعلة"}
              : {file.ignoredIdentity.join("، ")}.
            </Notice>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fields.map((f) => (
              <MappingField
                key={f.key}
                field={f}
                headers={file.headers}
                value={file.mapping[f.key] ?? null}
                onChange={(i) =>
                  setFile({ ...file, mapping: { ...file.mapping, [f.key]: i } })
                }
              />
            ))}
          </div>
          {missingRequired.length > 0 && (
            <Notice tone="danger" title="أعمدة إلزامية غير مطابقة">
              {missingRequired.map((f) => f.header).join("، ")}
            </Notice>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => void runPreview()}
              disabled={missingRequired.length > 0 || preview.isPending}
            >
              {preview.isPending ? "جارٍ الفحص…" : "التالي: المعاينة"}
            </Button>
            <Button variant="ghost" onClick={reset}>
              ملف آخر
            </Button>
          </div>
        </section>
      )}

      {/* 3: preview */}
      {step === 3 && rows && file && (
        <section className="grid gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <SummaryChip label="صالح" count={counts.valid} status="valid" />
            <SummaryChip
              label="بتنبيه"
              count={counts.warning}
              status="warning"
            />
            <SummaryChip label="بأخطاء" count={counts.error} status="error" />
            <div className="ms-auto flex flex-wrap items-center gap-2">
              <FilterSelect
                label="الحالة"
                allLabel="كل الصفوف"
                value={filter === "all" ? null : filter}
                onChange={(v) => {
                  setFilter(
                    v === "error" || v === "warning" || v === "valid"
                      ? v
                      : "all",
                  );
                  setPage(1);
                }}
                options={[
                  { value: "error", label: "بأخطاء" },
                  { value: "warning", label: "بتنبيه" },
                  { value: "valid", label: "صالح" },
                ]}
              />
              {counts.error > 0 && (
                <Button variant="outline" onClick={downloadErrors}>
                  <DownloadIcon />
                  ملف الأخطاء
                </Button>
              )}
            </div>
          </div>
          {counts.error > 0 && (
            <Notice tone="warning">
              الصفوف التي فيها أخطاء لن تُستورد. صحّحها في ملف الأخطاء ثم ارفعه
              وحده لاحقاً.
            </Notice>
          )}

          <ul className="grid gap-3 md:hidden">
            {shown.slice((page - 1) * PAGE, page * PAGE).map((r) => (
              <PreviewCard key={r.rowNumber} row={r} file={file} />
            ))}
            {shown.length === 0 && (
              <li className="py-8 text-center text-muted-foreground">
                لا توجد صفوف بهذه الحالة
              </li>
            )}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">الصف</TableHead>
                  <TableHead className="w-24">الحالة</TableHead>
                  <TableHead>الطالب</TableHead>
                  <TableHead>الشعبة</TableHead>
                  <TableHead>ولي الأمر</TableHead>
                  <TableHead className="min-w-64">الملاحظات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.slice((page - 1) * PAGE, page * PAGE).map((r) => (
                  <PreviewRow key={r.rowNumber} row={r} file={file} />
                ))}
                {shown.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="py-8 text-center text-muted-foreground"
                    >
                      لا توجد صفوف بهذه الحالة
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <Pagination
            page={page}
            pageSize={PAGE}
            total={shown.length}
            onPageChange={setPage}
          />

          <div className="flex flex-wrap gap-2">
            <WriteButton
              needsBranch
              disabled={importable.length === 0}
              onClick={() => setConfirming(true)}
            >
              استيراد الصالح ({importable.length})
            </WriteButton>
            <Button variant="outline" onClick={() => setRows(null)}>
              رجوع للمطابقة
            </Button>
            <Button variant="ghost" onClick={reset}>
              ملف آخر
            </Button>
          </div>
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={`استيراد الصفوف الصالحة (${importable.length}) إلى ${branchName ?? "الفرع"}؟`}
            description={
              <>
                تُستورد الصفوف الصالحة دفعة واحدة: إما كلها أو لا شيء.
                {counts.error > 0 &&
                  ` الصفوف التي فيها أخطاء (${counts.error}) لن تُستورد.`}
                {counts.warning > 0 &&
                  ` راجع الصفوف التي فيها تنبيهات (${counts.warning}) قبل المتابعة.`}
              </>
            }
            confirmLabel="استيراد"
            onConfirm={confirmImport}
          />
        </section>
      )}

      {/* 4: result */}
      {step === 4 && result && rows && (
        <section className="grid gap-4 rounded-xl border bg-card p-5">
          <div className="flex items-center gap-2">
            <CheckCircle2Icon aria-hidden className="size-5 text-success" />
            <h2 className="text-h3 font-semibold">اكتمل الاستيراد</h2>
          </div>
          <dl className="grid gap-3 sm:grid-cols-3">
            <ResultStat label="طلاب أُنشئوا" value={result.created} />
            <ResultStat
              label="رُبطوا بولي أمر مسجل"
              value={result.linkedToExisting}
            />
            <ResultStat
              label="صفوف تُخطّيت"
              value={rows.length - result.created}
            />
          </dl>
          <p className="text-small text-muted-foreground">
            أولياء أمور جدد:{" "}
            <span className="tabular">{result.guardiansCreated}</span>. سُجّلت
            العملية في سجل العمليات.
          </p>
          {feesOn && (
            <Notice tone="info" title="لم تُطبّق الرسوم">
              طبّق خطط الرسوم من وحدة الرسوم على الطلاب المستوردين.
            </Notice>
          )}
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link to="/students">قائمة الطلاب</Link>
            </Button>
            {counts.error > 0 && (
              <Button variant="outline" onClick={downloadErrors}>
                <DownloadIcon />
                ملف الأخطاء
              </Button>
            )}
            <Button variant="ghost" onClick={reset}>
              <RotateCcwIcon />
              استيراد ملف آخر
            </Button>
          </div>
        </section>
      )}
    </PageContainer>
  );
}

function MappingField({
  field,
  headers,
  value,
  onChange,
}: {
  field: ImportField;
  headers: string[];
  value: number | null;
  onChange: (i: number | null) => void;
}) {
  const id = `map-${field.key}`;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>
        {field.header}
        {field.required && <span className="text-destructive"> *</span>}
      </Label>
      <Select
        value={value === null ? NONE : String(value)}
        onValueChange={(v) => onChange(v === NONE ? null : Number(v))}
      >
        <SelectTrigger
          id={id}
          className={cn(
            value === null && field.required && "border-destructive",
          )}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>— غير موجود في الملف —</SelectItem>
          {headers.map((h, i) => (
            <SelectItem key={i} value={String(i)}>
              {h || `عمود ${i + 1}`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function SummaryChip({
  label,
  count,
  status,
}: {
  label: string;
  count: number;
  status: Status;
}) {
  return (
    <span
      className={cn(
        "rounded-full border px-3 py-1 text-small",
        statusTone[status],
      )}
    >
      {label}: <span className="tabular font-semibold">{count}</span>
    </span>
  );
}

function ResultStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="grid gap-1 rounded-lg border p-3">
      <dt className="text-small text-muted-foreground">{label}</dt>
      <dd className="tabular text-h2 font-semibold">{value}</dd>
    </div>
  );
}

/** What the preview shows of a row: parsed values, or the raw cells. */
function rowView(row: Checked, file: FileState) {
  const at = (key: keyof ColumnMapping) => {
    const i = file.mapping[key];
    return i === null || i === undefined ? "" : (row.raw[i] ?? "");
  };
  const name = row.input
    ? [row.input.firstName, row.input.fatherName, row.input.familyName].join(
        " ",
      )
    : [at("firstName"), at("fatherName"), at("familyName")]
        .filter(Boolean)
        .join(" ");
  return {
    name: name || "—",
    section:
      [at("gradeName"), at("sectionName")].filter(Boolean).join(" - ") || "—",
    guardianName: at("guardianName") || "—",
    guardianPhone: at("guardianPhone"),
    // The guardian note already says it; no need to repeat the info line.
    issues: row.issues.filter(
      (i) =>
        !(
          i.level === "info" &&
          row.guardianNote &&
          i.field === "guardianPhone"
        ),
    ),
  };
}

function StatusPill({ status }: { status: Status }) {
  return (
    <Badge variant="outline" className={statusTone[status]}>
      {statusLabels[status]}
    </Badge>
  );
}

function Guardian({ row, v }: { row: Checked; v: ReturnType<typeof rowView> }) {
  return (
    <div className="grid">
      <span>{v.guardianName}</span>
      <span
        dir="ltr"
        className="tabular justify-self-start text-caption text-muted-foreground"
      >
        {v.guardianPhone}
      </span>
      {row.guardianNote && (
        <span className="text-caption text-info">{row.guardianNote}</span>
      )}
    </div>
  );
}

function Issues({ issues }: { issues: ImportIssue[] }) {
  if (issues.length === 0)
    return <span className="text-muted-foreground">—</span>;
  return (
    <ul className="grid gap-0.5 text-small">
      {issues.map((i, n) => (
        <li key={n} className={issueTone[i.level]}>
          {i.message}
        </li>
      ))}
    </ul>
  );
}

function PreviewRow({ row, file }: { row: Checked; file: FileState }) {
  const v = rowView(row, file);
  return (
    <TableRow
      className={cn(row.status === "error" && "bg-destructive-subtle/40")}
    >
      <TableCell className="tabular">{row.rowNumber}</TableCell>
      <TableCell>
        <StatusPill status={row.status} />
      </TableCell>
      <TableCell className="font-medium">{v.name}</TableCell>
      <TableCell>{v.section}</TableCell>
      <TableCell>
        <Guardian row={row} v={v} />
      </TableCell>
      <TableCell>
        <Issues issues={v.issues} />
      </TableCell>
    </TableRow>
  );
}

function PreviewCard({ row, file }: { row: Checked; file: FileState }) {
  const v = rowView(row, file);
  return (
    <li
      className={cn(
        "grid gap-2 rounded-lg border bg-card p-3 text-small",
        row.status === "error" && "border-destructive/30",
      )}
    >
      <div className="flex items-center gap-2">
        <span className="text-caption text-muted-foreground">
          الصف <span className="tabular">{row.rowNumber}</span>
        </span>
        <StatusPill status={row.status} />
      </div>
      <div className="grid">
        <span className="font-medium">{v.name}</span>
        <span className="text-muted-foreground">{v.section}</span>
      </div>
      <Guardian row={row} v={v} />
      {v.issues.length > 0 && <Issues issues={v.issues} />}
    </li>
  );
}
