import ClassCard from "../components/ClassCard";
import { PageHeader } from "@/components/ui/page-header";
import { QueryState } from "@/components/ui/query-state";
import { useSections } from "@/hooks/queries";

const Classes = () => {
  const sections = useSections({ pageSize: 100 });

  return (
    <div className="grid gap-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="الصفوف والشعب"
        description="شعب العام الدراسي المحدد، مع معلم الفصل وعدد الطلاب."
      />
      <div>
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
    </div>
  );
};

export default Classes;
