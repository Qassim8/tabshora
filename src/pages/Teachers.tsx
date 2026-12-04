import type { TeacherFormValues } from "../components/TeacherForms";
import type { Teacher } from "@/shared/types/people";
import { useState } from "react";
import TeachersFilter from "../components/TeachersFilter";
import TeacherCard from "../components/TeacherCard";
import Title from "../components/Title";
import CreateTeacherModal from "../components/CreateTeacherModal";
import TeacherInfoModal from "../components/TeacherInfoModal";
import EditTeacherModal from "../components/EditTeacherModal";

const teacherToFormValues = (t: Teacher): TeacherFormValues => ({
  name: t.name,
  email: t.email,
  phone: t.phone,
  specialist: t.specialist,
  joined: t.joined,
  experience: String(t.experience),
});

const Teachers = () => {
  const [openCreate, setOpenCreate] = useState(false);
  const [openView, setOpenView] = useState(false);
  const [openEdit, setOpenEdit] = useState(false);
  const [selectedTeacher, setSelectedTeacher] = useState<Teacher | null>(null);

  const handleView = (teacher: Teacher) => {
    setSelectedTeacher(teacher);
    setOpenView(true);
  };

  const handleEdit = (teacher: Teacher) => {
    setSelectedTeacher(teacher);
    setOpenEdit(true);
  };

  const teachers: Teacher[] = [
    {
      id: 1,
      name: "أحمد محمد علي",
      specialist: "رياضيات",
      classes: ["الصف الأول أ", "الصف الثاني أ"],
      email: "ahmed.math@tabshora.com",
      phone: "01501234567",
      joined: "2021-08-15",
      experience: 6,
    },

    {
      id: 2,
      name: "سارة حسن عبد الله",
      specialist: "اللغة العربية",
      classes: ["الصف الثالث أ", "الصف الرابع ب"],
      email: "sarah.arabic@tabshora.com",
      phone: "01123456789",
      joined: "2020-03-10",
      experience: 8,
    },

    {
      id: 3,
      name: "محمد إبراهيم يوسف",
      specialist: "العلوم",
      classes: ["الصف الخامس أ", "الصف السادس أ"],
      email: "mohamed.science@tabshora.com",
      phone: "01234567891",
      joined: "2022-01-05",
      experience: 4,
    },

    {
      id: 4,
      name: "مريم خالد عثمان",
      specialist: "اللغة الإنجليزية",
      classes: ["الصف الأول ب", "الصف الثاني ب"],
      email: "mariam.english@tabshora.com",
      phone: "01098765432",
      joined: "2019-09-20",
      experience: 10,
    },

    {
      id: 5,
      name: "خالد عبد الرحمن",
      specialist: "التربية الإسلامية",
      classes: ["الصف الثالث ب", "الصف الرابع أ"],
      email: "khaled.islamic@tabshora.com",
      phone: "01599887766",
      joined: "2023-02-12",
      experience: 3,
    },

    {
      id: 6,
      name: "نور الدين أحمد",
      specialist: "الجغرافيا",
      classes: ["الصف الخامس ب", "الصف السادس ب"],
      email: "nour.geo@tabshora.com",
      phone: "01155667788",
      joined: "2018-06-30",
      experience: 12,
    },

    {
      id: 7,
      name: "سلمى يوسف إبراهيم",
      specialist: "الحاسوب",
      classes: ["الصف الأول أ", "الصف الثاني أ"],
      email: "salma.it@tabshora.com",
      phone: "01277889911",
      joined: "2021-11-18",
      experience: 5,
    },

    {
      id: 8,
      name: "عبد الله عمر حسن",
      specialist: "الفيزياء",
      classes: ["الصف الخامس أ", "الصف السادس أ"],
      email: "abdullah.physics@tabshora.com",
      phone: "01044556677",
      joined: "2017-04-22",
      experience: 14,
    },
  ];
  return (
    <main className="container">
      <Title
        title="المعلمين"
        desc=" قم بادراة ومتابعة جميع معلمي المدرسة من مكان واحد"
        page="معلم"
        onCreate={() => setOpenCreate(true)}
      />
      <div className="pt-10">
        <TeachersFilter />
      </div>
      <div className="grid gap-5 py-10 md:grid-cols-3">
        {teachers.map((t) => (
          <div key={t.id}>
            <TeacherCard
              name={t.name}
              email={t.email}
              experience={t.experience}
              phone={t.phone}
              specialist={t.specialist}
              joined={t.joined}
              classes={t.classes}
            />
            <div className="mt-3 flex gap-2">
              <button
                onClick={() => handleView(t)}
                className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"
              >
                عرض
              </button>
              <button
                onClick={() => handleEdit(t)}
                className="rounded-2xl border border-slate-200 bg-emerald-600 px-3 py-2 text-sm text-white"
              >
                تعديل
              </button>
            </div>
          </div>
        ))}
      </div>

      <CreateTeacherModal
        open={openCreate}
        onClose={() => setOpenCreate(false)}
        onSubmit={(v) => {
          console.log("create teacher", v);
          setOpenCreate(false);
        }}
      />

      {selectedTeacher && (
        <TeacherInfoModal
          open={openView}
          onClose={() => setOpenView(false)}
          teacher={teacherToFormValues(selectedTeacher)}
        />
      )}

      {selectedTeacher && (
        <EditTeacherModal
          open={openEdit}
          onClose={() => setOpenEdit(false)}
          initialValues={teacherToFormValues(selectedTeacher)}
          onSubmit={(v) => {
            console.log("edit teacher", v);
            setOpenEdit(false);
          }}
        />
      )}
    </main>
  );
};

export default Teachers;
