import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { EyeIcon, PencilIcon } from "lucide-react";
import type { StudentFormValues } from "../components/StudentForms";
import CreateStudentModal from "../components/CreateStudentModal";
import StudentInfoModal from "../components/StudentInfoModal";
import EditStudentModal from "../components/EditStudentModal";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { QueryState } from "@/components/ui/query-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { SearchField, Toolbar } from "@/components/ui/toolbar";
import { useGrades, useStudents } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { usePermission } from "@/auth/usePermission";
import { accountStandingLabels, genderLabels } from "@/shared/labels";
import type { StudentListItem } from "@/shared/schemas";

const ALL_GRADES = "all";

/** Server sort keys for the sortable columns. */
const sortKeys = {
  fullName: "fullName",
  studentNumber: "studentNumber",
  class: "grade",
} as const;
type SortableColumn = keyof typeof sortKeys;
const isSortable = (id: string): id is SortableColumn => id in sortKeys;

const classLabel = (s: StudentListItem): string =>
  s.gradeName && s.sectionName ? `${s.gradeName} - ${s.sectionName}` : "—";

/** Bridges the read model to the legacy (Formik) modals until they move to RHF + Zod. */
const studentToFormValues = (s: StudentListItem): StudentFormValues => ({
  name: s.fullName,
  className: classLabel(s),
  birthDate: s.birthDate,
  gender: genderLabels[s.gender],
  phone: s.guardianPhone ?? "",
  parentName: s.guardianName ?? "",
  parentPhone: s.guardianPhone ?? "",
  feesAmount: "",
  feesStatus: accountStandingLabels[s.standing],
});

