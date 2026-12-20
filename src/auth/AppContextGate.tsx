import { useEffect, type ReactNode } from "react";
import { Navigate } from "react-router";
import { hasSchoolScope } from "@/shared/permissions";
import { registerCurrencies } from "@/shared/money";
import { dataSource } from "@/services";
import { isAppError } from "@/shared/errors";
import { ALL_BRANCHES, useAppContext } from "@/stores/appContext";
import {
  useAcademicYears,
  useBranches,
  useCurrencies,
  useDemoUsers,
  useMe,
} from "@/hooks/queries";
import { QueryState } from "@/components/ui/query-state";
import { branchModeOf } from "@/hooks/useBranchMode";
import { ChangePasswordScreen } from "./ChangePasswordScreen";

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

  const demoUsers = useDemoUsers(isMock);
  const me = useMe();
  const branches = useBranches();
  const years = useAcademicYears();
  const currencies = useCurrencies();

  // A stored user that no longer exists or is disabled (a reset database, an
  // account turned off) must not strand the app on an error: fall back to the
  // first demo user (DEC-031). `unauthenticated` from `me` means the same.
  const stale =
    isMock &&
    currentUserId !== null &&
    ((demoUsers.data !== undefined &&
      !demoUsers.data.some((u) => u.id === currentUserId)) ||
      (isAppError(me.error) && me.error.code === "unauthenticated"));
  useEffect(() => {
    const first = demoUsers.data?.[0];
    if (!isMock || !first) return;
    if (currentUserId === null || stale) setCurrentUser(first.id);
  }, [currentUserId, stale, demoUsers.data, setCurrentUser]);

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
    // One branch: it is the context, even for those who see the whole school
    // (DEC-032), so what needs a branch (registering, collecting) just works.
    const { only } = branchModeOf(branches.data);
    if (only) {
      if (branch !== only.id) setBranch(only.id);
      return;
    }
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

  // With the API there is no demo user to fall back to: no session, no app.
  if (
    !isMock &&
    (currentUserId === null ||
      (isAppError(me.error) && me.error.code === "unauthenticated"))
  )
    return <Navigate to="/login" replace />;

  if (isMock && (currentUserId === null || stale)) {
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
      {(user) =>
        user.mustChangePassword ? (
          <ChangePasswordScreen />
        ) : (
          <QueryState
            query={branches}
            loading={<Shell>جارٍ تحميل الفروع…</Shell>}
          >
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
        )
      }
    </QueryState>
  );
}

const Shell = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-dvh items-center justify-center bg-background text-body text-muted-foreground">
    {children}
  </div>
);
