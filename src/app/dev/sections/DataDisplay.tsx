import { useMemo, useState } from "react";
import type {
  ColumnDef,
  RowSelectionState,
  SortingState,
} from "@tanstack/react-table";
import {
  DownloadIcon,
  EyeIcon,
  GraduationCapIcon,
  PencilIcon,
  UserMinusIcon,
  UsersIcon,
  WalletIcon,
} from "lucide-react";
import { toast } from "sonner";
import { useStudents } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import type { StudentListItem } from "@/shared/schemas";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { KeyValueList } from "@/components/ui/key-value-list";
import { MoneyText } from "@/components/ui/money-text";
import { PageHeader } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/page-section";
import { Pagination } from "@/components/ui/pagination";
import { QueryState } from "@/components/ui/query-state";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingState,
} from "@/components/ui/states";
import {
  StatusBadge,
  statusTones,
  type StatusKind,
} from "@/components/ui/status-badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SearchField, Toolbar } from "@/components/ui/toolbar";
import { collectedThisMonth, sampleAmounts, sampleDetails } from "../fixtures";
import { ShowcaseSection, Specimen, SpecimenGrid } from "../Specimen";

const kindTitles: Record<StatusKind, string> = {
  student: "الطالب",
  enrollment: "التسجيل",
  charge: "بند الرسوم",
  scheduleLine: "دفعة الجدول",
  standing: "حالة الأسرة",
  payment: "السند",
  expense: "المصروف",
  attendance: "الحضور",
  employee: "الموظف",
  subscription: "اشتراك الترحيل",
  registration: "إدخال المنصات الخارجية",
};

function AllStatuses<K extends StatusKind>({ kind }: { kind: K }) {
  const statuses = Object.keys(
    statusTones[kind],
  ) as (keyof (typeof statusTones)[K])[];
  return (
    <Specimen label={kindTitles[kind]}>
      {statuses.map((s) => (
        <StatusBadge
          key={String(s)}
          kind={kind}
          status={s as Parameters<typeof StatusBadge<K>>[0]["status"]}
        />
      ))}
    </Specimen>
  );
}

export function DataDisplay() {
  return (
    <ShowcaseSection
      id="data"
      title="عرض البيانات"
      description="ألوان الحالات من مصدر واحد (statusTones)، فالحالة نفسها لها اللون نفسه في كل صفحة."
    >
      <SpecimenGrid>
        {(Object.keys(statusTones) as StatusKind[]).map((k) => (
          <AllStatuses key={k} kind={k} />
        ))}
        <Specimen label="Badge">
          <Badge>افتراضي</Badge>
          <Badge variant="secondary">ثانوي</Badge>
          <Badge variant="outline">محدد</Badge>
          <Badge variant="brand">فرع رئيسي</Badge>
        </Specimen>
        <Specimen label="MoneyText (signed يلوّن الموجب والسالب)">
          <div className="grid justify-items-start gap-1">
            {sampleAmounts.map((a) => (
              <span key={a.label} className="flex gap-2 text-body">
                <span className="text-muted-foreground">{a.label}:</span>
                <MoneyText value={a.value} signed />
              </span>
            ))}
          </div>
        </Specimen>
        <Specimen label="Avatar / Skeleton / Separator">
          <Avatar>
            <AvatarFallback>آش</AvatarFallback>
          </Avatar>
          <div className="grid w-40 gap-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
          <Separator orientation="vertical" className="h-10" />
        </Specimen>
      </SpecimenGrid>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="الطلاب النشطون"
          value="119"
          hint="39 تسجيلاً جديداً هذا العام"
          icon={<GraduationCapIcon />}
        />
        <StatCard
          label="المحصّل هذا الشهر"
          value={<MoneyText value={collectedThisMonth} />}
          icon={<WalletIcon />}
        />
        <StatCard label="المعلمون" value="12" icon={<UsersIcon />} />
        <StatCard label="جارٍ التحميل" value="" loading icon={<UsersIcon />} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <PageSection
          title="KeyValueList"
          description="تفاصيل بعمودين، والقيمة الفارغة شرطة"
        >
          <KeyValueList items={sampleDetails} />
        </PageSection>
        <PageSection title="Tabs">
          <Tabs defaultValue="account">
            <TabsList>
              <TabsTrigger value="account">الحساب</TabsTrigger>
              <TabsTrigger value="attendance">الحضور</TabsTrigger>
              <TabsTrigger value="docs" disabled>
                المستندات
              </TabsTrigger>
            </TabsList>
            <TabsContent
              value="account"
              className="pt-3 text-body text-muted-foreground"
            >
              الأقساط والسندات والخصومات.
            </TabsContent>
            <TabsContent
              value="attendance"
              className="pt-3 text-body text-muted-foreground"
            >
              سجل الحضور والغياب.
            </TabsContent>
          </Tabs>
        </PageSection>
      </div>
    </ShowcaseSection>
  );
}

export function States() {
  return (
    <ShowcaseSection
      id="states"
      title="حالات الصفحة"
      description="QueryState يختار واحدة منها تلقائياً: تحميل، خطأ مع إعادة المحاولة، عدم صلاحية، فراغ، أو البيانات."
    >
      <div className="grid gap-4 md:grid-cols-2">
        <LoadingState rows={3} />
        <EmptyState
          title="لا يوجد طلاب في هذه الشعبة"
          description="أضف طالباً أو انقله من شعبة أخرى."
          action={<Button size="sm">إضافة طالب</Button>}
        />
        <ErrorState
          description="انتهت مهلة الاتصال بالخادم."
          onRetry={() => toast("أُعيدت المحاولة")}
        />
        <ForbiddenState />
      </div>
    </ShowcaseSection>
  );
}

