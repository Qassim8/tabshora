import { BarList } from "@/components/charts/BarList";
import { ColumnsChart } from "@/components/charts/ColumnsChart";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { StatCard } from "@/components/ui/stat-card";
import { useStudentsDashboard } from "@/hooks/queries";
import { monthNameAr } from "@/shared/dates";
import type { StudentsDashboard } from "@/shared/schemas";
import { More, Nothing, Pair, TileLink } from "./parts";

const split = (boys: number, girls: number) =>
  `ذكور: ${boys} · إناث: ${girls}`;

/** How many students there are now; opens the list. */
export function StudentsTile() {
  const figures = useStudentsDashboard();
  return (
    <TileLink to="/students">
      <StatCard
        label="عدد الطلاب"
        loading={figures.isPending}
        value={figures.data?.active ?? "—"}
        hint={figures.data && split(figures.data.boys, figures.data.girls)}
      />
    </TileLink>
  );
}

/** Who came this year, and in one line who left. */
export function NewStudentsTile({ withLeavers }: { withLeavers?: boolean }) {
  const figures = useStudentsDashboard();
  const d = figures.data;
  return (
    <StatCard
      label="طلاب جدد هذا العام"
      loading={figures.isPending}
      value={d?.fresh ?? "—"}
      hint={
        withLeavers
          ? d && `انسحبوا هذا العام: ${d.withdrawn}`
          : "لم يدرسوا في عام سابق"
      }
    />
  );
}

/** New and withdrawn this year, beside the number of students. */
export function MovementTiles() {
  const figures = useStudentsDashboard();
  const d = figures.data;
  return (
    <>
      <NewStudentsTile />
      <StatCard
        label="انسحبوا هذا العام"
        loading={figures.isPending}
        value={d?.withdrawn ?? "—"}
        hint={d && `الشعب: ${d.sections}`}
      />
    </>
  );
}

export function StudentCharts() {
  const figures = useStudentsDashboard();
  return (
    <QueryState query={figures}>
      {(d) => (
        <Pair>
          <ByGrade figures={d} />
          <PageSection
            title="عدد الطلاب شهراً بشهر"
            description="المسجلون في آخر يوم من كل شهر"
          >
            <ColumnsChart
              caption="عدد الطلاب شهراً بشهر"
              rowHeader="الشهر"
              whole
              series={[{ label: "الطلاب", color: "var(--chart-1)" }]}
              columns={d.byMonth.map((m) => ({
                id: m.month,
                label: monthNameAr(m.month),
                title: monthNameAr(m.month, true),
                values: [m.count],
              }))}
              format={(n) => n}
              emptyText="لا طلاب مسجلين في هذا العام بعد."
            />
          </PageSection>
        </Pair>
      )}
    </QueryState>
  );
}

function ByGrade({ figures: d }: { figures: StudentsDashboard }) {
  return (
    <PageSection
      title="الطلاب حسب الصف"
      actions={<More to="/students">قائمة الطلاب</More>}
    >
      {d.byGrade.length === 0 ? (
        <Nothing>لا طلاب مسجلين في هذا العام بعد.</Nothing>
      ) : (
        <BarList
          parts={[
            { label: "ذكور", color: "var(--chart-3)" },
            { label: "إناث", color: "var(--chart-4)" },
          ]}
          rows={d.byGrade.map((g) => ({
            id: g.gradeId,
            label: g.name,
            value: g.boys + g.girls,
            note: split(g.boys, g.girls),
            amounts: [g.boys, g.girls],
          }))}
        />
      )}
    </PageSection>
  );
}
