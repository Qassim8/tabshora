import ClassCard from "../components/ClassCard";
import CreateNewBtn from "../components/CreateNewBtn";
import Title from "../components/Title";

export type Class = {
  id?: number | string;
  name: string;
  mentor: string;
  capacity: number;
  count: number;
  time: string;
  room: string;
  grade: string;
};

const Classes = () => {
  const classes: Class[] = [
    {
      id: 1,
      name: "الصف الأول - أ",
      mentor: "أحمد محمد",
      capacity: 35,
      count: 31,
      time: "08:00 ص - 01:00 م",
      room: "A101",
      grade: "ابتدائي",
    },
    {
      id: 2,
      name: "الصف الأول - ب",
      mentor: "سارة علي",
      capacity: 35,
      count: 28,
      time: "08:00 ص - 01:00 م",
      room: "A102",
      grade: "متوسط",
    },
    {
      id: 3,
      name: "الصف الثاني - أ",
      mentor: "محمد عبد الرحمن",
      capacity: 40,
      count: 37,
      time: "08:30 ص - 01:30 م",
      room: "B201",
      grade: "ثانوي",
    },
    {
      id: 4,
      name: "الصف الثاني - ب",
      mentor: "فاطمة خالد",
      capacity: 40,
      count: 34,
      time: "08:30 ص - 01:30 م",
      room: "B202",
      grade: "متوسط",
    },
    {
      id: 5,
      name: "الصف الثالث - أ",
      mentor: "يوسف حسن",
      capacity: 30,
      count: 27,
      time: "09:00 ص - 02:00 م",
      room: "C301",
      grade: "ابتدائي",
    },
    {
      id: 6,
      name: "الصف الثالث - ب",
      mentor: "مريم أحمد",
      capacity: 30,
      count: 25,
      time: "09:00 ص - 02:00 م",
      room: "C302",
      grade: "ثانوي",
    },
    {
      id: 7,
      name: "الصف الرابع - أ",
      mentor: "خالد إبراهيم",
      capacity: 35,
      count: 33,
      time: "08:00 ص - 01:00 م",
      room: "D401",
      grade: "ثانوي",
    },
    {
      id: 8,
      name: "الصف الخامس - أ",
      mentor: "نور الهدى عثمان",
      capacity: 30,
      count: 22,
      time: "08:00 ص - 01:00 م",
      room: "E501",
      grade: "ابتدائي",
    },
  ];
  return (
    <main className="container">
      <Title
        title="الصفوف"
        desc=" قم بادراة ومتابعة جميع صفوف المدرسة من مكان واحد"
        page="صف"
      />
      <div className="grid md:grid-cols-3 gap-5 py-10">
        {classes.map(
          ({ id, name, capacity, count, mentor, room, time, grade }) => (
            <ClassCard
              key={id}
              name={name}
              capacity={capacity}
              count={count}
              mentor={mentor}
              room={room}
              time={time}
              grade={grade}
            />
          ),
        )}
      </div>
    </main>
  );
};

export default Classes;
