import type { CellContext } from "@tanstack/react-table";
import type { StudentFormValues } from "../components/StudentForms";
import type { Student } from "@/shared/types/people";
import { useState } from "react";
import StudentsFilter from "../components/StudentsFilter";
import StudentsTable from "../components/StudentsTable";
import Title from "../components/Title";
import CreateStudentModal from "../components/CreateStudentModal";
import StudentInfoModal from "../components/StudentInfoModal";
import EditStudentModal from "../components/EditStudentModal";

const studentToFormValues = (s: Student): StudentFormValues => ({
  name: s.name,
  className: s.class,
  birthDate: "",
  gender: s.gender,
  phone: s.phone,
  parentName: s.parent,
  parentPhone: "",
  feesAmount: "",
  feesStatus: s.fees,
});

const Students = () => {
  const [openCreate, setOpenCreate] = useState(false);
  const [openView, setOpenView] = useState(false);
  const [openEdit, setOpenEdit] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);

  const handleView = (student: Student) => {
    setSelectedStudent(student);
    setOpenView(true);
  };

  const handleEdit = (student: Student) => {
    setSelectedStudent(student);
    setOpenEdit(true);
  };

  const columns = [
    {
      accessorKey: "name",
      header: "اسم الطالب",
    },

    {
      accessorKey: "class",
      header: "الفصل",
    },

    {
      accessorKey: "fees",
      header: "الرسوم",
    },

    {
      id: "actions",
      header: "إجراءات",
      cell: ({ row }: CellContext<Student, unknown>) => (
        <div className="flex gap-2">
          <button
            onClick={() => handleView(row.original)}
            className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"
          >
            عرض
          </button>
          <button
            onClick={() => handleEdit(row.original)}
            className="rounded-2xl border border-slate-200 bg-emerald-600 px-3 py-2 text-sm text-white"
          >
            تعديل
          </button>
        </div>
      ),
    },
  ];

  const students = [
    {
      id: 1,
      name: "أحمد محمد علي",
      class: "الصف الأول أ",
      gender: "ذكر",
      age: 7,
      attendance: "95%",
      fees: "مدفوعة",
      parent: "محمد علي",
      phone: "01501248489",
    },
    {
      id: 2,
      name: "سارة أحمد حسن",
      class: "الصف الثاني ب",
      gender: "أنثى",
      age: 8,
      attendance: "91%",
      fees: "متأخرة",
      parent: "أحمد حسن",
      phone: "01125478963",
    },
    {
      id: 3,
      name: "خالد عبد الله",
      class: "الصف الثالث أ",
      gender: "ذكر",
      age: 9,
      attendance: "88%",
      fees: "مدفوعة",
      parent: "عبد الله حسن",
      phone: "01254789632",
    },
    {
      id: 4,
      name: "مريم يوسف",
      class: "الصف الرابع أ",
      gender: "أنثى",
      age: 10,
      attendance: "98%",
      fees: "مدفوعة",
      parent: "يوسف إبراهيم",
      phone: "01078965412",
    },
    {
      id: 5,
      name: "محمد عثمان",
      class: "الصف الخامس ب",
      gender: "ذكر",
      age: 11,
      attendance: "82%",
      fees: "متأخرة",
      parent: "عثمان محمد",
      phone: "01569874521",
    },
    {
      id: 6,
      name: "نور الدين أحمد",
      class: "الصف السادس أ",
      gender: "ذكر",
      age: 12,
      attendance: "96%",
      fees: "مدفوعة",
      parent: "أحمد نور",
      phone: "01145789635",
    },
    {
      id: 7,
      name: "سلمى عبد الرحمن",
      class: "الصف الأول ب",
      gender: "أنثى",
      age: 7,
      attendance: "89%",
      fees: "مدفوعة",
      parent: "عبد الرحمن علي",
      phone: "01236987451",
    },
    {
      id: 8,
      name: "علي حسن",
      class: "الصف الثاني أ",
      gender: "ذكر",
      age: 8,
      attendance: "93%",
      fees: "متأخرة",
      parent: "حسن عمر",
      phone: "01023698745",
    },
  ];
  return (
    <main className="container">
      <Title
        title="الطلاب"
        desc=" قم بادراة ومتابعة جميع طلابك في مختلف الصفوف من مكان واحد"
        page="طالب"
        onCreate={() => setOpenCreate(true)}
      />
      <div className="my-10 overflow-hidden rounded-xl border border-slate-200 bg-white shadow">
        <StudentsFilter />
        <StudentsTable columns={columns} data={students} />
      </div>

      <CreateStudentModal
        open={openCreate}
        onClose={() => setOpenCreate(false)}
        onSubmit={(v) => {
          console.log("create student", v);
          setOpenCreate(false);
        }}
      />

      {selectedStudent && (
        <StudentInfoModal
          open={openView}
          onClose={() => setOpenView(false)}
          student={studentToFormValues(selectedStudent)}
        />
      )}

      {selectedStudent && (
        <EditStudentModal
          open={openEdit}
          onClose={() => setOpenEdit(false)}
          initialValues={studentToFormValues(selectedStudent)}
          onSubmit={(v) => {
            console.log("edit student", v);
            setOpenEdit(false);
          }}
        />
      )}
    </main>
  );
};

export default Students;