/** Live DataTable over the students service. */
export function Tables() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [search, setSearch] = useState("");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [selection, setSelection] = useState<RowSelectionState>({});
  const debounced = useDebouncedValue(search.trim());
  const sort = sorting[0];

  const students = useStudents({
    page,
    pageSize,
    search: debounced || undefined,
    sortBy: sort?.id === "studentNumber" ? "studentNumber" : "fullName",
    sortDir: sort?.desc ? "desc" : "asc",
  });

  const columns = useMemo<ColumnDef<StudentListItem>[]>(
    () => [
      {
        accessorKey: "fullName",
        header: "اسم الطالب",
        enableHiding: false,
        cell: ({ row }) => (
          <span className="font-medium">{row.original.fullName}</span>
        ),
      },
      {
        accessorKey: "studentNumber",
        header: "الرقم",
        cell: ({ row }) => (
          <span className="tabular">{row.original.studentNumber}</span>
        ),
      },
      {
        id: "class",
        header: "الصف",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.gradeName
            ? `${row.original.gradeName} - ${row.original.sectionName ?? ""}`
            : "—",
      },
      {
        id: "guardianPhone",
        header: "هاتف ولي الأمر",
        enableSorting: false,
        cell: ({ row }) => (
          <span dir="ltr" className="tabular">
            {row.original.guardianPhone ?? "—"}
          </span>
        ),
      },
      {
        id: "status",
        header: "الحالة",
        enableSorting: false,
        cell: ({ row }) => (
          <StatusBadge kind="student" status={row.original.status} />
        ),
      },
      {
        id: "standing",
        header: "الرسوم",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.standing && (
            <StatusBadge kind="standing" status={row.original.standing} />
          ),
      },
    ],
    [],
  );

  const selected = Object.keys(selection).length;

  return (
    <ShowcaseSection
      id="table"
      title="الجدول"
      description="بيانات حية من الخدمات: التنقل والفرز من الخادم، إخفاء الأعمدة، التحديد، وقائمة إجراءات لكل صف. على الهاتف يتحول إلى بطاقات."
    >
      <QueryState query={students}>
        {(data) => (
          <DataTable
            caption="قائمة الطلاب (عرض تجريبي)"
            columns={columns}
            data={data}
            getRowId={(s) => s.id}
            onPageChange={setPage}
            onPageSizeChange={(n) => {
              setPageSize(n);
              setPage(1);
            }}
            sorting={sorting}
            onSortingChange={(u) => {
              setSorting(u);
              setPage(1);
            }}
            enableColumnHiding
            rowSelection={selection}
            onRowSelectionChange={setSelection}
            isFetching={students.isFetching}
            rowActions={(s) => [
              {
                label: "عرض الملف",
                icon: <EyeIcon />,
                onSelect: () => toast(s.fullName),
              },
              {
                label: "تعديل",
                icon: <PencilIcon />,
                onSelect: () => undefined,
              },
              {
                label: "تسجيل انسحاب",
                icon: <UserMinusIcon />,
                destructive: true,
                separated: true,
                disabled: s.status !== "active",
                onSelect: () => undefined,
              },
            ]}
            toolbar={
              <Toolbar>
                <SearchField
                  label="بحث بالاسم أو الرقم أو هاتف ولي الأمر"
                  value={search}
                  onChange={(v) => {
                    setSearch(v);
                    setPage(1);
                  }}
                />
                {selected > 0 && (
                  <Button variant="outline" size="sm">
                    <DownloadIcon />
                    تصدير المحدد ({selected})
                  </Button>
                )}
              </Toolbar>
            }
            empty={
              <EmptyState
                title="لا يوجد طلاب مطابقون"
                description="جرّب كلمة بحث أخرى."
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setSearch("")}
                  >
                    مسح البحث
                  </Button>
                }
              />
            }
            renderMobileCard={(s, actions) => (
              <div className="grid gap-2 rounded-xl border bg-card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="grid">
                    <span className="font-medium">{s.fullName}</span>
                    <span className="tabular text-caption text-muted-foreground">
                      {s.studentNumber}
                    </span>
                  </div>
                  {actions}
                </div>
                <div className="flex flex-wrap gap-2">
                  <StatusBadge kind="student" status={s.status} />
                  {s.standing && (
                    <StatusBadge kind="standing" status={s.standing} />
                  )}
                </div>
              </div>
            )}
          />
        )}
      </QueryState>
    </ShowcaseSection>
  );
}

export function LayoutParts() {
  const [page, setPage] = useState(3);
  const [q, setQ] = useState("");
  return (
    <ShowcaseSection
      id="layout"
      title="التخطيط"
      description="رأس الصفحة يحل محل Title وCreateNewBtn؛ زر الإنشاء فيه زر كتابة يتبع العام المحدد."
    >
      <div className="grid gap-6 rounded-xl border bg-background p-5">
        <PageHeader
          title="سندات القبض"
          description="السندات المسجلة في الفرع والعام المحددين."
          breadcrumb={[
            { label: "حسابات الأسر", to: "/families" },
            { label: "سندات القبض" },
          ]}
          actions={
            <Button variant="outline">
              <DownloadIcon />
              تصدير
            </Button>
          }
          createAction={{ label: "سند جديد", onClick: () => toast("سند جديد") }}
        />
        <Toolbar>
          <SearchField label="بحث في السندات" value={q} onChange={setQ} />
          <Button variant="outline" size="md">
            الحالة: الكل
          </Button>
        </Toolbar>
        <Pagination
          page={page}
          pageSize={20}
          total={134}
          onPageChange={setPage}
        />
      </div>
    </ShowcaseSection>
  );
}
