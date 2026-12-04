import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import type { StudentFormValues } from "../components/StudentForms";
import StudentsFilter from "../components/StudentsFilter";
import StudentsTable from "../components/StudentsTable";
import Title from "../components/Title";
import CreateStudentModal from "../components/CreateStudentModal";
import StudentInfoModal from "../components/StudentInfoModal";
import EditStudentModal from "../components/EditStudentModal";
import { QueryState } from "@/components/ui/query-state";
import { useGrades, useStudents } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { usePermission } from "@/auth/usePermission";
import { accountStandingLabels, genderLabels } from "@/shared/labels";
import type { StudentListItem } from "@/shared/schemas";

const PAGE_SIZE = 10;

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

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [gradeId, setGradeId] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim());

  const canCreate = usePermission("create", "students");
  const canUpdate = usePermission("update", "students");

  const students = useStudents({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    gradeId: gradeId || undefined,
  });
  const grades = useGrades();
  const gradeOptions = useMemo(
    () =>
      (grades.data ?? [])
        .filter((g) => g.archivedAt === null)
        .sort((a, b) => a.order - b.order)
        .map((g) => ({ id: g.id, name: g.name })),
    [grades.data],
  );

  const columns = useMemo<ColumnDef<StudentListItem>[]>(
    () => [
      { accessorKey: "fullName", header: "اسم الطالب" },
      {
        id: "class",
        header: "الفصل",
        cell: ({ row }) => classLabel(row.original),
      },
      {
        id: "fees",
        header: "الرسوم",
        cell: ({ row }) => accountStandingLabels[row.original.standing],
      },
      {
        id: "actions",
        header: "إجراءات",
        cell: ({ row }) => (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setSelected(row.original);
                setOpenView(true);
              }}
              className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"
            >
              عرض
            </button>
            {canUpdate && (
              <button
                type="button"
                onClick={() => {
                  setSelected(row.original);
                  setOpenEdit(true);
                }}
                className="rounded-2xl border border-slate-200 bg-emerald-600 px-3 py-2 text-sm text-white"
              >
                تعديل
              </button>
            )}
          </div>
        ),
      },
    ],
    [canUpdate],
  );

  return (
    <main className="container">
      <Title
        title="الطلاب"
        desc=" قم بادراة ومتابعة جميع طلابك في مختلف الصفوف من مكان واحد"
        page="طالب"
        onCreate={canCreate ? () => setOpenCreate(true) : undefined}
      />
      <div className="my-10 overflow-hidden rounded-xl border border-slate-200 bg-white shadow">
        <StudentsFilter
          search={search}
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          gradeId={gradeId}
          onGradeChange={(v) => {
            setGradeId(v);
            setPage(1);
          }}
          grades={gradeOptions}
        />
        <QueryState
          query={students}
          isEmpty={(d) => d.total === 0}
          emptyText="لا يوجد طلاب مطابقون"
        >
          {(data) => (
            <StudentsTable
              columns={columns}
              data={data.items}
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              onPageChange={setPage}
              isFetching={students.isFetching}
            />
          )}
        </QueryState>
      </div>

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
    </main>
  );
};

export default Students;
