import { PageContainer } from "@/components/ui/page-container";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import {
  BadgeCheckIcon,
  ClipboardPasteIcon,
  DownloadIcon,
  EyeIcon,
  PencilIcon,
  UploadIcon,
} from "lucide-react";
import { useModule } from "@/hooks/useModule";
import { usePermission } from "@/auth/usePermission";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { PhoneText } from "@/components/ui/phone-text";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { useBranches, useStudents } from "@/hooks/queries";
import { useBranchMode } from "@/hooks/useBranchMode";
import type { StudentListItem } from "@/shared/schemas";
import { toBranchFilter, useAppContext } from "@/stores/appContext";
import { GuardiansListTab } from "../components/GuardiansListTab";
import { PayerLink } from "../components/PayerLink";
import { PersonAvatar } from "../components/PersonAvatar";
import { StudentFilterBar } from "../components/StudentFilterBar";
import { EditStudentSheet } from "../forms/EditStudentSheet";
import { ExportStudentsSheet } from "../export/ExportStudentsSheet";
import { RegisterFamilySheet } from "../family/RegisterFamilySheet";
import {
  useStudentFilters,
  type StudentSort,
} from "../hooks/useStudentFilters";

const SORT_IDS: Record<string, StudentSort> = {
  fullName: "fullName",
  studentNumber: "studentNumber",
  class: "grade",
};
const columnOfSort = (s: StudentSort) =>
  Object.keys(SORT_IDS).find((k) => SORT_IDS[k] === s) ?? "fullName";

const classLabel = (s: StudentListItem): string =>
  s.gradeName && s.sectionName ? `${s.gradeName} - ${s.sectionName}` : "—";

