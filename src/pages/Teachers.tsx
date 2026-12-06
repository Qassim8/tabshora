import { PageContainer } from "@/components/ui/page-container";
import { useMemo, useState } from "react";
import type { TeacherFormValues } from "../components/TeacherForms";
import TeachersFilter from "../components/TeachersFilter";
import TeacherCard from "../components/TeacherCard";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import CreateTeacherModal from "../components/CreateTeacherModal";
import TeacherInfoModal from "../components/TeacherInfoModal";
import EditTeacherModal from "../components/EditTeacherModal";
import { QueryState } from "@/components/ui/query-state";
import { useEmployees } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { usePermission } from "@/auth/usePermission";
import { yearsBetween } from "@/shared/dates";
import { useToday } from "@/hooks/useToday";
import type { EmployeeListItem, IsoDate } from "@/shared/schemas";

/** One page is enough for a single school; paging is a later UI decision. */
const PAGE_SIZE = 100;

const experienceOf = (t: EmployeeListItem, today: IsoDate): number =>
  yearsBetween(t.hireDate, today);

/** Bridges the read model to the legacy (Formik) modals until they move to RHF + Zod. */
const teacherToFormValues = (
  t: EmployeeListItem,
  today: IsoDate,
): TeacherFormValues => ({
  name: t.fullName,
  email: t.email ?? "",
  phone: t.phone ?? "",
  specialist: t.specialty ?? "",
  joined: t.hireDate,
  experience: String(experienceOf(t, today)),
});

const Teachers = () => {
  const [openCreate, setOpenCreate] = useState(false);
  const [openView, setOpenView] = useState(false);
  const [openEdit, setOpenEdit] = useState(false);
  const [selected, setSelected] = useState<EmployeeListItem | null>(null);

  const [search, setSearch] = useState("");
  const [specialty, setSpecialty] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim());
  const today = useToday();

  const canCreate = usePermission("create", "employees");
  const canUpdate = usePermission("update", "employees");

  const teachers = useEmployees({
    kind: "teacher",
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    specialty: specialty || undefined,
  });
  // Unfiltered list for the specialty options (cached, cheap in the mock).
  const allTeachers = useEmployees({ kind: "teacher", pageSize: 200 });
  const specialties = useMemo(
    () =>
      [
        ...new Set(
          (allTeachers.data?.items ?? []).flatMap((t) =>
            t.specialty ? [t.specialty] : [],
          ),
        ),
      ].sort((a, b) => a.localeCompare(b, "ar")),
    [allTeachers.data],
  );

  return (
    <PageContainer>
      <PageHeader
        title="المعلمون"
        description="معلمو الفرع المحدد وتخصصاتهم والشعب المسندة إليهم."
        createAction={
          canCreate
            ? { label: "إضافة معلم", onClick: () => setOpenCreate(true) }
            : undefined
        }
      />
      <div>
        <TeachersFilter
          search={search}
          onSearchChange={setSearch}
          specialty={specialty}
          onSpecialtyChange={setSpecialty}
          specialties={specialties}
        />
      </div>
      <div>
        <QueryState
          query={teachers}
          isEmpty={(d) => d.total === 0}
          emptyText="لا يوجد معلمون مطابقون"
        >
          {(data) => (
            <div
              className={`grid gap-5 md:grid-cols-3 ${teachers.isFetching ? "opacity-60" : ""}`}
              aria-busy={teachers.isFetching}
            >
              {data.items.map((t) => (
                <div key={t.id}>
                  <TeacherCard
                    name={t.fullName}
                    email={t.email}
                    experienceYears={experienceOf(t, today)}
                    phone={t.phone}
                    specialty={t.specialty}
                    hireDate={t.hireDate}
                    classes={t.sections}
                  />
                  <div className="mt-3 flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelected(t);
                        setOpenView(true);
                      }}
                    >
                      عرض
                    </Button>
                    {canUpdate && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setSelected(t);
                          setOpenEdit(true);
                        }}
                      >
                        تعديل
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </QueryState>
      </div>

      <CreateTeacherModal
        open={openCreate}
        onClose={() => setOpenCreate(false)}
        onSubmit={(v) => {
          // Legacy form: not wired to a mutation until it moves to RHF + Zod.
          console.log("create teacher", v);
          setOpenCreate(false);
        }}
      />

      {selected && (
        <TeacherInfoModal
          open={openView}
          onClose={() => setOpenView(false)}
          teacher={teacherToFormValues(selected, today)}
        />
      )}

      {selected && (
        <EditTeacherModal
          open={openEdit}
          onClose={() => setOpenEdit(false)}
          initialValues={teacherToFormValues(selected, today)}
          onSubmit={(v) => {
            // Legacy form: not wired to a mutation until it moves to RHF + Zod.
            console.log("edit teacher", v);
            setOpenEdit(false);
          }}
        />
      )}
    </PageContainer>
  );
};

export default Teachers;
