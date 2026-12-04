import ClassCard from "../components/ClassCard";
import Title from "../components/Title";
import { QueryState } from "@/components/ui/query-state";
import { useSections } from "@/hooks/queries";

const Classes = () => {
  const sections = useSections({ pageSize: 100 });

  return (
    <main className="container">
      <Title
        title="الصفوف"
        desc=" قم بادراة ومتابعة جميع صفوف المدرسة من مكان واحد"
        page="صف"
      />
      <div className="py-10">
        <QueryState
          query={sections}
          isEmpty={(d) => d.total === 0}
          emptyText="لا توجد فصول في هذه السنة"
        >
          {(data) => (
            <div className="grid gap-5 md:grid-cols-3">
              {data.items.map((s) => (
                <ClassCard
                  key={s.id}
                  name={`${s.gradeName} - ${s.name}`}
                  capacity={s.capacity}
                  count={s.activeCount}
                  mentor={s.homeroomName}
                  room={s.room}
                  branchName={s.branchName}
                  stageOrder={s.stageOrder}
                />
              ))}
            </div>
          )}
        </QueryState>
      </div>
    </main>
  );
};

export default Classes;