export default function StudentsListPage() {
  const navigate = useNavigate();
  const { filters, update, clear, activeCount, isFiltered } =
    useStudentFilters();
  const canCreate = usePermission("create", "students");
  const canUpdate = usePermission("update", "students");
  const canFees = usePermission("view", "fees");
  const feesOn = useModule("fees");
  const canExport = usePermission("export", "students");
  const canIdentity = usePermission("view", "student_identity");
  const canPlatforms = usePermission("update", "student_identity");
  const identityOn = useModule("identity");
  const platformsOn = useModule("platforms");
  const [exportOpen, setExportOpen] = useState(false);
  const { showBranch } = useBranchMode();
  const allBranches =
    useAppContext((s) => toBranchFilter(s.branch) === null) && showBranch;
  const branches = useBranches();
  const branchName = (id: string | null) =>
    branches.data?.find((b) => b.id === id)?.name ?? "—";

  // The dashboard's "تسجيل أسرة" arrives here with ?register=1.
  const [searchParams, setSearchParams] = useSearchParams();
  const wantsRegister = searchParams.get("register") === "1";
  const [registerOpen, setRegisterOpen] = useState(wantsRegister && canCreate);
  // «إضافة ابن» from a payer's page: the payer is known (DEC-028).
  const [registerPayer, setRegisterPayer] = useState(() =>
    wantsRegister ? searchParams.get("payer") : null,
  );
  useEffect(() => {
    if (!wantsRegister) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("register");
        next.delete("payer");
        return next;
      },
      { replace: true },
    );
  }, [wantsRegister, canCreate, setSearchParams]);
  const [editingId, setEditingId] = useState<string | null>(null);
  // «الطلاب | أولياء الأمور» (DEC-042): a tab, not another sidebar item.
  const guardiansTab = canFees && feesOn;
  const onGuardians = guardiansTab && searchParams.get("tab") === "guardians";
  const switchTab = (tab: "students" | "guardians") =>
    setSearchParams(tab === "guardians" ? { tab } : {}, { replace: true });

  const students = useStudents({
    page: filters.page,
    pageSize: filters.pageSize,
    search: filters.q || undefined,
    stageId: filters.stageId ?? undefined,
    gradeId: filters.gradeId ?? undefined,
    sectionId: filters.sectionId ?? undefined,
    status: filters.status ?? undefined,
    gender: filters.gender ?? undefined,
    standing: canFees ? (filters.standing ?? undefined) : undefined,
    sortBy: filters.sortBy,
    sortDir: filters.sortDir,
  });

  const sorting: SortingState = [
    { id: columnOfSort(filters.sortBy), desc: filters.sortDir === "desc" },
  ];

  const columns = useMemo<ColumnDef<StudentListItem>[]>(
    () => [
      {
        id: "studentNumber",
        header: "رقم الطالب",
        cell: ({ row }) => (
          <span className="tabular text-muted-foreground">
            {row.original.studentNumber}
          </span>
        ),
      },
      {
        id: "fullName",
        header: "اسم الطالب",
        enableHiding: false,
        cell: ({ row }) => (
          <Link
            to={`/students/${row.original.id}`}
            className="flex items-center gap-3 rounded-sm font-medium hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <PersonAvatar
              name={row.original.fullName}
              photoAttachmentId={row.original.photoAttachmentId}
              size="sm"
            />
            {row.original.fullName}
          </Link>
        ),
      },
      ...(allBranches
        ? [
            {
              id: "branch",
              header: "الفرع",
              enableSorting: false,
              cell: ({ row }) => branchName(row.original.branchId),
            } satisfies ColumnDef<StudentListItem>,
          ]
        : []),
      {
        id: "class",
        header: "الصف والشعبة",
        cell: ({ row }) => classLabel(row.original),
      },
      {
        id: "guardian",
        header: "ولي الأمر الدافع",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="grid">
            <PayerLink student={row.original} />
            <PhoneText
              value={row.original.guardianPhone}
              className="text-caption text-muted-foreground"
            />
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
      ...(canFees
        ? [
            {
              id: "standing",
              header: "حالة الدفع",
              enableSorting: false,
              cell: ({ row }) =>
                row.original.standing ? (
                  <StatusBadge kind="standing" status={row.original.standing} />
                ) : null,
            } satisfies ColumnDef<StudentListItem>,
          ]
        : []),
    ],
    // branchName reads the loaded branches list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allBranches, canFees, branches.data],
  );

  return (
    <PageContainer>
      <PageHeader
        title="الطلاب"
        description="طلاب الفرع والعام الدراسي المحددين."
        actions={
          <>
            {canCreate && (
              <Button variant="outline" asChild>
                <Link to="/students/import">
                  <UploadIcon />
                  استيراد
                </Link>
              </Button>
            )}
            {canExport && (
              <Button variant="outline" onClick={() => setExportOpen(true)}>
                <DownloadIcon />
                تصدير
              </Button>
            )}
            {canIdentity && identityOn && (
              <Button variant="outline" asChild>
                <Link to="/students/identity-completeness">
                  <BadgeCheckIcon />
                  اكتمال الهوية
                </Link>
              </Button>
            )}
            {canPlatforms && platformsOn && (
              <Button variant="outline" asChild>
                <Link to="/students/platform-entry">
                  <ClipboardPasteIcon />
                  الإدخال في المنصات
                </Link>
              </Button>
            )}
          </>
        }
        createAction={
          canCreate
            ? {
                label: "تسجيل أسرة",
                onClick: () => setRegisterOpen(true),
                needsBranch: true,
              }
            : undefined
        }
      />

      {guardiansTab && (
        <div
          role="tablist"
          aria-label="القسم"
          className="flex w-fit gap-1 rounded-lg bg-muted p-1"
        >
          {(
            [
              ["students", "الطلاب"],
              ["guardians", "أولياء الأمور"],
            ] as const
          ).map(([key, label]) => {
            const active = (key === "guardians") === onGuardians;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchTab(key)}
                className={
                  active
                    ? "h-11 rounded-md bg-background px-5 text-sm font-semibold shadow-sm sm:h-9"
                    : "h-11 rounded-md px-5 text-sm text-muted-foreground hover:text-foreground sm:h-9"
                }
              >
                {label}
              </button>
            );
          })}
        </div>
      )}
      {onGuardians && <GuardiansListTab />}
      <div className="grid gap-3" hidden={onGuardians}>
        <StudentFilterBar
          filters={filters}
          onChange={update}
          onClear={clear}
          activeCount={activeCount}
          canFilterStanding={canFees}
        />
        <QueryState query={students}>
          {(data) => (
            <DataTable
              caption="قائمة الطلاب"
              columns={columns}
              data={data}
              getRowId={(s) => s.id}
              onPageChange={(page) => update({ page })}
              onPageSizeChange={(pageSize) => update({ pageSize })}
              sorting={sorting}
              onSortingChange={(updater) => {
                const next = (
                  typeof updater === "function" ? updater(sorting) : updater
                )[0];
                update({
                  sortBy: next ? (SORT_IDS[next.id] ?? "fullName") : "fullName",
                  sortDir: next?.desc ? "desc" : "asc",
                });
              }}
              enableColumnHiding
              isFetching={students.isFetching}
              onRowClick={(s) => void navigate(`/students/${s.id}`)}
              rowActions={() => [
                {
                  label: "فتح الملف",
                  icon: <EyeIcon />,
                  onSelect: (s) => void navigate(`/students/${s.id}`),
                },
                ...(canUpdate
                  ? [
                      {
                        label: "تعديل البيانات",
                        icon: <PencilIcon />,
                        onSelect: (s: StudentListItem) => setEditingId(s.id),
                      },
                    ]
                  : []),
              ]}
              empty={
                <EmptyState
                  title={
                    isFiltered ? "لا يوجد طلاب مطابقون" : "لا يوجد طلاب بعد"
                  }
                  description={
                    isFiltered
                      ? "غيّر كلمة البحث أو خفّف التصفية."
                      : "سجّل أول طالب في هذا الفرع والعام."
                  }
                  action={
                    isFiltered ? (
                      <Button variant="outline" size="sm" onClick={clear}>
                        مسح البحث والتصفية
                      </Button>
                    ) : undefined
                  }
                />
              }
              renderMobileCard={(s, actions) => (
                <div className="grid gap-3 rounded-xl border bg-card p-4">
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      to={`/students/${s.id}`}
                      className="flex min-w-0 items-center gap-3 rounded-sm focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      <PersonAvatar
                        name={s.fullName}
                        photoAttachmentId={s.photoAttachmentId}
                      />
                      <span className="grid min-w-0">
                        <span className="truncate font-medium">
                          {s.fullName}
                        </span>
                        <span className="text-caption text-muted-foreground">
                          <span className="tabular">{s.studentNumber}</span>
                          {" · "}
                          {classLabel(s)}
                        </span>
                      </span>
                    </Link>
                    {actions}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-small">
                    <PayerLink
                      student={s}
                      className="min-h-11 content-center sm:min-h-0"
                    />
                    <PhoneText
                      value={s.guardianPhone}
                      className="text-muted-foreground"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {allBranches && (
                      <span className="text-caption text-muted-foreground">
                        {branchName(s.branchId)}
                      </span>
                    )}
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
      </div>

      {canCreate && (
        <RegisterFamilySheet
          open={registerOpen}
          onOpenChange={(o) => {
            setRegisterOpen(o);
            if (!o) setRegisterPayer(null);
          }}
          payerGuardianId={registerPayer}
        />
      )}
      <ExportStudentsSheet
        open={exportOpen}
        onOpenChange={setExportOpen}
        filters={filters}
        isFiltered={isFiltered}
      />
      <EditStudentSheet
        studentId={editingId}
        onOpenChange={(open) => !open && setEditingId(null)}
      />
    </PageContainer>
  );
}
