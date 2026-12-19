import { useState } from "react";
import { useSearchParams } from "react-router";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { QueryState } from "@/components/ui/query-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePermission } from "@/auth/usePermission";
import {
  useAcademicYears,
  useBranches,
  useFinanceSettings,
  useSchoolSettings,
} from "@/hooks/queries";
import type { CurrencyCode } from "@/shared/schemas";
import { toBranchFilter, useAppContext } from "@/stores/appContext";
import { ApplyPriceListSheet } from "@/features/families/components/ApplyPriceListSheet";
import { FeeItemsSection } from "../components/FeeItemsSection";
import { MessagesSection } from "../components/MessagesSection";
import { PoliciesSection } from "../components/PoliciesSection";
import { PresetsSection } from "../components/PresetsSection";
import { PriceListSection } from "../components/PriceListSection";

const TABS = ["items", "prices", "presets", "policies", "messages"] as const;
type Tab = (typeof TABS)[number];
const isTab = (v: string | null): v is Tab =>
  (TABS as readonly string[]).includes(v ?? "");

/**
 * /settings/finance (owner, DEC-025/027): fee items, the price list per
 * branch and year, ready-made discounts and the finance policies.
 */
export default function FinanceSettingsPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab");
  const tab: Tab = isTab(raw) ? raw : "items";
  const settings = useFinanceSettings();
  const years = useAcademicYears();
  const branches = useBranches();
  const school = useSchoolSettings();
  const yearId = useAppContext((s) => s.academicYearId);
  const contextBranchId = useAppContext((s) => toBranchFilter(s.branch));
  const canEdit = usePermission("update", "finance_settings");
  const canApply = usePermission("update", "fees");
  const [applying, setApplying] = useState(false);

  const schoolCurrency = school.data?.referenceCurrency ?? "";
  const currencies: CurrencyCode[] = [
    ...new Set(
      [
        schoolCurrency,
        ...(branches.data ?? []).map((b) => b.operatingCurrency),
      ].filter((c): c is CurrencyCode => Boolean(c)),
    ),
  ];

  const setTab = (t: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (t === "items") next.delete("tab");
        else next.set("tab", t);
        return next;
      },
      { replace: true },
    );

  return (
    <PageContainer>
      <PageHeader
        title="إعدادات المالية"
        description="أنواع الرسوم وأسعار الصفوف، والخصومات الجاهزة، وسياسات الانسحاب والاسترداد، ورسائل واتساب."
        breadcrumb={[{ label: "الإعدادات", to: "/settings" }]}
      />
      <QueryState query={settings}>
        {(s) => (
          <Tabs value={tab} onValueChange={setTab}>
            <div className="overflow-x-auto">
              <TabsList variant="line" aria-label="أقسام إعدادات المالية">
                <TabsTrigger value="items">أنواع الرسوم</TabsTrigger>
                <TabsTrigger value="prices">أسعار الصفوف</TabsTrigger>
                <TabsTrigger value="presets">الخصومات الجاهزة</TabsTrigger>
                <TabsTrigger value="policies">السياسات</TabsTrigger>
                <TabsTrigger value="messages">رسائل واتساب</TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value="items">
              <FeeItemsSection items={s.feeItems} canEdit={canEdit} />
            </TabsContent>
            <TabsContent value="prices">
              {yearId && (
                <QueryState query={years}>
                  {(yearRows) => (
                    <QueryState query={branches}>
                      {(branchRows) => (
                        <PriceListSection
                          feeItems={s.feeItems.filter(
                            (f) => f.archivedAt === null,
                          )}
                          years={yearRows}
                          yearId={yearId}
                          branches={branchRows}
                          contextBranchId={contextBranchId}
                          schoolCurrency={schoolCurrency}
                          canEdit={canEdit}
                          onApply={
                            canApply ? () => setApplying(true) : undefined
                          }
                        />
                      )}
                    </QueryState>
                  )}
                </QueryState>
              )}
            </TabsContent>
            <TabsContent value="presets">
              <PresetsSection
                presets={s.presets}
                currencies={currencies}
                canEdit={canEdit}
              />
            </TabsContent>
            <TabsContent value="policies">
              <PoliciesSection
                policy={s.policy}
                roles={s.roles}
                canEdit={canEdit}
              />
            </TabsContent>
            <TabsContent value="messages">
              <MessagesSection
                templates={s.templates}
                schoolName={school.data?.name ?? ""}
                currency={schoolCurrency}
                canEdit={canEdit}
              />
            </TabsContent>
          </Tabs>
        )}
      </QueryState>
      {applying && (
        <ApplyPriceListSheet onOpenChange={(o) => !o && setApplying(false)} />
      )}
    </PageContainer>
  );
}
