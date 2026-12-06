import { useEffect, type ReactNode } from "react";
import { hasSchoolScope } from "@/shared/permissions";
import { registerCurrencies } from "@/shared/money";
import { dataSource } from "@/services";
import { ALL_BRANCHES, useAppContext } from "@/stores/appContext";
import {
  useAcademicYears,
  useBranches,
  useCurrencies,
  useDemoUsers,
  useMe,
} from "@/hooks/queries";
import { QueryState } from "@/components/ui/query-state";

const isMock = dataSource === "mock";

/**
 * Resolves the working context before any page renders: acting user (mock),
 * a branch the user may access (or "all" for school scope), and a valid
 * academic year. Also loads the currency catalog for money formatting.
 */
export function AppContextGate({ children }: { children: ReactNode }) {
  const {
    currentUserId,
    branch,
    academicYearId,
    setCurrentUser,
    setBranch,
    setAcademicYear,
  } = useAppContext();

  const demoUsers = useDemoUsers(isMock && currentUserId === null);
  const me = useMe();
  const branches = useBranches();
  const years = useAcademicYears();
  const currencies = useCurrencies();

  useEffect(() => {
    const first = demoUsers.data?.[0];
    if (isMock && currentUserId === null && first) setCurrentUser(first.id);
  }, [currentUserId, demoUsers.data, setCurrentUser]);

  useEffect(() => {
    if (currencies.data) registerCurrencies(currencies.data);
  }, [currencies.data]);

  useEffect(() => {
    if (!years.data) return;
    if (!years.data.some((y) => y.id === academicYearId)) {
      const current = years.data.find((y) => y.isCurrent) ?? years.data[0];
      if (current) setAcademicYear(current.id);
    }
  }, [years.data, academicYearId, setAcademicYear]);

  useEffect(() => {
    if (!branches.data || !me.data) return;
    const schoolWide = hasSchoolScope(me.data.grants);
    const valid =
      branch === ALL_BRANCHES
        ? schoolWide
        : branches.data.some((b) => b.id === branch);
    if (!valid) {
      const fallback = schoolWide ? ALL_BRANCHES : branches.data[0]?.id;
      if (fallback) setBranch(fallback);
    }
  }, [branches.data, me.data, branch, setBranch]);

  if (isMock && currentUserId === null) {
    return (
      <Shell>
        {demoUsers.isError
          ? "تعذّر تحميل المستخدمين التجريبيين"
          : "جارٍ التحميل…"}
      </Shell>
    );
  }

  return (
    <QueryState query={me} loading={<Shell>جارٍ تحميل بيانات المستخدم…</Shell>}>
      {(user) => (
        <QueryState query={branches} loading={<Shell>جارٍ تحميل الفروع…</Shell>}>
          {(list) => {
            // A school still being set up has no branch and no year yet: whoever
            // sees the whole school gets in to create them (the setup screens).
            const schoolWide = hasSchoolScope(user.grants);
            const noYearsYet = years.data?.length === 0;
            if (list.length === 0 && !schoolWide)
              return <Shell>لا يوجد فرع مسموح لك بالوصول إليه.</Shell>;
            if (branch === null || (academicYearId === null && !noYearsYet))
              return <Shell>جارٍ تهيئة السياق…</Shell>;
            return children;
          }}
        </QueryState>
      )}
    </QueryState>
  );
}

const Shell = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-dvh items-center justify-center bg-background text-body text-muted-foreground">
    {children}
  </div>
);