const Students = () => {
  const [openCreate, setOpenCreate] = useState(false);
  const [openView, setOpenView] = useState(false);
  const [openEdit, setOpenEdit] = useState(false);
  const [selected, setSelected] = useState<StudentListItem | null>(null);

  // The search lives in the URL: the quick search (Ctrl+K) links here.
  const [params, setParams] = useSearchParams();
  const search = params.get("q") ?? "";
  const setSearch = (q: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (q) next.set("q", q);
        else next.delete("q");
        return next;
      },
      { replace: true },
    );

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [gradeId, setGradeId] = useState(ALL_GRADES);
  const [sorting, setSorting] = useState<SortingState>([
    { id: "fullName", desc: false },
  ]);
  const debouncedSearch = useDebouncedValue(search.trim());

  // Back to the first page whenever the result set changes.
  const [prevQuery, setPrevQuery] = useState(debouncedSearch);
  if (prevQuery !== debouncedSearch) {
    setPrevQuery(debouncedSearch);
    setPage(1);
  }

  const canCreate = usePermission("create", "students");
  const canUpdate = usePermission("update", "students");

  const sort = sorting[0];
  const students = useStudents({
    page,
    pageSize,
    search: debouncedSearch || undefined,
    gradeId: gradeId === ALL_GRADES ? undefined : gradeId,
    sortBy: sort && isSortable(sort.id) ? sortKeys[sort.id] : "fullName",
    sortDir: sort?.desc ? "desc" : "asc",
  });

  const grades = useGrades();
  const gradeOptions = useMemo(
    () =>
      (grades.data ?? [])
        .filter((g) => g.archivedAt === null)
        .sort((a, b) => a.order - b.order),
    [grades.data],
  );

  const columns = useMemo<ColumnDef<StudentListItem>[]>(
    () => [
      {
        id: "fullName",
        header: "اسم الطالب",
        enableHiding: false,
        cell: ({ row }) => (
          <span className="font-medium">{row.original.fullName}</span>
        ),
      },
      {
        id: "studentNumber",
        header: "رقم الطالب",
        cell: ({ row }) => (
          <span className="tabular">{row.original.studentNumber}</span>
        ),
      },
      {
        id: "class",
        header: "الصف",
        cell: ({ row }) => classLabel(row.original),
      },
      {
        id: "guardian",
        header: "ولي الأمر",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="grid">
            <span>{row.original.guardianName ?? "—"}</span>
            {row.original.guardianPhone && (
              <span
                dir="ltr"
                className="tabular text-end text-caption text-muted-foreground"
              >
                {row.original.guardianPhone}
              </span>
            )}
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
        cell: ({ row }) => (
          <StatusBadge kind="standing" status={row.original.standing} />
        ),
      },
    ],
    [],
  );

  const view = (s: StudentListItem) => {
    setSelected(s);
    setOpenView(true);
  };
  const edit = (s: StudentListItem) => {
    setSelected(s);
    setOpenEdit(true);
  };

  const filtered = search.trim() !== "" || gradeId !== ALL_GRADES;

  return (
    <div className="grid gap-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="الطلاب"
        description="طلاب الفرع والعام المحددين، مع حالة رسوم كل طالب."
        createAction={
          canCreate
            ? { label: "إضافة طالب", onClick: () => setOpenCreate(true) }
            : undefined
        }
      />

      <QueryState query={students}>
        {(data) => (
          <DataTable
            caption="قائمة الطلاب"
            columns={columns}
            data={data}
            getRowId={(s) => s.id}
            onPageChange={setPage}
            onPageSizeChange={(n) => {
              setPageSize(n);
              setPage(1);
            }}
            sorting={sorting}
            onSortingChange={(updater) => {
              setSorting(updater);
              setPage(1);
            }}
            enableColumnHiding
            isFetching={students.isFetching}
            rowActions={() => [
              { label: "عرض", icon: <EyeIcon />, onSelect: view },
              ...(canUpdate
                ? [{ label: "تعديل", icon: <PencilIcon />, onSelect: edit }]
                : []),
            ]}
            toolbar={
              <Toolbar>
                <SearchField
                  label="بحث بالاسم أو الرقم أو هاتف ولي الأمر"
                  value={search}
                  onChange={setSearch}
                />
                <Select
                  value={gradeId}
                  onValueChange={(v) => {
                    setGradeId(v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger aria-label="الصف" className="w-44 bg-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_GRADES}>كل الصفوف</SelectItem>
                    {gradeOptions.map((g) => (
                      <SelectItem key={g.id} value={g.id}>
                        {g.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Toolbar>
            }
            empty={
              <EmptyState
                title={filtered ? "لا يوجد طلاب مطابقون" : "لا يوجد طلاب بعد"}
                description={
                  filtered
                    ? "جرّب كلمة بحث أخرى أو صفاً آخر."
                    : "سجّل أول طالب في هذا الفرع والعام."
                }
                action={
                  filtered ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSearch("");
                        setGradeId(ALL_GRADES);
                      }}
                    >
                      مسح البحث والتصفية
                    </Button>
                  ) : undefined
                }
              />
            }
            renderMobileCard={(s, actions) => (
              <div className="grid gap-3 rounded-xl border bg-card p-4">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => view(s)}
                    className="grid text-start"
                  >
                    <span className="font-medium">{s.fullName}</span>
                    <span className="tabular text-caption text-muted-foreground">
                      {s.studentNumber}، {classLabel(s)}
                    </span>
                  </button>
                  {actions}
                </div>
                <div className="flex flex-wrap gap-2">
                  <StatusBadge kind="student" status={s.status} />
                  <StatusBadge kind="standing" status={s.standing} />
                </div>
              </div>
            )}
          />
        )}
      </QueryState>

      <CreateStudentModal
        open={openCreate}
        onClose={() => setOpenCreate(false)}
        onSubmit={(v) => {
          // Legacy form: not wired to useRegisterStudent until it moves to RHF + Zod.
          console.log("create student", v);
          setOpenCreate(false);
        }}
      />

      {selected && (
        <StudentInfoModal
          open={openView}
          onClose={() => setOpenView(false)}
          student={studentToFormValues(selected)}
        />
      )}

      {selected && (
        <EditStudentModal
          open={openEdit}
          onClose={() => setOpenEdit(false)}
          initialValues={studentToFormValues(selected)}
          onSubmit={(v) => {
            // Legacy form: not wired to useUpdateStudent until it moves to RHF + Zod.
            console.log("edit student", v);
            setOpenEdit(false);
          }}
        />
      )}
    </div>
  );
};

export default Students;
